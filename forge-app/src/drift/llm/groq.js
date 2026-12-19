// Groq as Drift's live model. OpenAI-compatible chat completions; the key comes from the encrypted GROQ_API_KEY
// Forge variable. Asks for JSON that follows the check's schema, and falls back to plain JSON mode on models that
// don't support schemas.
export const GROQ_HOST = 'api.groq.com';

const wait = ms => new Promise(r => setTimeout(r, ms));
const failure = (message, status) => Object.assign(new Error(message), { status });

/** @param {{ apiKey: string, model: string, fetch?: Function, retryMs?: number }} options */
export function groqModel({ apiKey, model, fetch = globalThis.fetch, retryMs = 3000 }) {
  let schemas = true; // switched off for the rest of this run if the model says it can't do them
  return async ({ system, user, schema }) => {
    for (let attempt = 1; ; attempt++) {
      const format = schemas ? { type: 'json_schema', json_schema: { name: 'answer', schema, strict: false } } : { type: 'json_object' };
      const res = await fetch(`https://${GROQ_HOST}/openai/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model, temperature: 0, response_format: format,
          messages: [
            { role: 'system', content: schemas ? system : `${system}\n\nAnswer with JSON only, matching this JSON Schema:\n${JSON.stringify(schema)}` },
            { role: 'user', content: user },
          ],
        }),
      });
      const body = await res.json().catch(() => null);
      const message = body?.error?.message ?? 'no details';
      if (res.status === 400 && schemas && /json_schema|response_format/i.test(message)) { schemas = false; continue; }
      if (res.status === 429 && /per day/i.test(message)) throw Object.assign(failure("Today's Groq calls are used up. Press Check now tomorrow, or use a paid key.", 429), { dayUsedUp: true });
      // the free plan allows few tokens a minute, and Groq says how many seconds to wait for more
      const seconds = Number(res.headers?.get('retry-after')) || 0;
      if (res.status === 429 && seconds && seconds <= 60 && attempt < 4) { await wait(seconds * 1000); continue; }
      if ((res.status === 429 || res.status === 503) && attempt < 2) { await wait(retryMs); continue; }
      if (res.status === 401 || res.status === 403) throw failure(`Groq refused the key (${res.status}). Check the GROQ_API_KEY variable.`, res.status);
      if (res.status === 429) throw failure('Groq is rate limiting this app. The check will be tried again.', 429);
      if (!res.ok) throw failure(`Groq answered ${res.status}: ${message}`, res.status);
      const text = body?.choices?.[0]?.message?.content;
      if (!text) throw failure(`Groq sent nothing back (${body?.choices?.[0]?.finish_reason ?? 'no reason given'}).`, 502);
      return text;
    }
  };
}
