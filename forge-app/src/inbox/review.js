// Deciding on a finding, shared by the inbox and the issue panel. Everything here runs as the person clicking, so
// they can only see and change what Jira and Confluence already let them.
import { seenBy } from '../drift/access.js';
import { approve, DecisionError, dismiss, previewEdit, reopen, stuck } from '../drift/decide.js';
import { confluence, jira, needsAccess, store } from './shared.js';
import { checkAgain } from './watcher.js';

/** What the person using the screen may see of these findings (see drift/access.js). */
export const seen = (findings, also) => seenBy({ jira: jira(), confluence: confluence() }, findings, also);

/** Open and decided findings for the inbox, from what `seen` let through, with each ticket's status. */
export function reviewable(findings, { shown, tickets: ticketOf }) {
  const row = f => {
    const t = ticketOf.get(f.issueKey);
    return { id: f.id, type: f.type, issueKey: f.issueKey, summary: f.summary, confidence: f.confidence, ticket: t.summary, status: t.status, done: t.done, answered: Boolean(f.answer) };
  };
  return {
    open: shown.filter(f => f.status === 'open').map(row),
    decided: shown.filter(f => f.status !== 'open').sort((a, b) => (b.decision?.at ?? '').localeCompare(a.decision?.at ?? ''))
      .map(f => ({ ...row(f), result: f.status, how: f.decision?.how, by: f.decision?.by, at: f.decision?.at, canReopen: f.status === 'dismissed' || stuck(f), stuck: stuck(f) })),
    hidden: findings.filter(f => f.status === 'open').length - shown.filter(f => f.status === 'open').length,
  };
}

/** Deciding for the whole team takes the same right as changing the ticket. */
export async function mustEdit(issueKey) {
  if (!(await jira().canEdit(issueKey))) throw new DecisionError(`You need permission to edit ${issueKey} to do this.`);
}

/** Approves a finding as the person asking. New wording can settle the ticket's other gaps or open new ones, so check it again. */
export async function approveFinding(input) {
  await approve({ ...input, jira: jira(), store });
  if (input.how === 'edit') await checkAgain(input.issueKey);
}

/** Adds the review calls to a resolver. `allowed` says whether this screen may touch that ticket. */
export function defineReview(resolver, allowed) {
  const define = (name, fn) => resolver.define(name, async req => {
    const { issueKey, id } = req.payload ?? {};
    try {
      if (typeof issueKey !== 'string' || typeof id !== 'string' || !allowed(req, issueKey)) throw new DecisionError('That finding belongs to another project.');
      const finding = await store.getFinding(issueKey, id);
      if (!finding || !(await seen([finding])).shown.length) throw new DecisionError('This finding no longer applies. Reload to see the current list.');
      return await fn({ finding, issueKey, id, payload: req.payload, accountId: req.context.accountId });
    } catch (e) {
      if (needsAccess(e)) throw e;
      if (!(e instanceof DecisionError)) console.error(`${name} ${issueKey}: ${e.message}`);
      return { error: e.message };
    }
  });

  define('finding', async ({ finding }) => ({ finding, edit: await previewEdit({ finding, jira: jira() }) }));
  define('approve', async ({ issueKey, id, payload, accountId }) => {
    await approveFinding({ issueKey, id, how: payload.how, words: payload.words, seen: payload.seen, accountId });
    return { ok: true };
  });
  // these two write nothing to Jira, so Jira can't refuse them: ask it first
  define('dismiss', async ({ issueKey, id, accountId }) => { await mustEdit(issueKey); await dismiss({ issueKey, id, accountId, store }); return { ok: true }; });
  define('reopen', async ({ issueKey, id }) => { await mustEdit(issueKey); await reopen({ issueKey, id, store }); return { ok: true }; });
}
