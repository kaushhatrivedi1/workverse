// M6: what happens when a PM decides on a finding. Nothing reaches Jira without this.
//   Approve a proposed edit:     the edit is added to the ticket under "Agreed changes", and a comment says why.
//   Approve a proposed question: the question is posted as a comment, with the evidence.
//   Dismiss:                     nothing is written; the finding stays dismissed when the ticket is checked again.
import { bullets, doc, heading, paragraph } from './adf.js';

export const AGREED = 'Agreed changes';

// same words as the inbox uses
const TYPE_LABELS = { unknown: 'Not answered', spec_mismatch: 'Differs from spec', meeting_change: 'Changed in a meeting', contract_mismatch: 'Differs from API', demo_gap: 'Not built' };

const SOURCE = { spec: 'Spec', meeting: 'Meeting notes', ticket: 'Ticket', contract: 'API contract', live: 'Meeting notes' };

const link = (text, href) => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] });

/** What the PM will write: the edited text if they changed it, otherwise the proposal. */
export function proposal(finding, text) {
  const kind = finding.proposedEdit ? 'edit' : 'question';
  const proposed = finding.proposedEdit ?? finding.proposedQuestion ?? '';
  const chosen = typeof text === 'string' && text.trim() ? text.trim() : proposed;
  return { kind, text: chosen, edited: chosen !== proposed };
}

/** The comment that records the decision, with the evidence it rests on. */
export function commentFor(finding, { kind, text }) {
  const label = TYPE_LABELS[finding.type] ?? 'Finding';
  const quotes = finding.evidence.map(e => ({
    type: 'listItem',
    content: [{ type: 'paragraph', content: [
      { type: 'text', text: `${SOURCE[e.from] ?? 'Source'}: “${e.quote}”` },
      ...(e.from !== 'ticket' && e.sourceUrl ? [{ type: 'text', text: ' ' }, link('Open', e.sourceUrl)] : []),
    ] }],
  }));
  return doc(
    paragraph(`${label}: ${finding.summary}`),
    ...(kind === 'question' ? [paragraph(`Question: ${text}`)] : [paragraph(`Added to the description: ${text}`)]),
    paragraph('Evidence:'),
    { type: 'bulletList', content: quotes },
  );
}

/**
 * The description with the agreed edit added as a bullet under "Agreed changes". The rest of the description is
 * left exactly as it was: the ticket's author can fold the change in later.
 */
export function withAgreedChange(adf, text) {
  const base = adf?.type === 'doc' ? adf : doc();
  const content = [...(base.content ?? [])];
  const at = content.findIndex(n => n.type === 'heading' && (n.content ?? []).map(c => c.text ?? '').join('').trim() === AGREED);
  if (at < 0) return { ...base, content: [...content, heading(AGREED), bullets([text])] };
  const list = content[at + 1];
  if (list?.type === 'bulletList') {
    content[at + 1] = { ...list, content: [...list.content, ...bullets([text]).content] };
  } else {
    content.splice(at + 1, 0, bullets([text]));
  }
  return { ...base, content };
}

/**
 * Carries out a PM's decision. Jira is written first and the finding marked afterwards, so a failed write leaves
 * the finding open to try again.
 * @param {{ issueKey: string, id: string, action: 'approve'|'dismiss', text?: string, accountId?: string,
 *   jira: object, store: object, now?: Date }} input
 */
export async function decide({ issueKey, id, action, text, accountId, jira, store, now = new Date() }) {
  const finding = (await store.findingsForIssue(issueKey)).find(f => f.id === id);
  if (!finding) throw new Error('This finding is gone. The ticket was probably checked again; reload the inbox.');
  if (finding.status !== 'open') throw new Error(`This finding was already ${finding.status}.`);
  const at = now.toISOString();
  const by = accountId ? { by: accountId } : {};

  if (action === 'dismiss') return store.decideFinding(issueKey, id, { status: 'dismissed', at, ...by });
  if (action !== 'approve') throw new Error(`Unknown action "${action}"`);

  const p = proposal(finding, text);
  if (!p.text) throw new Error('There is nothing to write. Add the text first.');
  const wrote = [];
  if (p.kind === 'edit') {
    const issue = await jira.issue(issueKey);
    await jira.setDescription(issueKey, withAgreedChange(issue.adf, p.text));
    wrote.push('description');
  }
  const comment = await jira.addComment(issueKey, commentFor(finding, p));
  wrote.push('comment');
  return store.decideFinding(issueKey, id, { status: 'approved', at, ...by, text: p.text, edited: p.edited, wrote, commentId: comment.id });
}
