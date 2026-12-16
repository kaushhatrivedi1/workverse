// Back end of the Drift inbox page.
import Resolver from '@forge/resolver';
import { isComplete, loadDemo } from '../demo-data/load.js';
import { tickets } from '../demo-data/scenario.js';
import { alignment, recordScore } from '../drift/score.js';
import { watchedPages } from '../drift/watch.js';
import { defineReview, reviewable } from './review.js';
import { confluence, jira, needsAccess, store } from './shared.js';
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

// Shows the pages as being checked straight away, rather than when the job gets its turn
async function startCheck(records, options) {
  await Promise.all(records.map(({ error, ...r }) => store.savePage({ ...r, state: 'checking', at: new Date().toISOString() })));
  await queueCheck({ pageIds: records.map(r => r.pageId), ...options });
}

const resolver = new Resolver();

resolver.define('overview', async req => {
  const projectKey = projectKeyOf(req);
  const [demo, findings, pages, links] = await Promise.all([store.getDemo(projectKey), store.findingsForProject(projectKey), watchedPages(store, projectKey), store.linksForProject(projectKey)]);
  const score = alignment({ links, findings });
  const trend = await recordScore(store, projectKey, score);
  return { projectKey, demo: demoView(demo), pages, score, trend, ...(await reviewable(findings)) };
});

defineReview(resolver, (req, issueKey) => issueKey.startsWith(`${projectKeyOf(req)}-`));

resolver.define('checkPage', async req => {
  const projectKey = projectKeyOf(req);
  const watched = (await watchedPages(store, projectKey)).find(p => p.pageId === req.payload.pageId);
  if (!watched) return { error: 'This page is no longer watched. Reload to see the current list.' };
  try {
    await confluence().page(watched.pageId); // the check runs as the app, so first make sure this person can see the page
    const record = await store.getPage(watched.pageId);
    await startCheck([record ?? { ...watched, kind: 'spec' }], { full: true });
    return { pages: await watchedPages(store, projectKey) };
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
    return { demo: demoView(demo), pages: await watchedPages(store, projectKey) };
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(e.message);
    return { error: e.message, demo: demoView(await store.getDemo(projectKey)) };
  }
});

export const inboxResolver = resolver.getDefinitions();
