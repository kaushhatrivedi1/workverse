// Spec City data for the 3D page inside Jira. Runs as the person viewing it, so it shows only projects, tickets and
// quotes they can open.
import api from '@forge/api';
import { companyJira } from '../company/atlassian.js';
import { SETUP_KEY } from '../company/load.js';
import { cityData, pickProject } from '../drift/city.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { savings } from '../drift/cost.js';
import { alignment } from '../drift/score.js';
import { firstCheck, readLinks } from '../drift/first-check.js';
import { watchedPages } from '../drift/watch.js';
import { config, needsAccess, store } from './shared.js';
import { seen } from './review.js';
import { atLeast } from '../drift/config.js';

const projectOf = key => key.slice(0, key.lastIndexOf('-'));

/** The projects this person can switch between, by name, and the client they belong to if the demo client is loaded. */
async function switchable(keys) {
  const setup = await kvsBackend.get(SETUP_KEY);
  const mine = companyJira((path, init) => api.asUser().requestJira(path, init));
  const found = await Promise.all(keys.map(k => mine.project(k).catch(e => { if (needsAccess(e)) throw e; return null; })));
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
    // choose only among projects this person can open, so nobody lands on one they can't, or learns that it exists
    const { client, projects } = await switchable([...counts.keys()]);
    const project = pickProject(new Map([...counts].filter(([k]) => projects.some(p => p.key === k))), projectKey);
    if (!project) throw new Error('No tickets are linked to a spec yet. Open the Drift inbox in a Jira project and load the demo data, or link a ticket.');
    const mine = links.filter(l => projectOf(l.issueKey) === project);
    const cfg = await config();
    const findings = (await store.findingsForProject(project)).filter(f => atLeast(f.confidence, cfg.findings.minConfidence));
    const { shown, tickets, canOpen } = await seen(findings, { issueKeys: mine.map(l => l.issueKey), pageIds: mine.map(l => l.pageId) });
    const watched = await watchedPages(store, project);
    const visible = { links: readLinks(mine, watched).filter(l => tickets.has(l.issueKey) && canOpen(l.pageId)), findings: shown };
    const after = { ...cityData({ ...visible, tickets: new Map([...tickets].map(([k, i]) => [k, { summary: i.summary, done: i.done }])) }), score: alignment(visible, cfg.score.countFrom), savings: savings(visible.findings.filter(f => f.status === 'open'), cfg.cost) };
    // the page each kind of source lives on, so the landmarks open the real Confluence page or API file
    const pages = {};
    for (const f of visible.findings) for (const e of f.evidence) {
      const kind = e.from === 'contract' ? 'contract' : e.from === 'live' ? 'meeting' : e.from;
      if (kind !== 'ticket' && e.sourceUrl && !pages[kind]) pages[kind] = e.sourceUrl.split('#')[0];
    }
    // tickets they can open whose spec they can't: left out, and said so
    const placed = new Set(after.sections.flatMap(s => s.tickets.map(t => t.key)));
    const hidden = new Set(mine.map(l => l.issueKey).filter(k => tickets.has(k) && !placed.has(k))).size;
    // tickets that also answer to something they can't open: drawn, but never passed off as checked in full
    const shownIds = new Set(shown.map(f => f.id));
    const partly = new Set([...mine.filter(l => !canOpen(l.pageId)), ...findings.filter(f => f.status === 'open' && !shownIds.has(f.id))].map(x => x.issueKey));
    for (const s of after.sections) for (const t of s.tickets) t.partly = partly.has(t.key);
    // until every page has been checked once, nothing that adds up leaves here, so the page can't show it by mistake
    const pending = firstCheck(watched);
    if (pending) {
      for (const k of ['score', 'savings', 'totals']) after[k] = null;
      for (const t of after.sections.flatMap(s => s.tickets)) { t.hours = null; for (const g of t.gaps) g.hours = null; }
    }
    return { project, client, projects, after, hidden, pending, links: pages, look: cfg.city };
  } catch (e) {
    if (needsAccess(e)) throw e;
    throw new Error(e.message);
  }
}
