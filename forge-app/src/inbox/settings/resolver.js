// Back end of the Drift settings page (a Jira admin page, so only Jira admins can open it).
// Shows where each key comes from, never its value; saves only validated settings. Every change also checks that the
// caller is a Jira admin, because a resolver shouldn't rely on the page being hidden from everyone else.
import api, { fetch, route } from '@forge/api';
import Resolver from '@forge/resolver';
import { DEFAULTS, PROVIDERS, validate } from '../../drift/config.js';
import { secretBackend } from '../../drift/secret-backend.js';
import { config, forgeChat, forgetLinkedKey, keys, modelStatus, saveConfig } from '../shared.js';
import { aiKeyActions } from './ai-keys.js';

const ai = () => aiKeyActions({ keys, secrets: secretBackend, env: process.env, fetch, chat: forgeChat, forget: forgetLinkedKey });

const view = async () => {
  const [current, status, keyStatus] = await Promise.all([config({ fresh: true }), modelStatus(), ai().keyStatus()]);
  return {
    config: current, defaults: DEFAULTS,
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({
      id, label: p.label, model: p.model, keyVar: p.keyVar,
      keySet: p.keyVar ? Boolean(keyStatus[id]?.source) : null,
      key: p.keyVar ? keyStatus[id] : null, // { source: 'linked' | 'variable' | null, last4?, via?, savedAt? }
    })),
    live: status.live, problem: status.problem ?? null,
  };
};

async function isJiraAdmin() {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, { headers: { accept: 'application/json' } });
  if (!res.ok) return false;
  return (await res.json())?.permissions?.ADMINISTER?.havePermission === true;
}
const adminOnly = action => async request => {
  if (!(await isJiraAdmin())) throw new Error('Only Jira admins can change Drift settings.');
  return action(request);
};
// key changes answer with the fresh page and a line saying what happened
const withView = action => adminOnly(async request => ({ message: await action(request), ...(await view()) }));

const resolver = new Resolver();
resolver.define('settings', view);
resolver.define('saveSettings', adminOnly(async ({ payload }) => {
  const clean = validate(payload);
  await saveConfig(clean);
  return view();
}));
resolver.define('resetSettings', adminOnly(async () => { await saveConfig({}); return view(); }));

resolver.define('saveKey', withView(({ payload }) => ai().saveKey(payload)));
resolver.define('removeKey', withView(({ payload }) => ai().removeKey(payload)));
resolver.define('tryModel', adminOnly(({ payload }) => ai().tryModel(payload)));
resolver.define('freeModels', adminOnly(() => ai().freeModels()));
resolver.define('startOpenRouterSignIn', adminOnly(({ context }) => ai().startSignIn({ accountId: context.accountId })));
resolver.define('finishOpenRouterSignIn', withView(({ payload, context }) => ai().finishSignIn({ accountId: context.accountId, code: payload.code })));

export const settingsResolver = resolver.getDefinitions();
