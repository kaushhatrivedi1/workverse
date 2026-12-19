// Every setting Drift uses, in one place. Three layers, later ones win:
//   1. DEFAULTS below
//   2. Forge environment variables (set with `forge variables set`), for whoever deploys the app
//   3. what a Jira admin saves on the Drift settings page (stored in the app's own storage)
// API keys: a Jira admin links their own on the settings page (kept in Forge's encrypted secret storage, never shown
// again; see llm/keys.js), and that key wins. Otherwise the encrypted variable named in keyVar below is used.
//
// AI provider: Groq is the default for now because Atlassian's Forge LLM is billed per use and this project has a
// Groq subscription. To switch to Atlassian's hosted models, set the provider to "forge" (settings page, or
// `forge variables set DRIFT_AI_PROVIDER forge`) and add the `llm` module to manifest.yml; see README "The AI model".

export const PROVIDERS = {
  groq: { label: 'Groq', model: 'openai/gpt-oss-120b', keyVar: 'GROQ_API_KEY' },
  gemini: { label: 'Google Gemini', model: 'gemini-4-hydrogen', keyVar: 'GEMINI_API_KEY' },
  // one key for models from many companies, some free; free models can keep prompts, so use them on test data only
  openrouter: { label: 'OpenRouter (many models, some free)', model: 'nvidia/nemotron-3.5-super-vl:free', keyVar: 'OPENROUTER_API_KEY' },
  // each linked provider in turn: when one's calls for the day run out, or it is busy or down, the next one answers
  // (Gemini's quick model: the default one is often too busy on the free tier to take over in time)
  rolling: { label: 'Rolling (OpenRouter, then Gemini, then Groq)', model: '', keyVar: null, order: ['openrouter', 'gemini', 'groq'], models: { gemini: 'gemini-3.5-flash-lite' } },
  forge: { label: 'Atlassian (Forge LLM)', model: 'claude-haiku-5-5', keyVar: null },
  none: { label: 'No live model (demo answers only)', model: '', keyVar: null },
};

/** The model a provider uses when it is its turn in the rolling choice. */
export const rollingModel = id => PROVIDERS.rolling.models[id] ?? PROVIDERS[id].model;

export const CONFIDENCE = ['low', 'medium', 'high'];
// how the Spec City looks: a place and a way of building it. Anyone can change it for themselves on the page.
export const CITY_THEMES = ['fusion', 'us', 'au', 'night'];
export const CITY_STYLES = ['real', 'blocks'];

export const DEFAULTS = Object.freeze({
  ai: { provider: 'groq', model: '' }, // empty model means the provider's default above
  demo: { savedAnswers: true }, // unedited demo text gets its saved answer; off sends every check to the model
  findings: {
    minConfidence: 'medium', // findings below this are kept but not shown or counted
  },
  score: {
    countFrom: 'medium', // a gap at or above this confidence makes a ticket "drifting"
  },
  city: { theme: 'fusion', style: 'real' }, // Tempe × Sydney, realistic
  cost: {
    lateFactor: 8, // a requirement fixed at acceptance costs at least 8x one fixed before the sprint (8-20x in studies)
    hourlyRate: 100, // US dollars, a blended team rate
    hoursNow: { unknown: 0.5, spec_mismatch: 1, meeting_change: 1, contract_mismatch: 1, demo_gap: 2 },
    weight: { high: 1, medium: 0.6, low: 0.3 },
  },
});

const num = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : undefined; };
const pick = (v, list) => (list.includes(v) ? v : undefined);
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Settings from environment variables, for deployers. */
export function fromEnv(env = {}) {
  return {
    ai: clean({ provider: pick(env.DRIFT_AI_PROVIDER, Object.keys(PROVIDERS)), model: env.DRIFT_AI_MODEL || undefined }),
    cost: clean({ hourlyRate: num(env.DRIFT_HOURLY_RATE, 1, 10000), lateFactor: num(env.DRIFT_LATE_FACTOR, 1, 100) }),
  };
}

/** Keeps only valid values from what an admin saved, so a bad value falls back to the default instead of breaking checks. */
export function validate(input = {}) {
  const ai = input.ai ?? {}, cost = input.cost ?? {}, findings = input.findings ?? {}, score = input.score ?? {}, city = input.city ?? {};
  return {
    ai: clean({ provider: pick(ai.provider, Object.keys(PROVIDERS)), model: typeof ai.model === 'string' && /^[\w./:-]{0,80}$/.test(ai.model) ? ai.model : undefined }),
    findings: clean({ minConfidence: pick(findings.minConfidence, CONFIDENCE) }),
    score: clean({ countFrom: pick(score.countFrom, CONFIDENCE) }),
    demo: clean({ savedAnswers: typeof input.demo?.savedAnswers === 'boolean' ? input.demo.savedAnswers : undefined }),
    city: clean({ theme: pick(city.theme, CITY_THEMES), style: pick(city.style, CITY_STYLES) }),
    cost: clean({ lateFactor: num(cost.lateFactor, 1, 100), hourlyRate: num(cost.hourlyRate, 1, 10000) }),
  };
}

/** Defaults, then environment, then saved settings. */
export function resolveConfig({ env = {}, saved = {} } = {}) {
  const layers = [fromEnv(env), validate(saved)];
  const out = structuredClone(DEFAULTS);
  for (const layer of layers) for (const [k, v] of Object.entries(layer)) out[k] = { ...out[k], ...v };
  out.ai.model ||= PROVIDERS[out.ai.provider].model;
  return out;
}

/** True when a finding is confident enough to show. */
export const atLeast = (confidence, floor) => CONFIDENCE.indexOf(confidence) >= CONFIDENCE.indexOf(floor);
