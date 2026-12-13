// Back end of the Drift inbox page.
import Resolver from '@forge/resolver';
import { decide } from '../drift/approve.js';
import { isComplete, loadDemo } from '../demo-data/load.js';
import { tickets } from '../demo-data/scenario.js';
import { confluence, isOpen, jira, needsAccess, store } from './shared.js';
import { queueCheck } from './watcher.js';

// the project comes from Jira's own context, never from what the page sends
const projectKeyOf = req => req.context.extension.project.key;

// What the page shows about the demo. Lists only what has been created so far.
function demoView(demo) {
  if (!demo) return null;
  return {
    complete: isComplete(demo),
    pages: Object.values(demo.pages).map(({ title, url }) => ({ title, url })),
    tickets: tickets.filter(t => demo.issues[t.ref]).map(t => ({ key: demo.issues[t.ref], summary: t.summary, section: t.section ?? null })),
  };
}

// The pages the app keeps an eye on for this project: every linked spec, and meeting notes in the same spaces.
async function watchedPages(projectKey) {
  const [links, records] = await Promise.all([store.linksForProject(projectKey), store.allPages()]);
  const spaces = new Set(links.map(l => l.spaceId).filter(Boolean));
  const list = new Map(links.map(l => [l.pageId, { pageId: l.pageId, title: l.pageTitle, url: l.pageUrl, spaceId: l.spaceId, state: 'new' }]));
  for (const r of records) if (list.has(r.pageId) || (r.kind === 'meeting' && spaces.has(r.spaceId))) list.set(r.pageId, r);
  return [...list.values()].sort((a, b) => a.title.localeCompare(b.title));
}

// Shows the pages as being checked straight away, rather than when the job gets its turn
async function startCheck(records, options) {
  await Promise.all(records.map(({ error, ...r }) => store.savePage({ ...r, state: 'checking', at: new Date().toISOString() })));
  await queueCheck({ pageIds: records.map(r => r.pageId), ...options });
}

const resolver = new Resolver();

const RECENT = 10; // decided findings shown under the open ones

// open findings, most confident first; then the latest decisions
async function findingsView(projectKey) {
  const all = await store.findingsForProject(projectKey);
  const rank = { high: 0, medium: 1, low: 2 };
  const show = ({ id, type, issueKey, summary, evidence, proposedEdit, proposedQuestion, confidence, status, decision }) =>
    ({ id, type, issueKey, summary, evidence, proposedEdit, proposedQuestion, confidence, status, decision });
  return {
    findings: all.filter(isOpen).sort((a, b) => rank[a.confidence] - rank[b.confidence] || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true })).map(show),
    decided: all.filter(f => !isOpen(f) && f.decision).sort((a, b) => b.decision.at.localeCompare(a.decision.at)).slice(0, RECENT).map(show),
  };
}

resolver.define('overview', async req => {
  const projectKey = projectKeyOf(req);
  const [demo, findings, pages] = await Promise.all([store.getDemo(projectKey), findingsView(projectKey), watchedPages(projectKey)]);
  return { demo: demoView(demo), pages, ...findings };
});

// Approve (with the PM's own wording, if they edited it) or dismiss. Runs as the PM, so Jira applies their permissions.
resolver.define('decide', async req => {
  const projectKey = projectKeyOf(req);
  const { issueKey, id, action, text } = req.payload;
  if (typeof issueKey !== 'string' || !issueKey.startsWith(`${projectKey}-`)) return { error: 'That ticket is not in this project.' };
  try {
    await decide({ issueKey, id, action, text, accountId: req.context.accountId, jira: jira(), store });
    return findingsView(projectKey);
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(`decide: ${e.message}`);
    return { error: e.message, ...(await findingsView(projectKey)) };
  }
});

resolver.define('checkPage', async req => {
  const projectKey = projectKeyOf(req);
  const watched = (await watchedPages(projectKey)).find(p => p.pageId === req.payload.pageId);
  if (!watched) return { error: 'This page is no longer watched. Reload to see the current list.' };
  try {
    await confluence().page(watched.pageId); // the check runs as the app, so first make sure this person can see the page
    const record = await store.getPage(watched.pageId);
    await startCheck([record ?? { ...watched, kind: 'spec' }], { full: true });
    return { pages: await watchedPages(projectKey) };
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(e.message);
    return { error: e.message };
  }
});

resolver.define('spaces', async () => {
  try { return { spaces: await confluence().spaces() }; } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(e.message);
    return { error: `Couldn't reach Confluence${e.status ? ` (${e.status})` : ''}. Ask an admin to connect this app to Confluence, then reload.` };
  }
});

resolver.define('loadDemo', async req => {
  const projectKey = projectKeyOf(req);
  try {
    if (req.payload.fresh) await store.forgetDemo(projectKey);
    const demo = await loadDemo({ jira: jira(), confluence: confluence(), store, projectKey, spaceId: req.payload.spaceId, accountId: req.context.accountId });
    // The app ignores its own page events, so it starts the first check itself. Jira's search takes a moment to find new tickets.
    const record = (kind, { id, title, url }) => ({ pageId: id, title, url, spaceId: demo.spaceId, kind });
    await startCheck([record('meeting', demo.pages.meeting), record('spec', demo.pages.spec)], { full: true, delayInSeconds: 15 });
    return { demo: demoView(demo), pages: await watchedPages(projectKey) };
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(e.message);
    return { error: e.message, demo: demoView(await store.getDemo(projectKey)) };
  }
});

export const inboxResolver = resolver.getDefinitions();
