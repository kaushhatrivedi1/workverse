// Which findings one person may see. Background checks read pages as the app, so their results can quote pages that
// this person can't open. `jira` and `confluence` must be the person asking.
import { skipUnreadable } from './analyse.js';

/** The Confluence page a finding came from. Every scope is "<check>:<page id>:...". */
export const pageOf = finding => finding.scope?.split(':')[1];

/** Which of these pages this person can open. */
export async function readablePages(pageIds, confluence) {
  const ids = [...new Set(pageIds.filter(Boolean))];
  const pages = await Promise.all(ids.map(id => confluence.page(id).catch(skipUnreadable)));
  return new Set(ids.filter((_, i) => pages[i]));
}
