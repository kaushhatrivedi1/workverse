import test from 'node:test';
import assert from 'node:assert/strict';
import { doc, paragraph } from './adf.js';
import { AGREED, commentFor, decide, proposal, withAgreedChange } from './approve.js';
import { memoryBackend } from './memory-backend.js';
import { makeFinding } from './model.js';
import { createStore } from './store.js';

const base = {
  issueKey: 'PROJ-7', confidence: 'high', scope: 'spec:1:x',
  evidence: [{ quote: 'The list shows 25 invoices per page.', sourceUrl: 'https://x/wiki/1', from: 'spec' }, { quote: 'Show 50 invoices per page.', sourceUrl: 'https://x/browse/PROJ-7', from: 'ticket' }],
};
const editFinding = makeFinding({ ...base, type: 'spec_mismatch', subject: 'r1', summary: 'Ticket says 50 per page; spec says 25', proposedEdit: 'Show 25 invoices per page.' }).finding;
const questionFinding = makeFinding({ ...base, type: 'unknown', subject: 'q1', summary: 'Sort order not stated', proposedQuestion: 'Should overdue invoices come first?' }).finding;

function setup() {
  const store = createStore(memoryBackend());
  const calls = [];
  let description = doc(paragraph('Show 50 invoices per page.'));
  const jira = {
    issue: async key => ({ key, summary: 'Paging', adf: description }),
    setDescription: async (key, adf) => { calls.push(['description', key]); description = adf; },
    addComment: async (key, adf) => { calls.push(['comment', key, adf]); return { id: `c${calls.length}` }; },
  };
  return { store, jira, calls, description: () => description };
}
const text = node => JSON.stringify(node);

test('approving an edit adds it under Agreed changes and comments with the evidence', async () => {
  const s = setup();
  await s.store.upsertFinding(editFinding);
  const done = await decide({ ...s, issueKey: 'PROJ-7', id: editFinding.id, action: 'approve', accountId: 'pm1', now: new Date('2026-12-14') });
  assert.equal(done.status, 'approved');
  assert.deepEqual(done.decision, { at: '2026-12-14T00:00:00.000Z', by: 'pm1', text: 'Show 25 invoices per page.', edited: false, wrote: ['description', 'comment'], commentId: 'c2' });
  assert.match(text(s.description()), /Show 50 invoices per page\./, 'the original text stays');
  assert.match(text(s.description()), new RegExp(`${AGREED}.*Show 25 invoices per page`));
  const comment = text(s.calls[1][2]);
  assert.match(comment, /The list shows 25 invoices per page/);
  assert.match(comment, /https:\/\/x\/wiki\/1/);
});

test('approving a question only comments, and an edited question is posted as edited', async () => {
  const s = setup();
  await s.store.upsertFinding(questionFinding);
  const done = await decide({ ...s, issueKey: 'PROJ-7', id: questionFinding.id, action: 'approve', text: 'Do overdue invoices go first, or newest first?' });
  assert.deepEqual(s.calls.map(c => c[0]), ['comment']);
  assert.equal(done.decision.edited, true);
  assert.match(text(s.calls[0][2]), /Question: Do overdue invoices go first/);
});

test('dismissing writes nothing to Jira, and a decided finding cannot be decided again', async () => {
  const s = setup();
  await s.store.upsertFinding(editFinding);
  assert.equal((await decide({ ...s, issueKey: 'PROJ-7', id: editFinding.id, action: 'dismiss' })).status, 'dismissed');
  assert.deepEqual(s.calls, []);
  await assert.rejects(decide({ ...s, issueKey: 'PROJ-7', id: editFinding.id, action: 'approve' }), /already dismissed/);
  assert.deepEqual(s.calls, []);
});

test('a failed Jira write leaves the finding open', async () => {
  const s = setup();
  await s.store.upsertFinding(questionFinding);
  s.jira.addComment = async () => { throw new Error('Commenting on PROJ-7 failed (403): No permission'); };
  await assert.rejects(decide({ ...s, issueKey: 'PROJ-7', id: questionFinding.id, action: 'approve' }), /No permission/);
  assert.equal((await s.store.findingsForIssue('PROJ-7'))[0].status, 'open');
});

test('a finding that is gone says so', async () => {
  const s = setup();
  await assert.rejects(decide({ ...s, issueKey: 'PROJ-7', id: 'nope', action: 'approve' }), /gone/);
});

test('a second agreed change joins the same list', () => {
  const once = withAgreedChange(doc(paragraph('Story.')), 'First.');
  const twice = withAgreedChange(once, 'Second.');
  assert.equal(twice.content.filter(n => n.type === 'heading').length, 1);
  assert.equal(twice.content.at(-1).content.length, 2);
  assert.equal(withAgreedChange(null, 'From nothing.').content.length, 2);
});

test('blank edited text falls back to the proposal', () => {
  assert.deepEqual(proposal(editFinding, '   '), { kind: 'edit', text: 'Show 25 invoices per page.', edited: false });
  assert.match(text(commentFor(questionFinding, proposal(questionFinding))), /Not answered: Sort order not stated/);
});
