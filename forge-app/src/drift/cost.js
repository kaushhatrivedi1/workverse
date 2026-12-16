// What catching a finding now saves, compared with finding it at acceptance testing.
// Rule of thumb from requirements research: a requirement fixed at acceptance costs 8 to 20 times what it costs
// before work starts. We use the low end, 8, so the figure is conservative.
export const LATE_FACTOR = 8;
export const HOURLY_RATE = 100; // US dollars, a blended team rate; shown with every total so it can be questioned

// hours to settle it now: ask a question, or fix a line in the ticket
const NOW_HOURS = { unknown: 0.5, spec_mismatch: 1, meeting_change: 1, contract_mismatch: 1, demo_gap: 2 };
// a guess that may be wrong counts for less
const WEIGHT = { high: 1, medium: 0.6, low: 0.3 };

const round = (n, step) => Math.round(n / step) * step;

/** Hours saved by settling this finding now instead of at acceptance. */
export function hoursSaved(finding) {
  const now = NOW_HOURS[finding.type] ?? 1;
  return round(now * (LATE_FACTOR - 1) * (WEIGHT[finding.confidence] ?? 0.3), 0.5);
}

/** Totals for a list of findings, with the assumptions behind them. */
export function savings(findings, rate = HOURLY_RATE) {
  const hours = findings.reduce((sum, f) => sum + hoursSaved(f), 0);
  return { hours, dollars: round(hours * rate, 50), rate, lateFactor: LATE_FACTOR, findings: findings.length };
}

/** "About 7 hours" style text. */
export const hoursText = h => (h === 1 ? 'about 1 hour' : `about ${h % 1 ? h.toFixed(1) : h} hours`);
