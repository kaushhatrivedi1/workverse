// Turns the config into a model. Saved demo answers are always tried first; the configured provider answers the rest.
import { PROVIDERS } from '../config.js';
import { firstAnswer } from './chain.js';
import { forgeModel } from './forge.js';
import { geminiModel } from './gemini.js';
import { groqModel } from './groq.js';
import { openrouterModel } from './openrouter.js';

/** The provider's own model, with no saved answers in front, or null when it can't be called. */
export function liveModel({ provider, model, key, fetch, chat }) {
  if (provider === 'groq' && key) return groqModel({ apiKey: key, model, fetch });
  if (provider === 'gemini' && key) return geminiModel({ apiKey: key, model, fetch });
  if (provider === 'openrouter' && key) return openrouterModel({ apiKey: key, model, fetch });
  if (provider === 'forge' && chat) return forgeModel({ chat, model });
  return null;
}

/**
 * @param {{ config: object, env: object, keys?: object, saved: Function, fetch?: Function, chat?: Function }} input
 *   keys: keys an admin linked on the settings page, by provider. They win over the variables in env.
 * @returns {{ model: Function, live: boolean, problem?: string }}
 */
export function pickModel({ config, env, keys = {}, saved, fetch, chat }) {
  const { provider, model } = config.ai;
  const keyVar = PROVIDERS[provider]?.keyVar;
  const key = keyVar ? keys[provider] || env[keyVar] : null;
  const live = liveModel({ provider, model, key, fetch, chat });
  let problem;
  if (!live && keyVar) problem = `${PROVIDERS[provider].label} is selected but has no key. Link one on the Drift settings page, or set the ${keyVar} variable.`;
  else if (!live && provider === 'forge') problem = "Atlassian's AI is selected but isn't enabled in this build.";
  // an admin can turn saved answers off, but only a connected model can take over from them
  return { model: live && config.demo?.savedAnswers === false ? live : firstAnswer(saved, live), live: Boolean(live), ...(problem ? { problem } : {}) };
}
