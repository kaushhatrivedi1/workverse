// Spec City data for the 3D page inside Jira. Runs as the person viewing it, so it shows only tickets they can open.
import api from '@forge/api';
import { companyJira } from '../company/atlassian.js';
import { SETUP_KEY } from '../company/load.js';
import { cityData, pickProject } from '../drift/city.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { savings } from '../drift/cost.js';
import { alignment } from '../drift/score.js';
import { config, jira, needsAccess, store } from './shared.js';
import { atLeast } from '../drift/config.js';

const projectOf = key => key.slice(0, key.lastIndexOf('-'));

/** The projects this person can switch between, by name, and the client they belong to if the demo client is loaded. */
async function switchable(keys) {
  const setup = await kvsBackend.get(SETUP_KEY);
  const mine = companyJira((path, init) => api.asUser().requestJira(path, init));
  const found = await Promise.all(keys.map(k => mine.project(k).catch(() => null)));
  const order = k => { const i = setup?.projects?.indexOf(k) ?? -1; return i < 0 ? 99 : i; };
  return {
    client: setup?.name ?? null,
    projects: found.filter(Boolean).map(p => ({ key: p.key, name: p.name, client: order(p.key) < 99 })).sort((a, b) => order(a.key) - order(b.key) || a.name.localeCompare(b.name)),
  };
}

export async function specCity({ projectKey } = {}) {
  try {
    const links = await store.allLinks();
    const counts = new Map();
    for (const l of links) counts.set(projectOf(l.issueKey), (counts.get(projectOf(l.issueKey)) ?? 0) + 1);
    const project = pickProject(counts, projectKey);
    if (!project) throw new Error('No tickets are linked to a spec yet. Open the Drift inbox in a Jira project and load the demo data, or link a ticket.');
    const mine = links.filter(l => projectOf(l.issueKey) === project);
    const cfg = await config();
    const findings = (await store.findingsForProject(project)).filter(f => atLeast(f.confidence, cfg.findings.minConfidence));
    const issues = await jira().issues([...new Set([...mine.map(l => l.issueKey), ...findings.map(f => f.issueKey)])]);
    const seen = new Set(issues.map(i => i.key));
    const visible = { links: mine.filter(l => seen.has(l.issueKey)), findings: findings.filter(f => seen.has(f.issueKey)) };
    const after = { ...cityData({ ...visible, tickets: new Map(issues.map(i => [i.key, { summary: i.summary, done: i.done }])) }), score: alignment(visible, cfg.score.countFrom), savings: savings(visible.findings.filter(f => f.status === 'open'), cfg.cost) };
    // the page each kind of source lives on, so the landmarks open the real Confluence page or API file
    const pages = {};
    for (const f of visible.findings) for (const e of f.evidence) {
      const kind = e.from === 'contract' ? 'contract' : e.from === 'live' ? 'meeting' : e.from;
      if (kind !== 'ticket' && e.sourceUrl && !pages[kind]) pages[kind] = e.sourceUrl.split('#')[0];
    }
    const { client, projects } = await switchable([...counts.keys()]);
    return { project, client, projects, after, links: pages, look: cfg.city };
  } catch (e) {
    if (needsAccess(e)) throw e;
    throw new Error(e.message);
  }
}
