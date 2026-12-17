// Watches Confluence. A page event puts a job on the queue, and the worker does the slow part.
import { InvocationError, InvocationErrorCode, Queue } from '@forge/events';
import { analyseTicket } from '../drift/analyse.js';
import { applyAnswers, readAnswers } from '../drift/answers.js';
import { checkPages, isWatched } from '../drift/watch.js';
import { ticketNeedsCheck } from '../drift/live.js';
import { confluenceAsApp, jiraAsApp, model, store } from './shared.js';

const queue = new Queue({ key: 'drift-jobs' });
const MAX_RETRIES = 2;

/** One job runs at a time, so two quick edits to a page can't overwrite each other's results. */
export const queueCheck = ({ pageIds, issueKey, answersPageId, full = false, delayInSeconds }) => queue.push({
  body: answersPageId ? { answersPageId } : issueKey ? { issueKey } : { pageIds, full }, concurrency: { key: 'drift', limit: 1 }, ...(delayInSeconds ? { delayInSeconds } : {}),
});

export async function onPageChange(event) {
  if (event.selfGenerated) return; // Forge's own ignoreSelf filter only works for Jira events
  // an attachment event is about the page the file is on, and only API files matter
  const file = event.attachment;
  if (file && !/\.json$/i.test(file.title ?? '')) return;
  const { id, space } = file ? { id: file.container?.id, space: file.space } : event.content ?? {};
  // the client answered questions on the page Drift sent them
  if (!file && id && (await store.clientPageById(String(id)))) { await queueCheck({ answersPageId: String(id) }); return; }
  if (!id || !isWatched(await store.allLinks(), { pageId: id, spaceId: space?.id })) return;
  await queueCheck({ pageIds: [String(id)] });
}

// A ticket was written or edited. Linked tickets are checked again straight away, so a PM sees a mismatch while
// the ticket is still being written. Unlinked ones have no spec to compare with yet.
export async function onTicketChange(event) {
  const issueKey = event.issue?.key;
  if (!issueKey || !ticketNeedsCheck(event)) return;
  if (!(await store.linksForIssue(issueKey)).length) return;
  await queueCheck({ issueKey, delayInSeconds: 5 }); // a few seconds, so a burst of edits is checked once it settles
}

// Forge repeats a job that throws for up to 24 hours, and every repeat could mean paid model calls. So errors are
// caught, and only a busy service is tried again, twice.
export async function driftWorker(event) {
  let errors;
  try {
    const app = { jira: jiraAsApp(), confluence: confluenceAsApp(), store, model };
    if (event.body.answersPageId) {
      const sent = await store.clientPageById(event.body.answersPageId);
      if (sent) await applyAnswers({ sent, answers: readAnswers((await app.confluence.page(sent.pageId)).adf), store });
      errors = [];
    } else if (event.body.issueKey) errors = [...(await analyseTicket({ issueKey: event.body.issueKey, ...app })).problems].map(p => new Error(p));
    else errors = await checkPages({ ...event.body, ...app });
  } catch (e) {
    console.error(`Page check: ${e.message}`);
    errors = [e];
  }
  const busy = errors.some(e => e.status === 429 || e.status >= 500);
  if (busy && (event.retryContext?.retryCount ?? 0) < MAX_RETRIES) {
    return new InvocationError({ retryAfter: 60, retryReason: InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED });
  }
}
