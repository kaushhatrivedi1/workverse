// Watches Confluence. A page event puts a job on the queue, and the worker does the slow part.
import { InvocationError, InvocationErrorCode, Queue } from '@forge/events';
import { checkPages, isWatched } from '../drift/watch.js';
import { confluenceAsApp, jiraAsApp, model, store } from './shared.js';

const queue = new Queue({ key: 'drift-jobs' });
const MAX_RETRIES = 2;

/** One job runs at a time, so two quick edits to a page can't overwrite each other's results. */
export const queueCheck = ({ pageIds, full = false, delayInSeconds }) => queue.push({
  body: { pageIds, full }, concurrency: { key: 'drift', limit: 1 }, ...(delayInSeconds ? { delayInSeconds } : {}),
});

export async function onPageChange(event) {
  if (event.selfGenerated) return; // Forge's own ignoreSelf filter only works for Jira events
  // an attachment event is about the page the file is on, and only API files matter
  const file = event.attachment;
  if (file && !/\.json$/i.test(file.title ?? '')) return;
  const { id, space } = file ? { id: file.container?.id, space: file.space } : event.content ?? {};
  if (!id || !isWatched(await store.allLinks(), { pageId: id, spaceId: space?.id })) return;
  await queueCheck({ pageIds: [String(id)] });
}

// Forge repeats a job that throws for up to 24 hours, and every repeat could mean paid model calls. So errors are
// caught, and only a busy service is tried again, twice.
export async function driftWorker(event) {
  let errors;
  try { errors = await checkPages({ ...event.body, jira: jiraAsApp(), confluence: confluenceAsApp(), store, model }); } catch (e) {
    console.error(`Page check: ${e.message}`);
    errors = [e];
  }
  const busy = errors.some(e => e.status === 429 || e.status >= 500);
  if (busy && (event.retryContext?.retryCount ?? 0) < MAX_RETRIES) {
    return new InvocationError({ retryAfter: 60, retryReason: InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED });
  }
}
