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
