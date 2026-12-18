// Back end of the Drift settings page (a Jira admin page, so only Jira admins can open it).
// Shows which keys are set, never their values; saves only validated settings. Every call also checks that the caller
// is a Jira admin, because a resolver shouldn't rely on the page being hidden from everyone else.
import api from '@forge/api';
import Resolver from '@forge/resolver';
import { DEFAULTS, PROVIDERS, validate } from '../../drift/config.js';
import { companyJira } from '../../company/atlassian.js';
import { config, modelStatus, saveConfig } from '../shared.js';

const view = async () => {
  const [current, status] = await Promise.all([config(), modelStatus()]);
  return {
    config: current, defaults: DEFAULTS,
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: p.label, model: p.model, keyVar: p.keyVar, keySet: p.keyVar ? Boolean(process.env[p.keyVar]) : null })),
    live: status.live, problem: status.problem ?? null,
  };
};

const adminOnly = action => async request => {
  if (!(await companyJira((path, init) => api.asUser().requestJira(path, init)).isAdmin())) throw new Error('Only Jira admins can open Drift settings.');
  return action(request);
};

const resolver = new Resolver();
resolver.define('settings', adminOnly(view));
resolver.define('saveSettings', adminOnly(async ({ payload }) => {
  const clean = validate(payload);
  await saveConfig(clean);
  return view();
}));
resolver.define('resetSettings', adminOnly(async () => { await saveConfig({}); return view(); }));

export const settingsResolver = resolver.getDefinitions();
