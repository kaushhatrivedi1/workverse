// OpenRouter as Drift's live model: one key reaches hundreds of models from many companies, some of them free.
// OpenAI-compatible chat completions. The key is the one a Jira admin linked on the Drift settings page, or the
// encrypted OPENROUTER_API_KEY variable. Also here: the key check, the list of free models, and "Sign in with
// OpenRouter" (their PKCE flow without a callback: OpenRouter shows a code, the admin pastes it back).
import { createHash, randomBytes } from 'node:crypto';

export const OPENROUTER_HOST = 'openrouter.ai';
const API = `https://${OPENROUTER_HOST}/api/v1`;
const APP_HEADERS = { 'X-OpenRouter-Title': 'Drift for Jira' }; // how the app is named in the key owner's dashboard

const wait = ms => new Promise(r => setTimeout(r, ms));
const failure = (message, status) => Object.assign(new Error(message), { status });
const usedUp = message => Object.assign(failure(message, 429), { dayUsedUp: true });
const isFreeDay = message => /free-models-per-day|per.day/i.test(message);

/** @param {{ apiKey: string, model: string, fetch?: Function, retryMs?: number }} options */
export function openrouterModel({ apiKey, model, fetch = globalThis.fetch, retryMs = 3000 }) {
  let schemas = true; // switched off for the rest of this run if the model says it can't do them
  return async ({ system, user, schema }) => {
    for (let attempt = 1; ; attempt++) {
      const format = schemas ? { type: 'json_schema', json_schema: { name: 'answer', schema, strict: false } } : { type: 'json_object' };
      const res = await fetch(`${API}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}`, ...APP_HEADERS },
        body: JSON.stringify({
          model, temperature: 0, response_format: format,
          messages: [
            { role: 'system', content: schemas ? system : `${system}\n\nAnswer with JSON only, matching this JSON Schema:\n${JSON.stringify(schema)}` },
            { role: 'user', content: user },
          ],
        }),
      });
      const body = await res.json().catch(() => null);
      // OpenRouter can also report a failure inside a 200 answer
      const error = body?.error ?? body?.choices?.[0]?.error;
      const message = error?.message ?? 'no details';
      const status = res.ok && error ? Number(error.code) || 502 : res.status;
      if ((status === 400 || status === 404) && schemas && /json_schema|response_format|structured/i.test(message)) { schemas = false; continue; }
      if ((status === 429 && !isFreeDay(message)) || status === 502 || status === 503) {
        if (attempt < 2) { await wait(retryMs); continue; }
      }
      if (status === 401) throw failure('OpenRouter refused the key (401). Link a new key on the Drift settings page.', 401);
      if (status === 402) throw failure("The OpenRouter account behind this key is out of credits. Add credits, or choose a free model (its name ends in :free).", 402);
      if (status === 404 && /data policy|privacy|training/i.test(message)) throw failure(`OpenRouter's privacy settings for this key don't allow ${model}. Choose another model, or change the settings at openrouter.ai/settings/privacy.`, 404);
      if (status === 404) throw failure(`OpenRouter has no working ${model} right now (free models come and go). Choose another model on the Drift settings page.`, 404);
      if (status === 429 && isFreeDay(message)) throw usedUp("Today's free OpenRouter calls are used up (50 a day, or 1,000 once the account has bought $10 of credits). Press Check now after midnight UTC, or choose a paid model.");
      if (status === 429) throw failure('OpenRouter is rate limiting this key. The check will be tried again.', 429);
      if (status >= 400) throw failure(`OpenRouter answered ${status}: ${message}`, status);
      const text = body?.choices?.[0]?.message?.content;
      if (!text) throw failure(`OpenRouter sent nothing back (${body?.choices?.[0]?.finish_reason ?? 'no reason given'}).`, 502);
      return text;
    }
  };
}

/**
 * Checks a key without spending anything. Free-model calls left today come from OpenRouter's own counter.
 * @returns {Promise<{ ok: boolean, status?: number, detail: string }>}
 */
export async function checkOpenRouterKey({ apiKey, fetch = globalThis.fetch }) {
  const res = await fetch(`${API}/key`, { headers: { authorization: `Bearer ${apiKey}`, ...APP_HEADERS } });
  const body = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, status: res.status, detail: res.status === 401 ? 'OpenRouter doesn\'t recognise this key.' : `OpenRouter answered ${res.status}: ${body?.error?.message ?? 'no details'}` };
  const d = body?.data ?? {};
  const free = d.free_model_daily_requests;
  const parts = ['OpenRouter accepted the key.'];
  if (free && Number.isFinite(free.remaining)) parts.push(`Free-model calls left today: ${free.remaining} of ${free.limit}.`);
  if (Number.isFinite(d.limit_remaining)) parts.push(`Credit left on this key: $${d.limit_remaining.toFixed(2)}.`);
  return { ok: true, detail: parts.join(' ') };
}

/**
 * Free models that can answer in JSON, best first: those that follow a schema, then those with plain JSON mode.
 * The model list is public, so no key is needed.
 */
export async function freeModels({ fetch = globalThis.fetch } = {}) {
  const res = await fetch(`${API}/models`, { headers: APP_HEADERS });
  if (!res.ok) throw failure(`OpenRouter's model list answered ${res.status}.`, res.status);
  const { data = [] } = await res.json();
  // free means nothing is charged at all (some music models charge per request), and the answer is text only
  const free = m => Object.keys(m.pricing ?? {}).length > 0 && Object.values(m.pricing).every(v => Number(v) === 0);
  const textOnly = m => (m.architecture?.output_modalities ?? ['text']).every(x => x === 'text');
  return data
    .filter(m => free(m) && textOnly(m) && m.supported_parameters?.includes('response_format'))
    .map(m => ({ id: m.id, name: m.name ?? m.id, schemas: m.supported_parameters.includes('structured_outputs'), context: m.context_length ?? null }))
    .sort((a, b) => Number(b.schemas) - Number(a.schemas) || a.id.localeCompare(b.id));
}

// Sign in with OpenRouter. The verifier stays on our side; only its hash goes in the link.
const base64url = buf => buf.toString('base64url');

/** A fresh PKCE pair: keep the verifier, put the challenge in the link. */
export function pkcePair() {
  const verifier = base64url(randomBytes(32));
  return { verifier, challenge: base64url(createHash('sha256').update(verifier).digest()) };
}

/** The page where the admin approves a new key. Without a callback_url, OpenRouter shows a code to paste back. */
export function signInLink({ challenge, label = 'Drift for Jira' }) {
  const q = new URLSearchParams({ code_challenge: challenge, code_challenge_method: 'S256', key_label: label });
  return `https://${OPENROUTER_HOST}/auth?${q}`;
}

/** Trades the pasted code for a key. Codes work once and expire 10 minutes after OpenRouter shows them. */
export async function exchangeCode({ code, verifier, fetch = globalThis.fetch }) {
  const res = await fetch(`${API}/auth/keys`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...APP_HEADERS },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
  });
  const body = await res.json().catch(() => null);
  if (res.status === 403) throw failure('OpenRouter didn\'t accept that code. Codes work once and only for 10 minutes: start the sign-in again.', 403);
  if (!res.ok || !body?.key) throw failure(`OpenRouter answered ${res.status}: ${body?.error?.message ?? 'no key came back'}`, res.status || 502);
  return body.key;
}
