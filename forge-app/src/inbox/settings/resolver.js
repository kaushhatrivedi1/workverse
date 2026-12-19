// Back end of the Drift settings page (a Jira admin page, so only Jira admins can open it).
// Shows where each key comes from, never its value; saves only validated settings. Every call also checks that the
// caller is a Jira admin, because a resolver shouldn't rely on the page being hidden from everyone else.
import api, { fetch } from '@forge/api';
import Resolver from '@forge/resolver';
import { DEFAULTS, PROVIDERS, rollingModel, validate } from '../../drift/config.js';
import { companyJira } from '../../company/atlassian.js';
import { secretBackend } from '../../drift/secret-backend.js';
import { config, forgeChat, keys, modelStatus, saveConfig, store } from '../shared.js';
import { aiKeyActions } from './ai-keys.js';

const ai = () => aiKeyActions({ keys, secrets: secretBackend, env: process.env, fetch, chat: forgeChat });

const view = async () => {
  const [current, status, keyStatus] = await Promise.all([config(), modelStatus(), ai().keyStatus()]);
  return {
    config: current, defaults: DEFAULTS,
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({
      id, label: p.label, model: p.model, keyVar: p.keyVar, order: p.order?.map(turn => ({ id: turn, model: rollingModel(turn) })) ?? null,
      keySet: p.keyVar ? Boolean(keyStatus[id]?.source) : null,
      key: p.keyVar ? keyStatus[id] : null, // { source: 'linked' | 'variable' | null, resting, last4?, via?, savedAt? }
    })),
    live: status.live, problem: status.problem ?? null,
  };
};

const adminOnly = action => async request => {
  if (!(await companyJira((path, init) => api.asUser().requestJira(path, init)).isAdmin())) throw new Error('Only Jira admins can open Drift settings.');
  return action(request);
};
// key changes answer with the fresh page and a line saying what happened
const withView = action => adminOnly(async request => ({ message: await action(request), ...(await view()) }));

// Linking a key is choosing that provider: one that is linked but not in use looks exactly like one that doesn't work.
// The other saved settings stay as they are.
// In the rolling choice, a key joins the others instead.
const use = async ({ provider, model, rolling }) => {
  const saved = (await store.getConfig()) ?? {};
  await saveConfig(validate({ ...saved, ai: rolling ? { provider: 'rolling', model: '' } : { provider, model: model ?? '' } })); // no model: the provider's default
  if (rolling) return 'Drift rolls through every provider that has a key.';
  return `Drift now uses ${PROVIDERS[provider].label.split(' (')[0]}.`;
};

const resolver = new Resolver();
resolver.define('settings', adminOnly(view));
resolver.define('saveSettings', adminOnly(async ({ payload }) => {
  const clean = validate(payload);
  await saveConfig(clean);
  return view();
}));
resolver.define('resetSettings', adminOnly(async () => { await saveConfig({}); return view(); }));

resolver.define('saveKey', withView(async ({ payload }) => `${await ai().saveKey(payload)} ${await use(payload)}`));
resolver.define('removeKey', withView(({ payload }) => ai().removeKey(payload)));
resolver.define('tryModel', adminOnly(({ payload }) => ai().tryModel(payload)));
resolver.define('freeModels', adminOnly(() => ai().freeModels()));
resolver.define('startOpenRouterSignIn', adminOnly(({ context }) => ai().startSignIn({ accountId: context.accountId })));
resolver.define('finishOpenRouterSignIn', withView(async ({ payload, context }) => `${await ai().finishSignIn({ accountId: context.accountId, code: payload.code })} ${await use({ ...payload, provider: 'openrouter' })}`));

export const settingsResolver = resolver.getDefinitions();
