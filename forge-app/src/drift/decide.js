// M6: what happens when a PM decides on a finding. This is the only place the app changes an existing ticket.
import { paragraph } from './adf.js';
import { planEdit } from './edit.js';
import { STALE } from './store.js';

const MAX_TEXT = 2000;
const SOURCES = { spec: 'Spec', meeting: 'Meeting notes', ticket: 'Ticket', contract: 'API file' };

/** Something the PM can act on, worded for them. */
export class DecisionError extends Error {}

const text = (value, ...marks) => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) });
const strong = { type: 'strong' };

/** The Jira comment for an approved finding: what to settle, why, and the quotes behind it. */
export function commentFor(finding, words) {
  return {
    type: 'doc', version: 1, content: [
      ...words.split(/\n+/).filter(l => l.trim()).map(l => paragraph(l.trim())),
      { type: 'paragraph', content: [text('Why: ', strong), text(finding.summary)] },
      { type: 'bulletList', content: finding.evidence.map(e => ({
        type: 'listItem', content: [{ type: 'paragraph', content: [text(SOURCES[e.from] ?? 'Source', { type: 'link', attrs: { href: e.sourceUrl } }), text(`: “${e.quote}”`)] }],
      })) },
    ],
  };
}

const one = async (store, issueKey, id, fn) => {
  const r = await store.whileClaimed(issueKey, id, fn);
  if (!r) throw new DecisionError('Someone else is deciding on this finding right now. Reload to see the current list.');
  return r;
};

const canEdit = f => Boolean(f.proposedEdit);
export const stuck = f => f.status === 'approved' && Boolean(f.decision?.writing) && Date.now() - new Date(f.decision.at) > STALE;

/** What approving would do to the ticket as it is now, or null when the finding is only a question. */
export async function previewEdit({ finding, jira }) {
  if (!canEdit(finding)) return null;
  const { how, before, after } = planEdit((await jira.issue(finding.issueKey)).adf, finding);
  return { how, before, after };
}

/**
 * Writes to Jira, then marks the finding approved.
 * @param {{ issueKey: string, id: string, how: 'edit' | 'comment', words?: string, seen?: { how: string, before: string | null },
 *   accountId: string, jira: object, store: object }} input seen is the preview the PM approved
 */
export const approve = input => one(input.store, input.issueKey, input.id, () => write(input));

async function write({ issueKey, id, how, words, seen, accountId, jira, store }) {
  const finding = await store.getFinding(issueKey, id);
  if (!finding) throw new DecisionError('This finding no longer applies. Reload to see the current list.');
  if (finding.status !== 'open') throw new DecisionError('Someone has already decided on this finding. Reload to see the current list.');
  const said = (words ?? finding.proposedEdit ?? finding.proposedQuestion ?? finding.summary).trim();
  if (!said) throw new DecisionError('Write something first.');
  if (said.length > MAX_TEXT) throw new DecisionError(`Keep it under ${MAX_TEXT} characters.`);

  let send;
  if (how === 'edit') {
    if (!canEdit(finding)) throw new DecisionError('This finding has no suggested edit. Post it as a comment instead.');
    const plan = planEdit((await jira.issue(issueKey)).adf, finding, said);
    if (seen && (seen.how !== plan.how || (seen.before ?? null) !== plan.before)) throw new DecisionError('The ticket has changed since you opened this. Close it and review it again.');
    send = () => jira.setDescription(issueKey, plan.adf);
  } else if (how === 'comment') send = () => jira.comment(issueKey, commentFor(finding, said));
  else throw new DecisionError('Choose to update the ticket or to post a comment.');

  // marked first, so if the app dies half way the finding doesn't come back and get written twice
  const decision = { how, text: said, by: accountId, at: new Date().toISOString() };
  await store.decideFinding(issueKey, id, 'approved', { ...decision, writing: true });
  try { await send(); } catch (e) {
    await store.decideFinding(issueKey, id, 'open');
    if (e.status === 403 || e.status === 404) throw new DecisionError(`You don't have permission to ${how === 'edit' ? 'edit' : 'comment on'} ${issueKey}.`);
    throw e;
  }
  return store.decideFinding(issueKey, id, 'approved', decision);
}

export const dismiss = ({ issueKey, id, accountId, store }) => one(store, issueKey, id, async () => {
  const finding = await store.getFinding(issueKey, id);
  if (finding?.status !== 'open') throw new DecisionError('Someone has already decided on this finding. Reload to see the current list.');
  return store.decideFinding(issueKey, id, 'dismissed', { by: accountId, at: new Date().toISOString() });
});

/** Brings back a dismissed finding. Approved ones have already changed Jira, so they stay decided. */
export const reopen = ({ issueKey, id, store }) => one(store, issueKey, id, async () => {
  const finding = await store.getFinding(issueKey, id);
  if (!finding || (finding.status !== 'dismissed' && !stuck(finding))) throw new DecisionError('Only a dismissed finding can be reopened.');
  return store.decideFinding(issueKey, id, 'open');
});
