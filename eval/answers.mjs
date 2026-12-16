// A model that uses a saved answer when there is one and asks otherwise, because free calls are limited.
import fs from 'node:fs';
import { schemaProblems } from '../forge-app/src/drift/llm/json.js';
import { requestKey } from '../forge-app/src/drift/llm/recorded.js';

const usable = (text, schema) => { try { return !schemaProblems(schema, JSON.parse(text)).length; } catch { return false; } };

/** @param {{ saved: Record<string, string>, ask: Function, fresh?: boolean }} input fresh ignores the saved answers */
export function savingModel({ saved, ask, fresh = false }) {
  const self = {
    answers: {}, // every answer used in this run
    calls: 0,
    stopped: null, // the first failure, which ends the run
    model: async request => {
      if (self.stopped) throw self.stopped;
      const key = requestKey(request);
      const known = self.answers[key] ?? (fresh ? undefined : saved[key]);
      if (usable(known, request.schema)) return (self.answers[key] = known);
      self.calls++;
      try { return (self.answers[key] = await ask(request)); } catch (e) { throw (self.stopped ??= e); }
    },
  };
  return self;
}

/** Reads .env and gives back the Gemini key, or explains how to get one. */
export function geminiKey() {
  const file = new URL('../.env', import.meta.url);
  if (fs.existsSync(file)) process.loadEnvFile(file);
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  console.error('No GEMINI_API_KEY. Get a free key at https://aistudio.google.com/apikey, then add this line to .env:\n\n  GEMINI_API_KEY=your-key\n');
  return process.exit(1);
}
