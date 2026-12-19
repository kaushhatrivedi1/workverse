// Saved demo answers first, so the demo is instant and repeatable; a live model for everything else.
import { NoRecording } from './recorded.js';

export const firstAnswer = (saved, live) => async request => {
  try { return await saved(request); } catch (e) {
    if (!(e instanceof NoRecording) || !live) throw e;
    return live(request);
  }
};

/** Worth another try in a minute. Waiting doesn't bring back a used-up day. */
export const isBusy = e => !e.dayUsedUp && (e.status === 429 || e.status >= 500);

/** The answer, or an error once `ms` have passed. */
export function within(ms, answer, name) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error(`${name} didn't answer within ${Math.round(ms / 1000)} seconds.`), { status: 504 })), ms); });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

// Three providers at two minutes, asked twice when an answer doesn't fit: that is the 12 minutes watcher.js counts on
const EACH_MS = 2 * 60_000;

/**
 * Several providers as one model: the first that answers wins. One whose calls for the day are used up is passed over
 * for a while, so it isn't asked first for every question.
 * @param {{ providers: { id: string, name: string, ask: Function }[], rests?: { isResting: Function, rest: Function }, eachMs?: number }} input
 */
export const rolling = ({ providers, rests, eachMs = EACH_MS }) => async request => {
  const resting = await Promise.all(providers.map(p => rests?.isResting(p.id)));
  const awake = providers.filter((_, i) => !resting[i]);
  const errors = [];
  const spent = new Set();
  for (const p of awake.length ? awake : providers) { // all used up: ask anyway, a new day may have started
    try { return await within(eachMs, p.ask(request), p.name); } catch (e) {
      console.log(`${p.name} didn't answer: ${e.message}`);
      if (e.dayUsedUp) {
        spent.add(p);
        await rests?.rest(p.id).catch(x => console.log(`Not noted: ${x.message}`));
      }
      errors.push(e);
    }
  }
  // the same words every time, so a page with several failed sections says it once
  const usedUp = providers.filter((p, i) => (awake.length && resting[i]) || spent.has(p)).map(p => p.name);
  const busy = errors.find(isBusy);
  const why = usedUp.length === providers.length
    ? `Today's calls are used up on every linked AI provider (${usedUp.join(', ')}). Press Check now tomorrow, or link another key.`
    : ['None of the linked AI providers could answer.', ...(usedUp.length ? [`Used up for today: ${usedUp.join(', ')}.`] : []), ...errors.filter(e => !e.dayUsedUp).map(e => e.message)].join(' ');
  throw Object.assign(new Error(why), { status: (busy ?? errors[0]).status, ...(!busy && usedUp.length ? { dayUsedUp: true } : {}) });
};
