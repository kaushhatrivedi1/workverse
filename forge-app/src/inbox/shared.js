// Shared by the inbox page, the issue panel and the page watcher.
import api, { fetch } from '@forge/api';
import { confluenceClient } from '../drift/clients/confluence.js';
import { jiraClient } from '../drift/clients/jira.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { firstAnswer } from '../drift/llm/chain.js';
import { DEFAULT_MODEL, geminiModel } from '../drift/llm/gemini.js';
import { recordedModel } from '../drift/llm/recorded.js';
import recordings from '../drift/llm/recordings.js';
import { createStore } from '../drift/store.js';

export const store = createStore(kvsBackend);
// The demo's saved answers first, then Gemini for everything else. Without a key, only the demo data gets AI checks.
const key = process.env.GEMINI_API_KEY;
export const liveModel = Boolean(key);
export const model = firstAnswer(recordedModel(recordings), key ? geminiModel({ apiKey: key, model: process.env.GEMINI_MODEL || DEFAULT_MODEL, fetch }) : null);

// For the screens: calls run as the person using the app, so Jira and Confluence apply that person's own permissions.
export const jira = () => jiraClient((path, init) => api.asUser().requestJira(path, init));
export const confluence = () => confluenceClient((path, init) => api.asUser().requestConfluence(path, init));

// For background work, where there is no person. The app can't read pages whose restrictions leave it out.
export const jiraAsApp = () => jiraClient((path, init) => api.asApp().requestJira(path, init));
export const confluenceAsApp = () => confluenceClient((path, init) => api.asApp().requestConfluence(path, init));

// Forge shows its "allow access" prompt when it sees this error, then calls us again, so never swallow it
export const needsAccess = e => e.name === 'NEEDS_AUTHENTICATION_ERR';

export const isOpen = f => f.status === 'open';
