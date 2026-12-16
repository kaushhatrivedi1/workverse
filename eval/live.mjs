// The model the local scripts ask when an answer isn't saved yet. Gemini by default; set DRYRUN_PROVIDER=openrouter
// to use OpenRouter instead (key in .env as OPENROUTER_API_KEY; DRYRUN_MODEL picks the model, a free one by default).
import fs from 'node:fs';
import { PROVIDERS } from '../forge-app/src/drift/config.js';
import { openrouterModel } from '../forge-app/src/drift/llm/openrouter.js';
import { geminiKey } from './answers.mjs';
import { geminiModel, geminiName } from './gemini.mjs';

const provider = process.env.DRYRUN_PROVIDER || 'gemini';
const openrouterName = process.env.DRYRUN_MODEL || PROVIDERS.openrouter.model;

export const liveName = provider === 'openrouter' ? `${openrouterName} on OpenRouter` : geminiName;

export function liveModel() {
  if (provider === 'gemini') return geminiModel(geminiKey());
  if (provider !== 'openrouter') { console.error(`DRYRUN_PROVIDER can be gemini or openrouter, not ${provider}.`); return process.exit(1); }
  const file = new URL('../.env', import.meta.url);
  if (fs.existsSync(file)) process.loadEnvFile(file);
  if (!process.env.OPENROUTER_API_KEY) {
    console.error('No OPENROUTER_API_KEY. Create a key at https://openrouter.ai/settings/keys, then add this line to .env:\n\n  OPENROUTER_API_KEY=your-key\n');
    return process.exit(1);
  }
  return openrouterModel({ apiKey: process.env.OPENROUTER_API_KEY, model: openrouterName, retryMs: 10_000 });
}
