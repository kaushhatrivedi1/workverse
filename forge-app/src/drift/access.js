// Which findings one person may see. Background checks read tickets and pages as the app, so their results can quote
// things this person can't open. Every screen and the Rovo agent go through `seenBy`, so there is one rule to get
// right. `jira` and `confluence` must be the person asking, never the app.
import { skipUnreadable } from './analyse.js';

/** The Confluence page a finding came from. Every scope is "<check>:<page id>:...". */
export const pageOf = finding => finding.scope?.split(':')[1];

/**
 * Every page a finding draws on: the one it was found on, the meeting notes whose decisions the check was told about,
 * and the page the client answered on.
 */
export const pagesOf = finding => [...new Set([pageOf(finding), ...(finding.basis ?? []), finding.answer?.pageId].filter(Boolean).map(String))];

/** Which of these pages this person can open. */
export async function readablePages(pageIds, confluence) {
  const ids = [...new Set(pageIds.filter(Boolean).map(String))];
  const pages = await Promise.all(ids.map(id => confluence.page(id).catch(skipUnreadable)));
  return new Set(ids.filter((_, i) => pages[i]));
}

/**
 * The findings this person may see: they can open the ticket and every page behind the finding. Anything else is left
 * out whole, because the summary, the question and the suggested edit can all repeat what the page says.
 * @returns {Promise<{ shown: object[], tickets: Map<string, object>, canOpen: (pageId: string) => boolean }>}
 *   tickets: the ones they can open, by key. canOpen: for the pages asked about, here or in `pageIds`
 */
export async function seenBy({ jira, confluence }, findings, { issueKeys = [], pageIds = [] } = {}) {
  const keys = [...new Set([...findings.map(f => f.issueKey), ...issueKeys])];
  const [issues, pages] = await Promise.all([keys.length ? jira.issues(keys) : [], readablePages([...findings.flatMap(pagesOf), ...pageIds], confluence)]);
  const tickets = new Map(issues.map(i => [i.key, i]));
  return {
    // a finding with no known source is left out too
    shown: findings.filter(f => tickets.has(f.issueKey) && pagesOf(f).length > 0 && pagesOf(f).every(id => pages.has(id))),
    tickets, canOpen: id => pages.has(String(id)),
  };
}
