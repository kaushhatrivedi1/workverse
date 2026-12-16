// Back end of the issue panel: link this ticket to a spec section, and check it against the spec.
import Resolver from '@forge/resolver';
import { analyseTicket, linkTicket, pageSections, suggestLink, unlinkTicket } from '../drift/analyse.js';
import { pageOf, readablePages } from '../drift/access.js';
import { defineReview } from './review.js';
import { confluence, isOpen, jira, model, needsAccess, store } from './shared.js';

// the ticket comes from Jira's own context, never from what the panel sends
const here = req => ({ issueKey: req.context.extension.issue.key, projectKey: req.context.extension.project.key });

const view = async issueKey => {
  const [links, all] = await Promise.all([store.linksForIssue(issueKey), store.findingsForIssue(issueKey)]);
  const open = all.filter(isOpen);
  const can = await readablePages(open.map(pageOf), confluence()); // a background check may quote a page this person can't open
  return { links, findings: open.filter(f => !pageOf(f) || can.has(pageOf(f))) };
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
  await linkTicket({ issueKey, pageId, section, accountId: req.context.accountId, confluence: confluence(), store });
  return view(issueKey);
});

define('unlink', async req => {
  const { issueKey } = here(req);
  await unlinkTicket({ issueKey, pageId: req.payload.pageId, section: req.payload.section, store });
  return view(issueKey);
});

define('analyse', async req => {
  const { issueKey } = here(req);
  const { problems } = await analyseTicket({ issueKey, jira: jira(), confluence: confluence(), store, model });
  return { ...(await view(issueKey)), problems };
});

defineReview(resolver, (req, issueKey) => issueKey === here(req).issueKey);

export const panelResolver = resolver.getDefinitions();
