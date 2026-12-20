// The sprint's alignment score: how many linked tickets agree with their spec, meeting notes and API file.
// One number a PM can track, kept once a day so the trend shows whether the team is drifting.
import { atLeast, DEFAULTS } from './config.js';

/** 100 when every linked ticket matches its sources. Tickets with no spec linked aren't counted, and are listed. */
export function alignment({ links, findings }, countFrom = DEFAULTS.score.countFrom) {
  const tickets = [...new Set(links.map(l => l.issueKey))];
  const flagged = new Set(findings.filter(f => f.status === 'open' && atLeast(f.confidence, countFrom)).map(f => f.issueKey));
  const off = tickets.filter(t => flagged.has(t));
  return {
    score: tickets.length ? Math.round((100 * (tickets.length - off.length)) / tickets.length) : null,
    tickets: tickets.length, aligned: tickets.length - off.length, drifting: off.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
  };
}

const DAYS = 30;

/** Saves today's score, once the project has been checked in full (first-check.js), and returns the last 30 days, oldest first. */
export async function recordScore(store, projectKey, { score, tickets, aligned }, now = new Date()) {
  if (score === null) return store.scores(projectKey);
  const day = now.toISOString().slice(0, 10);
  await store.saveScore(projectKey, { day, score, tickets, aligned, full: true });
  return (await store.scores(projectKey)).slice(-DAYS);
}
