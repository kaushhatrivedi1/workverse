// Back end of the issue panel: link this ticket to a spec section, and check it against the spec.
import Resolver from '@forge/resolver';
import { linkTicket, pageSections, suggestLink, unlinkTicket } from '../drift/analyse.js';
import { defineReview, mustEdit, seen } from './review.js';
import { confluence, isOpen, jira, needsAccess, store } from './shared.js';
import { queueCheck, queueTicketCheck } from './watcher.js';

// the ticket comes from Jira's own context, never from what the panel sends
const here = req => ({ issueKey: req.context.extension.issue.key, projectKey: req.context.extension.project.key });

const STUCK = 20 * 60_000;

const view = async issueKey => {
  const [links, all, check] = await Promise.all([store.linksForIssue(issueKey), store.findingsForIssue(issueKey), store.ticketCheck(issueKey)]);
  const notes = check?.notes ?? [];
  // a colleague may have linked a spec, or a background check quoted a page, that this person can't open
  const { shown, canOpen } = await seen(all.filter(isOpen), { issueKeys: [issueKey], pageIds: [...links, ...notes].map(l => l.pageId).filter(Boolean) });
  const mine = links.filter(l => canOpen(l.pageId));
  return { links: mine, hiddenLinks: links.length - mine.length, findings: shown,
    // a check that has said nothing for this long isn't coming back
    checking: check?.state === 'checking' && Date.now() - Date.parse(check.at) < STUCK,
    problems: notes.filter(n => !n.pageId || canOpen(n.pageId)).map(n => n.text), checkedAt: check?.state === 'done' ? check.at : null };
};

const resolver = new Resolver();

// every answer carries either what was asked for, or an `error` the panel can show
const define = (name, fn) => resolver.define(name, async req => {
  try { return await fn(req); } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(`${name}: ${e.message}`);
    return { error: e.message };
  }
});

define('panel', req => view(here(req).issueKey));

define('suggest', async req => ({ suggestion: await suggestLink({ ...here(req), jira: jira(), confluence: confluence(), store }) }));

define('pages', async () => ({ pages: await confluence().recentPages() }));

define('sections', async req => ({ sections: pageSections(await confluence().page(req.payload.pageId)).map(({ id, heading }) => ({ id, heading })) }));

define('link', async req => {
  const { issueKey } = here(req);
  const { pageId, section } = req.payload;
  await mustEdit(issueKey);
  const link = await linkTicket({ issueKey, pageId, section, accountId: req.context.accountId, confluence: confluence(), store });
  if (!(await store.getPage(link.pageId))) { // a page Drift has never read: check it, so the project's score means something
    await store.savePage({ pageId: link.pageId, title: link.pageTitle, url: link.pageUrl, spaceId: link.spaceId, kind: 'spec', state: 'checking', at: new Date().toISOString() });
    await queueCheck({ pageIds: [link.pageId], full: true });
  }
  return view(issueKey);
});

define('unlink', async req => {
  const { issueKey } = here(req);
  const { pageId, section } = req.payload;
  await mustEdit(issueKey);
  // the panel doesn't list a link to a page this person can't open, so it isn't theirs to remove either
  if (!(await seen([], { pageIds: [pageId] })).canOpen(pageId)) throw new Error("You can't open that page, so you can't remove its link.");
  await unlinkTicket({ issueKey, pageId, section, store });
  return view(issueKey);
});

// An AI answer can take longer than a page may wait (25 seconds), so the check runs in the background and the panel asks
// for the result. It runs as the app; `view` shows this person only what they can open.
define('analyse', async req => {
  const { issueKey } = here(req);
  await queueTicketCheck(issueKey);
  return view(issueKey);
});

defineReview(resolver, (req, issueKey) => issueKey === here(req).issueKey);

export const panelResolver = resolver.getDefinitions();
