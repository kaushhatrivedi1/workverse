// The AI key part of the Drift settings page: link a key (pasted, or by signing in with OpenRouter), remove it,
// and try the chosen model on one made-up question. Keys go in, never come back out: the page sees only how and when
// a key was linked and its last four characters. resolver.js checks that the caller is a Jira admin first.
import { PROVIDERS, rollingModel, validate } from '../../drift/config.js';
import { within } from '../../drift/llm/chain.js';
import { askForJson } from '../../drift/llm/json.js';
import { checkKey, cleanKey } from '../../drift/llm/keys.js';
import { exchangeCode, freeModels, pkcePair, signInLink } from '../../drift/llm/openrouter.js';
import { liveModel } from '../../drift/llm/pick.js';

// made up, like the demo data, so trying a free model never sends anything real
export const TRY_QUESTION = {
  system: 'You check whether a Jira ticket covers a requirement. Answer in JSON.',
  user: 'Requirement: invoices can be exported as CSV.\nTicket: Add a "Download CSV" button to the invoices page.',
  schema: { type: 'object', required: ['covered', 'reason'], properties: { covered: { type: 'string', enum: ['yes', 'partly', 'no'] }, reason: { type: 'string' } } },
};

const TRY_MS = 18_000; // the page itself is cut off after 25 seconds; checks wait much longer

const signInKey = accountId => `drift:signin:openrouter:${accountId}`;
const needsKey = provider => {
  if (!PROVIDERS[provider]?.keyVar) throw new Error(`${PROVIDERS[provider]?.label ?? 'That provider'} doesn't use a key.`);
};

/**
 * @param {{ keys: object, secrets: object, env: object, fetch?: Function, chat?: Function }} deps
 *   keys: the store from drift/llm/keys.js; secrets: KVS secret calls (for the sign-in verifier)
 */
export function aiKeyActions({ keys, secrets, env, fetch = globalThis.fetch, chat }) {
  const keyFor = async provider => (await keys.get(provider)) || env[PROVIDERS[provider].keyVar] || null;

  async function tryOne(provider, model) {
    const p = PROVIDERS[provider];
    const name = validate({ ai: { model } }).ai.model || p.model;
    const key = p.keyVar ? await keyFor(provider) : null;
    if (p.keyVar && key) {
      const check = await checkKey({ provider, apiKey: key, fetch }).catch(e => ({ ok: false, detail: e.message }));
      if (!check.ok) return { ok: false, text: `${p.label}: ${check.detail}` };
    }
    const ask = liveModel({ provider, model: name, key, fetch, chat });
    if (!ask) return { ok: false, text: p.keyVar ? `${p.label} has no key yet. Link one first.` : `${p.label} isn't enabled in this build.` };
    const started = Date.now();
    try {
      const answer = await within(TRY_MS, askForJson(ask, TRY_QUESTION), 'The model');
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      return { ok: true, text: `${p.label} (${name}) answered in ${secs} s. Does the ticket cover the requirement? "${answer.covered}": ${answer.reason}` };
    } catch (e) {
      return { ok: false, text: `${p.label} (${name}) didn't answer: ${e.message}${e.status === 504 ? ' Checks wait longer than this page can.' : ''}` };
    }
  }

  return {
    /** Where each provider's key comes from, without the key. */
    async keyStatus() {
      const out = {};
      for (const [id, p] of Object.entries(PROVIDERS)) {
        if (!p.keyVar) continue;
        const info = await keys.info(id);
        out[id] = { source: info ? 'linked' : env[p.keyVar] ? 'variable' : null, resting: await keys.isResting(id), ...info };
      }
      return out;
    },

    async saveKey({ provider, key }) {
      needsKey(provider);
      const clean = cleanKey(key);
      if (!clean) throw new Error("That doesn't look like a key. Paste the whole key, with nothing around it.");
      const check = await checkKey({ provider, apiKey: clean, fetch }).catch(e => ({ ok: false, detail: e.message }));
      if (!check.ok && [400, 401, 403].includes(check.status)) throw new Error(`Not saved. ${check.detail}`);
      await keys.save(provider, clean, 'pasted');
      return check.ok ? `Key saved. ${check.detail}` : `Key saved, but it couldn't be checked: ${check.detail}`;
    },

    async removeKey({ provider }) {
      needsKey(provider);
      await keys.remove(provider);
      return env[PROVIDERS[provider].keyVar] ? `Key removed. Drift goes back to the ${PROVIDERS[provider].keyVar} variable.` : 'Key removed.';
    },

    /** One made-up question to the provider and model on screen (saved or not), so an admin sees it work first. */
    async tryModel({ provider, model }) {
      const p = PROVIDERS[provider];
      if (!p || provider === 'none') return { ok: false, text: 'No live model is chosen, so only the demo answers are used.' };
      if (!p.order) return tryOne(provider, model);
      const linked = (await Promise.all(p.order.map(async id => ((await keyFor(id)) ? id : null)))).filter(Boolean);
      if (!linked.length) return { ok: false, text: 'None of these has a key yet. Link at least one first.' };
      const each = await Promise.all(linked.map(id => tryOne(id, rollingModel(id))));
      return { ok: each.every(r => r.ok), text: each.map(r => r.text).join(' '), lines: each.map(r => r.text) };
    },

    freeModels: () => freeModels({ fetch }),

    /** Step 1 of Sign in with OpenRouter: a link to open. The verifier waits, encrypted, for 15 minutes. */
    async startSignIn({ accountId }) {
      const { verifier, challenge } = pkcePair();
      await secrets.setSecret(signInKey(accountId), verifier, { ttl: { value: 15, unit: 'MINUTES' } });
      return { url: signInLink({ challenge }) };
    },

    /** Step 2: the code OpenRouter showed becomes a key, stored like a pasted one. */
    async finishSignIn({ accountId, code }) {
      const pasted = String(code ?? '').trim();
      if (!/^[\w.-]{8,512}$/.test(pasted)) throw new Error("That doesn't look like the code OpenRouter showed. Copy it again.");
      const verifier = await secrets.getSecret(signInKey(accountId));
      if (!verifier) throw new Error('This sign-in has expired. Start it again.');
      const key = await exchangeCode({ code: pasted, verifier, fetch });
      await secrets.deleteSecret(signInKey(accountId));
      await keys.save('openrouter', key, 'OpenRouter sign-in');
      const check = await checkKey({ provider: 'openrouter', apiKey: key, fetch }).catch(() => null);
      return `OpenRouter account linked. ${check?.ok ? check.detail : ''}`.trim();
    },
  };
}
