// Shared by the inbox page, the issue panel and the page watcher.
import api, { fetch } from '@forge/api';
import { confluenceClient } from '../drift/clients/confluence.js';
import { jiraClient } from '../drift/clients/jira.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { PROVIDERS, resolveConfig } from '../drift/config.js';
import { createKeyStore } from '../drift/llm/keys.js';
import { pickModel } from '../drift/llm/pick.js';
import { recordedModel } from '../drift/llm/recorded.js';
import recordings from '../drift/llm/recordings.js';
import { secretBackend } from '../drift/secret-backend.js';
import { createStore } from '../drift/store.js';

export const store = createStore(kvsBackend);
// AI keys admins linked on the settings page (encrypted). These and the settings are read from storage every time: one
// running copy of the app can serve several customers' sites, so nothing about a site may stay in memory between calls.
export const keys = createKeyStore(secretBackend);
const linkedKey = async provider => (PROVIDERS[provider]?.keyVar ? keys.get(provider) : null);
// Drift's settings: defaults, then Forge variables, then what an admin saved.
export const config = async () => resolveConfig({ env: process.env, saved: (await store.getConfig()) ?? {} });
export async function saveConfig(saved) { await store.setConfig(saved); return config(); }

// Atlassian's AI is loaded only when it is the chosen provider
let forgeChat;
const chat = async request => { forgeChat ??= (await import('@forge/llm')).chat; return forgeChat(request); };

/**
 * The model for AI checks. The demo's saved answers come first; the provider in the config answers everything else
 * (Groq by default: see config.js for why, and how to switch to Atlassian's AI).
 */
export async function modelStatus() {
  const c = await config();
  const ids = PROVIDERS[c.ai.provider].order ?? [c.ai.provider];
  const linked = Object.fromEntries(await Promise.all(ids.map(async id => [id, await linkedKey(id)])));
  return pickModel({ config: c, env: process.env, keys: linked, rests: keys, saved: recordedModel(recordings), fetch, chat: c.ai.provider === 'forge' ? chat : undefined });
}
export const model = async request => (await modelStatus()).model(request);
export { chat as forgeChat };

// For the screens: calls run as the person using the app, so Jira and Confluence apply that person's own permissions.
export const jira = () => jiraClient((path, init) => api.asUser().requestJira(path, init));
export const confluence = () => confluenceClient((path, init) => api.asUser().requestConfluence(path, init));

// For background work, where there is no person. The app can't read pages whose restrictions leave it out.
export const jiraAsApp = () => jiraClient((path, init) => api.asApp().requestJira(path, init));
export const confluenceAsApp = () => confluenceClient((path, init) => api.asApp().requestConfluence(path, init));

// Forge shows its "allow access" prompt when it sees this error, then calls us again, so never swallow it
export const needsAccess = e => e.name === 'NEEDS_AUTHENTICATION_ERR';

export const isOpen = f => f.status === 'open';
