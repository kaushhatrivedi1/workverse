// Watches Confluence. A page event puts a job on the queue, and the worker does the slow part.
import { InvocationError, InvocationErrorCode, Queue } from '@forge/events';
import { analyseTicket } from '../drift/analyse.js';
import { applyAnswers, readAnswers } from '../drift/answers.js';
import { isBusy } from '../drift/llm/chain.js';
import { checkStep, isWatched } from '../drift/watch.js';
import { ticketNeedsCheck } from '../drift/live.js';
import { confluenceAsApp, jiraAsApp, model, store } from './shared.js';

const queue = new Queue({ key: 'drift-jobs' });
const MAX_RETRIES = 2;

// Start no new AI work after this long. One section can take up to 12 minutes when the service is slow and has to be
// asked again (Forge ends a request after 3), and Forge ends the whole job after 15.
const STEP_MS = 2 * 60_000;

/** One job runs at a time, so two quick edits to a page can't overwrite each other's results. */
const push = (body, delayInSeconds, key = 'drift') => queue.push({ body, concurrency: { key, limit: 1 }, ...(delayInSeconds ? { delayInSeconds } : {}) });
export const queueCheck = ({ pageIds, issueKey, answersPageId, full = false, delayInSeconds }) =>
  push(answersPageId ? { answersPageId } : issueKey ? { issueKey } : { pageIds, full }, delayInSeconds);
/** A check someone is waiting for in front of a ticket, so it doesn't queue behind whole pages. */
export async function queueTicketCheck(issueKey) {
  await store.saveTicketCheck(issueKey, { state: 'checking', at: new Date().toISOString() });
  await push({ issueKey, asked: true }, 0, 'drift-ticket');
}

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

/**
 * Checks a linked ticket again after Drift changed its wording. The trigger leaves Drift's own edits out (ignoreSelf),
 * so onTicketChange never hears of them. The ticket is already changed by now, so a failure here is only logged.
 */
export async function checkAgain(issueKey) {
  try {
    if ((await store.linksForIssue(issueKey)).length) await queueCheck({ issueKey, delayInSeconds: 5 });
  } catch (e) { console.error(`Checking ${issueKey} again: ${e.message}`); }
}

// Forge repeats a job that throws or runs out of time for up to 24 hours, and every repeat could mean paid model calls.
// So errors are caught, only a busy service is tried again, twice, and long work goes on in a new job, step by step.
export async function driftWorker(event) {
  const app = { jira: jiraAsApp(), confluence: confluenceAsApp(), store, model };
  const { answersPageId, issueKey, asked, ...pages } = event.body;
  let errors = [], step = null;
  try {
    if (answersPageId) {
      const sent = await store.clientPageById(answersPageId);
      if (sent) await applyAnswers({ sent, answers: readAnswers((await app.confluence.page(sent.pageId)).adf), store });
    } else if (issueKey) {
      const { notes } = await analyseTicket({ issueKey, ...app });
      if (asked) await store.saveTicketCheck(issueKey, { state: 'done', at: new Date().toISOString(), notes });
    } else step = await checkStep({ ...pages, ...app, until: Date.now() + STEP_MS });
  } catch (e) {
    console.error(`Page check: ${e.message}`);
    if (asked) await store.saveTicketCheck(issueKey, { state: 'done', at: new Date().toISOString(), notes: [{ text: `The check didn't finish. ${e.message}`, pageId: null }] });
    errors = [e];
  }
  if (step?.next) await push(step.next, step.wait ? 60 : 0);
  const busy = errors.some(isBusy);
  if (busy && !asked && (event.retryContext?.retryCount ?? 0) < MAX_RETRIES) {
    return new InvocationError({ retryAfter: 60, retryReason: InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED });
  }
}
