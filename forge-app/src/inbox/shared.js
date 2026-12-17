// Shared by the inbox page, the issue panel and the page watcher.
import api, { fetch } from '@forge/api';
import { confluenceClient } from '../drift/clients/confluence.js';
import { jiraClient } from '../drift/clients/jira.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { resolveConfig } from '../drift/config.js';
import { pickModel } from '../drift/llm/pick.js';
import { recordedModel } from '../drift/llm/recorded.js';
import recordings from '../drift/llm/recordings.js';
import { createStore } from '../drift/store.js';

export const store = createStore(kvsBackend);
// Drift's settings: defaults, then Forge variables, then what an admin saved. Read again at most once a minute.
const CONFIG_KEY = 'drift:config';
let cached = null;
export async function config({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached.value;
  const value = resolveConfig({ env: process.env, saved: (await store.getConfig?.()) ?? {} });
  cached = { at: Date.now(), value };
  return value;
}
export async function saveConfig(saved) { await store.setConfig(saved); return config({ fresh: true }); }

// Atlassian's AI is loaded only when it is the chosen provider
let forgeChat;
const chat = async request => { forgeChat ??= (await import('@forge/llm')).chat; return forgeChat(request); };

/**
 * The model for AI checks. The demo's saved answers come first; the provider in the config answers everything else
 * (Groq by default: see config.js for why, and how to switch to Atlassian's AI).
 */
export async function modelStatus() {
  const c = await config();
  return pickModel({ config: c, env: process.env, saved: recordedModel(recordings), fetch, chat: c.ai.provider === 'forge' ? chat : undefined });
}
export const model = async request => (await modelStatus()).model(request);

// For the screens: calls run as the person using the app, so Jira and Confluence apply that person's own permissions.
export const jira = () => jiraClient((path, init) => api.asUser().requestJira(path, init));
export const confluence = () => confluenceClient((path, init) => api.asUser().requestConfluence(path, init));

// For background work, where there is no person. The app can't read pages whose restrictions leave it out.
export const jiraAsApp = () => jiraClient((path, init) => api.asApp().requestJira(path, init));
export const confluenceAsApp = () => confluenceClient((path, init) => api.asApp().requestConfluence(path, init));

// Forge shows its "allow access" prompt when it sees this error, then calls us again, so never swallow it
export const needsAccess = e => e.name === 'NEEDS_AUTHENTICATION_ERR';

export const isOpen = f => f.status === 'open';
