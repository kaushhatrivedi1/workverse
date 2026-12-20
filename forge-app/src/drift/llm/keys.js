// AI keys a Jira admin links on the Drift settings page, so each site uses its own account with the provider it
// chose. The key goes into Forge's encrypted secret storage and is read back only to call that provider. The page
// only ever sees when it was linked, how, and its last four characters.
import { checkOpenRouterKey } from './openrouter.js';

const secretKey = provider => `drift:key:${provider}`;
const infoKey = provider => `drift:keyinfo:${provider}`;
const restKey = provider => `drift:airest:${provider}`;
export const REST = 60 * 60 * 1000; // providers start a new day at different hours, so a used-up one is asked again every hour

/** A pasted key, trimmed, or null if it can't be one (keys are printable ASCII without spaces). */
export function cleanKey(input) {
  const key = String(input ?? '').trim();
  return /^[\x21-\x7e]{16,400}$/.test(key) ? key : null;
}

/** @param {{ get, set, delete, getSecret, setSecret, deleteSecret }} backend Forge KVS, or a fake in tests */
export function createKeyStore(backend) {
  return {
    async save(provider, key, via = 'pasted') {
      await backend.setSecret(secretKey(provider), key);
      await backend.set(infoKey(provider), { last4: key.slice(-4), via, savedAt: new Date().toISOString() });
      await backend.delete(restKey(provider)); // another key has its own calls
    },
    get: async provider => (await backend.getSecret(secretKey(provider))) ?? null,
    info: async provider => (await backend.get(infoKey(provider))) ?? null,
    async remove(provider) {
      await backend.deleteSecret(secretKey(provider));
      await backend.delete(infoKey(provider));
      await backend.delete(restKey(provider));
    },
    // providers whose calls for the day are used up (chain.js passes them over)
    rest: provider => backend.set(restKey(provider), Date.now() + REST),
    isResting: async provider => ((await backend.get(restKey(provider))) ?? 0) > Date.now(),
  };
}

/**
 * Asks the provider whether it knows the key, without using a model (so nothing is spent).
 * @returns {Promise<{ ok: boolean, status?: number, detail: string }>}
 */
export async function checkKey({ provider, apiKey, fetch = globalThis.fetch }) {
  if (provider === 'openrouter') return checkOpenRouterKey({ apiKey, fetch });
  const asks = {
    groq: () => fetch('https://api.groq.com/openai/v1/models', { headers: { authorization: `Bearer ${apiKey}` } }),
    gemini: () => fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': apiKey } }),
  };
  if (!asks[provider]) return { ok: false, detail: `${provider} doesn't use a key.` };
  const res = await asks[provider]();
  if (res.ok) return { ok: true, detail: 'The provider accepted the key.' };
  const body = await res.json().catch(() => null);
  return { ok: false, status: res.status, detail: `The provider refused the key (${res.status}): ${body?.error?.message ?? 'no details'}` };
}
