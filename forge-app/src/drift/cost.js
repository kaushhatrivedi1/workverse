// What catching a finding now saves, compared with finding it at acceptance testing.
// Rule of thumb from requirements research: a requirement fixed at acceptance costs 8 to 20 times what it costs
// before work starts. The default uses the low end, 8, so the figure is conservative. All of it is configurable
// (see config.js): the factor, the hourly rate, the hours to settle each kind of gap now, and the confidence weights.
import { DEFAULTS } from './config.js';

export const LATE_FACTOR = DEFAULTS.cost.lateFactor;
export const HOURLY_RATE = DEFAULTS.cost.hourlyRate;

const round = (n, step) => Math.round(n / step) * step;

/** Hours saved by settling this finding now instead of at acceptance. */
export function hoursSaved(finding, cost = DEFAULTS.cost) {
  const now = cost.hoursNow[finding.type] ?? 1;
  return round(now * (cost.lateFactor - 1) * (cost.weight[finding.confidence] ?? 0.3), 0.5);
}

/** Totals for a list of findings, with the assumptions behind them. */
export function savings(findings, cost = DEFAULTS.cost) {
  const hours = findings.reduce((sum, f) => sum + hoursSaved(f, cost), 0);
  return { hours, dollars: round(hours * cost.hourlyRate, 50), rate: cost.hourlyRate, lateFactor: cost.lateFactor, findings: findings.length };
}

/** "About 7 hours" style text. */
export const hoursText = h => (h === 1 ? 'about 1 hour' : `about ${h % 1 ? h.toFixed(1) : h} hours`);
