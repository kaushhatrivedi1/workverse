// Shared by the inbox page, the issue panel and the page watcher.
import api from '@forge/api';
import { confluenceClient } from '../drift/clients/confluence.js';
import { jiraClient } from '../drift/clients/jira.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { recordedModel } from '../drift/llm/recorded.js';
import recordings from '../drift/llm/recordings.js';
import { createStore } from '../drift/store.js';

export const store = createStore(kvsBackend);
// No live model is approved yet, so checks replay the answers saved by the dry run.
export const model = recordedModel(recordings);

// For the screens: calls run as the person using the app, so Jira and Confluence apply that person's own permissions.
export const jira = () => jiraClient((path, init) => api.asUser().requestJira(path, init));
export const confluence = () => confluenceClient((path, init) => api.asUser().requestConfluence(path, init));

// For background work, where there is no person. The app can't read pages whose restrictions leave it out.
export const jiraAsApp = () => jiraClient((path, init) => api.asApp().requestJira(path, init));
export const confluenceAsApp = () => confluenceClient((path, init) => api.asApp().requestConfluence(path, init));

// Forge shows its "allow access" prompt when it sees this error, then calls us again, so never swallow it
export const needsAccess = e => e.name === 'NEEDS_AUTHENTICATION_ERR';

export const isOpen = f => f.status === 'open';
