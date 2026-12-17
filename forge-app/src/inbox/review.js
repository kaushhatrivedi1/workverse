// Deciding on a finding, shared by the inbox and the issue panel. Everything here runs as the person clicking, so
// they can only see and change what Jira and Confluence already let them.
import { pageOf, readablePages } from '../drift/access.js';
import { approve, DecisionError, dismiss, previewEdit, reopen, stuck } from '../drift/decide.js';
import { confluence, jira, needsAccess, store } from './shared.js';

/** Open and decided findings this person may see, with each ticket's status. */
export async function reviewable(findings) {
  if (!findings.length) return { open: [], decided: [], hidden: 0 };
  const [can, issues] = await Promise.all([readablePages(findings.map(pageOf), confluence()), jira().issues([...new Set(findings.map(f => f.issueKey))])]);
  const ticketOf = new Map(issues.map(i => [i.key, i]));
  const shown = findings.filter(f => ticketOf.has(f.issueKey) && (!pageOf(f) || can.has(pageOf(f))));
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

/** Adds the review calls to a resolver. `allowed` says whether this screen may touch that ticket. */
export function defineReview(resolver, allowed) {
  const define = (name, fn) => resolver.define(name, async req => {
    const { issueKey, id } = req.payload ?? {};
    try {
      if (typeof issueKey !== 'string' || typeof id !== 'string' || !allowed(req, issueKey)) throw new DecisionError('That finding belongs to another project.');
      const finding = await store.getFinding(issueKey, id);
      const visible = finding && (!pageOf(finding) || (await readablePages([pageOf(finding)], confluence())).size > 0);
      if (!visible) throw new DecisionError('This finding no longer applies. Reload to see the current list.');
      return await fn({ finding, issueKey, id, payload: req.payload, accountId: req.context.accountId });
    } catch (e) {
      if (needsAccess(e)) throw e;
      if (!(e instanceof DecisionError)) console.error(`${name} ${issueKey}: ${e.message}`);
      return { error: e.message };
    }
  });

  define('finding', async ({ finding }) => ({ finding, edit: await previewEdit({ finding, jira: jira() }) }));
  define('approve', async ({ issueKey, id, payload, accountId }) => {
    await approve({ issueKey, id, how: payload.how, words: payload.words, seen: payload.seen, accountId, jira: jira(), store });
    return { ok: true };
  });
  define('dismiss', async ({ issueKey, id, accountId }) => { await dismiss({ issueKey, id, accountId, store }); return { ok: true }; });
  define('reopen', async ({ issueKey, id }) => { await reopen({ issueKey, id, store }); return { ok: true }; });
}
