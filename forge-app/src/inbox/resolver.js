// Back end of the Drift inbox page.
import api from '@forge/api';
import Resolver from '@forge/resolver';
import { companyJira } from '../company/atlassian.js';
import { SETUP_KEY } from '../company/load.js';
import { isComplete, loadDemo } from '../demo-data/load.js';
import { kvsBackend } from '../drift/kvs-backend.js';
import { tickets } from '../demo-data/scenario.js';
import { applyAnswers, questionsPage, questionsToAsk, readAnswers } from '../drift/answers.js';
import { alignment, recordScore } from '../drift/score.js';
import { firstCheck, readLinks } from '../drift/first-check.js';
import { watchedPages } from '../drift/watch.js';
import { defineReview, reviewable, seen } from './review.js';
import { config, confluence, jira, needsAccess, store } from './shared.js';
import { atLeast } from '../drift/config.js';
import { queueCheck } from './watcher.js';

// the project comes from Jira's own context, never from what the page sends
const projectKeyOf = req => req.context.extension.project.key;

// What the page shows about the demo. Lists only what has been created so far.
function demoView(demo, canOpen = () => true) {
  if (!demo) return null;
  return {
    complete: isComplete(demo),
    pages: Object.values(demo.pages).filter(p => canOpen(p.id)).map(({ title, url }) => ({ title, url })),
    tickets: tickets.filter(t => demo.issues[t.ref]).map(t => ({ key: demo.issues[t.ref], summary: t.summary, section: t.section ?? null })),
  };
}

// Shows the pages as being checked straight away, rather than when the job gets its turn
async function startCheck(records, options) {
  await Promise.all(records.map(({ error, ...r }) => store.savePage({ ...r, ...(r.state === 'done' ? { checked: true } : {}), state: 'checking', at: new Date().toISOString() })));
  await queueCheck({ pageIds: records.map(r => r.pageId), ...options });
}

// The watched pages this person can open. Their names alone can say more than they should.
async function pagesFor(projectKey) {
  const pages = await watchedPages(store, projectKey);
  const { canOpen } = await seen([], { pageIds: pages.map(p => p.pageId) });
  return pages.filter(p => canOpen(p.pageId));
}

// The client answers page: what was sent, how much is answered, and how many new questions could go out.
// `findings` are the ones this person may see
async function clientView(sent, findings, pending) {
  const byId = new Map(findings.map(f => [f.id, f]));
  return {
    toAsk: pending ? 0 : questionsToAsk(findings).length, // half a list of questions is no use to a client
    ...(sent ? { page: { title: sent.title, url: sent.url, at: sent.at, asked: sent.questions.length, answered: sent.questions.filter(q => byId.get(q.id)?.answer).length } } : {}),
  };
}

const resolver = new Resolver();

resolver.define('overview', async req => {
  const projectKey = projectKeyOf(req);
  const [demo, findings, pages, links, setup, sent] = await Promise.all([store.getDemo(projectKey), store.findingsForProject(projectKey), watchedPages(store, projectKey), store.linksForProject(projectKey), kvsBackend.get(SETUP_KEY), store.clientPage(projectKey)]);
  const cfg = await config();
  const shown = findings.filter(f => f.status !== 'open' || atLeast(f.confidence, cfg.findings.minConfidence));
  // the trend is the whole project's, so it is worked out from everything; the page shows this person's share
  const all = alignment({ links: readLinks(links, pages), findings: shown }, cfg.score.countFrom);
  const pending = firstCheck(pages); // no score, totals, hours or cost until this is null
  const trend = pending ? [] : await recordScore(store, projectKey, all);
  const can = await seen(shown, { issueKeys: links.map(l => l.issueKey), pageIds: [...links, ...pages, ...Object.values(demo?.pages ?? {}).map(p => ({ pageId: p.id })), ...(sent ? [sent] : [])].map(p => p.pageId) });
  const mine = links.filter(l => can.tickets.has(l.issueKey) && can.canOpen(l.pageId));
  const seesAll = mine.length === links.length && can.shown.length === shown.length;
  const score = seesAll ? all : alignment({ links: readLinks(mine, pages), findings: can.shown }, cfg.score.countFrom);
  // a project of the demo client was loaded from the Workverse page, so its inbox doesn't offer Drift's own demo
  const partOf = setup?.projects?.includes(projectKey) ? setup.name : null;
  return {
    projectKey, partOf, demo: demoView(demo, can.canOpen), pages: pages.filter(p => can.canOpen(p.pageId)), pending, score: pending ? null : score, trend: seesAll ? trend : [], cost: pending ? null : cfg.cost,
    client: await clientView(sent && can.canOpen(sent.pageId) ? sent : null, can.shown, pending), ...reviewable(shown, can),
  };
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
    return { pages: await pagesFor(projectKey) };
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(e.message);
    return { error: e.message };
  }
});

// The space most of a project's tickets have their spec in. Some may be linked to another project's spec too, and this
// project's questions must not end up in that one's space.
function homeSpace(links) {
  const uses = new Map();
  for (const l of links) if (l.spaceId) uses.set(l.spaceId, (uses.get(l.spaceId) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// Creates the page, as the PM, in the space the project's pages are in
resolver.define('sendQuestions', async req => {
  const projectKey = projectKeyOf(req);
  try {
    if (firstCheck(await watchedPages(store, projectKey))) return { error: "Drift hasn't read all of this project's pages yet, so its list of questions isn't complete yet." };
    // only what this person can see: the page goes to a client, under their name
    const { shown: findings } = await seen(await store.findingsForProject(projectKey));
    const questions = questionsToAsk(findings);
    if (!questions.length) return { error: 'There are no open questions to send.' };
    const spaceId = (await store.getDemo(projectKey))?.spaceId ?? homeSpace(await store.linksForProject(projectKey));
    if (!spaceId) return { error: 'Link a ticket to a spec first, so Drift knows which Confluence space to use.' };
    const at = new Date();
    const date = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const title = `Questions for the client: ${projectKey}, ${date} ${at.toISOString().slice(11, 16)} UTC`;
    const page = await confluence().createPage({ spaceId, title, html: questionsPage({ project: projectKey, questions, date }) });
    const sent = { projectKey, pageId: page.id, url: page.url, title: page.title, at: at.toISOString(), questions };
    await store.saveClientPage(sent);
    return { client: await clientView(sent, findings) };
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
    if (!(await companyJira((path, init) => api.asUser().requestJira(path, init)).isAdmin())) return { error: 'Only a Jira admin can load demo data.' };
    if (req.payload.fresh) await store.forgetDemo(projectKey);
    const demo = await loadDemo({ jira: jira(), confluence: confluence(), store, projectKey, spaceId: req.payload.spaceId, accountId: req.context.accountId });
    // The app ignores its own page events, so it starts the first check itself. Jira's search takes a moment to find new tickets.
    const record = (kind, { id, title, url }) => ({ pageId: id, title, url, spaceId: demo.spaceId, kind });
    await startCheck([record('meeting', demo.pages.meeting), record('spec', demo.pages.spec)], { full: true, delayInSeconds: 15 });
    return { demo: demoView(demo), pages: await pagesFor(projectKey) };
  } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(e.message);
    return { error: e.message, demo: demoView(await store.getDemo(projectKey)) };
  }
});

export const inboxResolver = resolver.getDefinitions();
