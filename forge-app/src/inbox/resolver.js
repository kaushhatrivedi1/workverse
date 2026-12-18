// Back end of the Drift inbox page.
import Resolver from '@forge/resolver';
import { SETUP_KEY } from '../company/load.js';
import { isComplete, loadDemo } from '../demo-data/load.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { tickets } from '../demo-data/scenario.js';
import { applyAnswers, questionsPage, questionsToAsk, readAnswers } from '../drift/answers.js';
import { alignment, recordScore } from '../drift/score.js';
import { watchedPages } from '../drift/watch.js';
import { defineReview, reviewable } from './review.js';
import { config, confluence, jira, needsAccess, store } from './shared.js';
import { atLeast } from '../drift/config.js';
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

// The client answers page: what was sent, how much is answered, and how many new questions could go out
async function clientView(projectKey, findings) {
  const sent = await store.clientPage(projectKey);
  const byId = new Map(findings.map(f => [f.id, f]));
  return {
    toAsk: questionsToAsk(findings).length,
    ...(sent ? { page: { title: sent.title, url: sent.url, at: sent.at, asked: sent.questions.length, answered: sent.questions.filter(q => byId.get(q.id)?.answer).length } } : {}),
  };
}

const resolver = new Resolver();

resolver.define('overview', async req => {
  const projectKey = projectKeyOf(req);
  const [demo, findings, pages, links, setup] = await Promise.all([store.getDemo(projectKey), store.findingsForProject(projectKey), watchedPages(store, projectKey), store.linksForProject(projectKey), kvsBackend.get(SETUP_KEY)]);
  const cfg = await config();
  const shown = findings.filter(f => f.status !== 'open' || atLeast(f.confidence, cfg.findings.minConfidence));
  const score = alignment({ links, findings: shown }, cfg.score.countFrom);
  const trend = await recordScore(store, projectKey, score);
  // a project of the demo client was loaded from the Workverse page, so its inbox doesn't offer Drift's own demo
  const partOf = setup?.projects?.includes(projectKey) ? setup.name : null;
  return { projectKey, partOf, demo: demoView(demo), pages, score, trend, cost: cfg.cost, client: await clientView(projectKey, shown), ...(await reviewable(shown)) };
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

// Creates the page, as the PM, in the space the project's pages are in
resolver.define('sendQuestions', async req => {
  const projectKey = projectKeyOf(req);
  try {
    const findings = await store.findingsForProject(projectKey);
    const questions = questionsToAsk(findings);
    if (!questions.length) return { error: 'There are no open questions to send.' };
    const spaceId = (await store.getDemo(projectKey))?.spaceId ?? (await watchedPages(store, projectKey))[0]?.spaceId;
    if (!spaceId) return { error: 'Link a ticket to a spec first, so Drift knows which Confluence space to use.' };
    const at = new Date();
    const date = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const title = `Questions for the client: ${projectKey}, ${date} ${at.toISOString().slice(11, 16)} UTC`;
    const page = await confluence().createPage({ spaceId, title, html: questionsPage({ project: projectKey, questions, date }) });
    await store.saveClientPage({ projectKey, pageId: page.id, url: page.url, title: page.title, at: at.toISOString(), questions });
    return { client: await clientView(projectKey, await store.findingsForProject(projectKey)) };
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(`sendQuestions: ${e.message}`);
    return { error: e.message };
  }
});

// Reads the answers now, as the PM, rather than waiting for the page event
resolver.define('readAnswers', async req => {
  const projectKey = projectKeyOf(req);
  try {
    const sent = await store.clientPage(projectKey);
    if (!sent) return { error: 'No questions have been sent yet.' };
    const changed = await applyAnswers({ sent, answers: readAnswers((await confluence().page(sent.pageId)).adf), store });
    return { changed: changed.length };
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(`readAnswers: ${e.message}`);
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
