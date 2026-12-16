// Spec City data for the 3D page inside Jira. Runs as the person viewing it, so it shows only tickets they can open.
import { cityData } from '../drift/city.js';
import { savings } from '../drift/cost.js';
import { alignment } from '../drift/score.js';
import { config, jira, needsAccess, store } from './shared.js';
import { atLeast } from '../drift/config.js';

const projectOf = key => key.slice(0, key.lastIndexOf('-'));

export async function specCity({ projectKey } = {}) {
  try {
    const links = await store.allLinks();
    const counts = new Map();
    for (const l of links) counts.set(projectOf(l.issueKey), (counts.get(projectOf(l.issueKey)) ?? 0) + 1);
    const project = typeof projectKey === 'string' && counts.has(projectKey) ? projectKey : [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!project) throw new Error('No tickets are linked to a spec yet. Open the Drift inbox in a Jira project and load the demo data, or link a ticket.');
    const mine = links.filter(l => projectOf(l.issueKey) === project);
    const cfg = await config();
    const findings = (await store.findingsForProject(project)).filter(f => atLeast(f.confidence, cfg.findings.minConfidence));
    const issues = await jira().issues([...new Set([...mine.map(l => l.issueKey), ...findings.map(f => f.issueKey)])]);
    const seen = new Set(issues.map(i => i.key));
    const visible = { links: mine.filter(l => seen.has(l.issueKey)), findings: findings.filter(f => seen.has(f.issueKey)) };
    const after = { ...cityData({ ...visible, tickets: new Map(issues.map(i => [i.key, { summary: i.summary, done: i.done }])) }), score: alignment(visible, cfg.score.countFrom), savings: savings(visible.findings.filter(f => f.status === 'open'), cfg.cost) };
    return { project, projects: [...counts.keys()], after };
  } catch (e) {
    if (needsAccess(e)) throw e;
    throw new Error(e.message);
  }
}
