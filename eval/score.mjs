// Compares what a check found with what the demo story planted.
import { containsQuote } from '../forge-app/src/drift/text.js';

/**
 * @param {{ ref: string, type: string, quote: string }[]} expected
 * @param {{ ref: string, type: string, evidence: { quote: string }[] }[]} findings
 */
export function score(expected, findings) {
  const hits = (e, f) => f.ref === e.ref && f.type === e.type && f.evidence.some(x => containsQuote(x.quote, e.quote) || containsQuote(e.quote, x.quote));
  return {
    caught: expected.filter(e => findings.some(f => hits(e, f))),
    missed: expected.filter(e => !findings.some(f => hits(e, f))),
    falseAlarms: findings.filter(f => !expected.some(e => hits(e, f))),
  };
}

/**
 * The same, for a report. Questions are a matter of opinion, so only the planted ones are scored. The rest are for a
 * person to judge, except on tickets that were written to need none: a question there is a false alarm.
 */
export function split(wanted, findings, all) {
  const { caught, missed, falseAlarms } = score(wanted, findings);
  const busy = new Set(all.map(e => e.ref));
  const isOpinion = f => f.type === 'unknown' && busy.has(f.ref);
  return { caught, missed, wrong: falseAlarms.filter(f => !isOpinion(f)), opinions: falseAlarms.filter(isOpinion) };
}
