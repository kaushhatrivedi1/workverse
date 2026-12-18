// Turns the config into a model. Saved demo answers are always tried first; the configured provider answers the rest.
import { PROVIDERS } from '../config.js';
import { firstAnswer } from './chain.js';
import { forgeModel } from './forge.js';
import { geminiModel } from './gemini.js';
import { groqModel } from './groq.js';

/**
 * @param {{ config: object, env: object, saved: Function, fetch?: Function, chat?: Function }} input
 * @returns {{ model: Function, live: boolean, problem?: string }}
 */
export function pickModel({ config, env, saved, fetch, chat }) {
  const { provider, model } = config.ai;
  const keyVar = PROVIDERS[provider]?.keyVar;
  const key = keyVar ? env[keyVar] : null;
  let live = null, problem;
  if (provider === 'groq' && key) live = groqModel({ apiKey: key, model, fetch });
  else if (provider === 'gemini' && key) live = geminiModel({ apiKey: key, model, fetch });
  else if (provider === 'forge' && chat) live = forgeModel({ chat, model });
  else if (keyVar) problem = `${PROVIDERS[provider].label} is selected but ${keyVar} isn't set.`;
  else if (provider === 'forge') problem = "Atlassian's AI is selected but isn't enabled in this build.";
  // an admin can turn saved answers off, but only a connected model can take over from them
  return { model: live && config.demo?.savedAnswers === false ? live : firstAnswer(saved, live), live: Boolean(live), ...(problem ? { problem } : {}) };
}
