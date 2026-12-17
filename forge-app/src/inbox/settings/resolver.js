// Back end of the Drift settings page (a Jira admin page, so only Jira admins can open it).
// Shows which keys are set, never their values; saves only validated settings.
import Resolver from '@forge/resolver';
import { DEFAULTS, PROVIDERS, validate } from '../../drift/config.js';
import { config, modelStatus, saveConfig } from '../shared.js';

const view = async () => {
  const [current, status] = await Promise.all([config({ fresh: true }), modelStatus()]);
  return {
    config: current, defaults: DEFAULTS,
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, label: p.label, model: p.model, keyVar: p.keyVar, keySet: p.keyVar ? Boolean(process.env[p.keyVar]) : null })),
    live: status.live, problem: status.problem ?? null,
  };
};

const resolver = new Resolver();
resolver.define('settings', view);
resolver.define('saveSettings', async ({ payload }) => {
  const clean = validate(payload);
  await saveConfig(clean);
  return view();
});
resolver.define('resetSettings', async () => { await saveConfig({}); return view(); });

export const settingsResolver = resolver.getDefinitions();
