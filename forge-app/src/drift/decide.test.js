import test from 'node:test';
import assert from 'node:assert/strict';
import { adfLines, bullets, doc, heading, paragraph } from './adf.js';
import { approve, commentFor, dismiss, previewEdit, reopen } from './decide.js';
import { planEdit } from './edit.js';
import { memoryBackend } from './memory-backend.js';
import { makeFinding } from './model.js';
import { createStore } from './store.js';

const make = over => makeFinding({
  type: 'spec_mismatch', issueKey: 'AC-1', subject: 's', scope: 'spec:1:x', summary: 'The spec wants 25.', confidence: 'high', proposedEdit: 'Show 25 invoices per page.',
  evidence: [{ quote: 'The list shows 25 invoices per page.', sourceUrl: 'https://x/1', from: 'spec' }, { quote: 'Show 50 invoices', sourceUrl: 'https://x/AC-1', from: 'ticket' }], ...over,
}).finding;
const fromSpec = [{ quote: 'GST is separate.', sourceUrl: 'https://x/1', from: 'spec' }];
const quoting = quote => [{ quote: 'API says', sourceUrl: 'https://x/1', from: 'contract' }, { quote, sourceUrl: 'https://x/AC-1', from: 'ticket' }];
const ticket = () => doc(paragraph('Customers need pages.'), heading('Acceptance criteria'), bullets(['Show 50 invoices per page, newest first.', 'Keep it fast.']), heading('Notes'), paragraph('Ask Sam.'));
const lines = adf => adfLines(adf, { code: true });

// ---- changing a description ----
test('a conflicting line is swapped, and nothing else moves', () => {
  const before = ticket();
  const r = planEdit(before, make());
  assert.deepEqual([r.how, r.before, r.after], ['replace', 'Show 50 invoices per page, newest first.', 'Show 25 invoices per page.']);
  assert.deepEqual(lines(r.adf), ['Customers need pages.', 'Acceptance criteria', 'Show 25 invoices per page.', 'Keep it fast.', 'Notes', 'Ask Sam.']);
  assert.deepEqual(before, ticket()); // the original is never touched
});

test('a missing requirement joins the acceptance criteria, wherever they are', () => {
  const missing = make({ proposedEdit: 'GST is on its own line.', evidence: fromSpec });
  assert.deepEqual(lines(planEdit(ticket(), missing).adf).slice(1, 5), ['Acceptance criteria', 'Show 50 invoices per page, newest first.', 'Keep it fast.', 'GST is on its own line.']);
  assert.deepEqual(lines(planEdit(null, missing).adf), ['Acceptance criteria', 'GST is on its own line.']);
  assert.deepEqual(lines(planEdit(doc(paragraph('Hi.')), missing).adf), ['Hi.', 'Acceptance criteria', 'GST is on its own line.']);
  const again = planEdit(planEdit(ticket(), missing).adf, missing);
  assert.equal(lines(again.adf).filter(l => l === 'GST is on its own line.').length, 1);
});

test('a line with a link, a mention or a second sentence is kept, and the new wording is added', () => {
  const mention = doc({ type: 'paragraph', content: [{ type: 'text', text: 'Show 50 invoices, says ' }, { type: 'mention', attrs: { id: '1', text: '@Sam' } }] });
  const two = doc(paragraph('Show 50 invoices per page. Export is out of scope.'));
  for (const adf of [mention, two]) {
    const r = planEdit(adf, make());
    assert.equal(r.how, 'add');
    assert.deepEqual(r.adf.content[0], adf.content[0]);
  }
});

test('a wrong API name is swapped inside its line, keeping the code style', () => {
  const adf = doc(paragraph('The total matters.'), bullets(['Read `total`, `totalCents` and `status`.']));
  const r = planEdit(adf, make({ type: 'contract_mismatch', evidence: quoting('Read total, totalCents and status.'), proposedEdit: 'Use `gross`.', fix: { find: 'total', replace: 'gross' } }));
  assert.deepEqual(lines(r.adf), ['The total matters.', 'Read `gross`, `totalCents` and `status`.']);
  const path = planEdit(doc(paragraph('Call `GET /customer/{id}/invoices` or `GET /customer/{id}`.')), make({ type: 'contract_mismatch', evidence: quoting('Call GET'), fix: { find: 'GET /customer/{id}', replace: 'GET /customers/{id}' } }));
  assert.equal(path.after, 'Call `GET /customer/{id}/invoices` or `GET /customers/{id}`.');
});

test('two fixes to one line both land', () => {
  const fix = (find, replace) => make({ type: 'contract_mismatch', evidence: quoting('Read invoiceId and total.'), fix: { find, replace } });
  const first = planEdit(doc(bullets(['Read `invoiceId` and `total`.'])), fix('invoiceId', 'id'));
  assert.deepEqual(lines(planEdit(first.adf, fix('total', 'totalCents')).adf), ['Read `id` and `totalCents`.']);
});

test('the PM\'s own wording wins, and backticks become code', () => {
  assert.deepEqual(lines(planEdit(ticket(), make(), 'Show 30, from `pageSize`.').adf)[2], 'Show 30, from `pageSize`.');
  const fixed = planEdit(doc(bullets(['Read `total`.'])), make({ type: 'contract_mismatch', evidence: quoting('Read total.'), fix: { find: 'total', replace: 'totalCents' } }), 'Read `totalCents` and divide by 100.');
  assert.deepEqual(lines(fixed.adf), ['Read `totalCents` and divide by 100.']);
});

test('a missing header never replaces the line it was found on', () => {
  const r = planEdit(doc(bullets(['Call `POST /pay`.'])), make({ type: 'contract_mismatch', evidence: quoting('Call POST /pay.'), proposedEdit: 'Send the `X-Key` header.' }));
  assert.deepEqual(lines(r.adf), ['Call `POST /pay`.', 'Acceptance criteria', 'Send the `X-Key` header.']);
});

// ---- deciding ----
async function site({ finding = make(), fail } = {}) {
  const store = createStore(memoryBackend());
  await store.upsertFinding(finding);
  const wrote = [];
  let adf = ticket();
  const write = kind => async (key, body) => { if (fail) throw Object.assign(new Error('no'), { status: fail }); wrote.push([kind, key, body]); if (kind === 'edit') adf = body; };
  const jira = { issue: async key => ({ key, summary: 'S', adf }), setDescription: write('edit'), comment: write('comment') };
  const args = { issueKey: 'AC-1', id: finding.id, accountId: 'pm', jira, store };
  return { store, wrote, args, jira, finding, set: a => { adf = a; }, now: () => store.getFinding('AC-1', finding.id) };
}

test('approving an edit updates the ticket once and records who did it', async () => {
  const s = await site();
  const seen = await previewEdit({ finding: s.finding, jira: s.jira });
  await approve({ ...s.args, how: 'edit', words: seen.after, seen });
  assert.deepEqual(s.wrote.map(w => w[0]), ['edit']);
  const { status, decision } = await s.now();
  assert.equal(status, 'approved');
  assert.deepEqual([decision.how, decision.by, decision.writing], ['edit', 'pm', undefined]);
  await assert.rejects(approve({ ...s.args, how: 'edit' }), /already decided/);
  assert.equal(s.wrote.length, 1);
});

test('two clicks at once write once', async () => {
  const s = await site();
  const done = await Promise.allSettled([approve({ ...s.args, how: 'comment' }), approve({ ...s.args, how: 'comment' }), dismiss(s.args)]);
  assert.equal(done.filter(d => d.status === 'fulfilled').length, 1);
  assert.equal(s.wrote.length, (await s.now()).status === 'approved' ? 1 : 0);
});

test('a write that died half way can be reopened, but only after a while', async () => {
  const s = await site();
  const half = at => s.store.decideFinding('AC-1', s.finding.id, 'approved', { how: 'edit', by: 'pm', at: at.toISOString(), writing: true });
  await half(new Date());
  await assert.rejects(reopen(s.args), /Only a dismissed/);
  await half(new Date(Date.now() - 5 * 60 * 1000));
  assert.equal((await reopen(s.args)).status, 'open');
});

test('if the ticket changed since the preview, nothing is written', async () => {
  const s = await site();
  const seen = await previewEdit({ finding: s.finding, jira: s.jira });
  s.set(doc(bullets(['Show 50 invoices, or 100 on big screens.'])));
  await assert.rejects(approve({ ...s.args, how: 'edit', seen }), /has changed since/);
  assert.equal(s.wrote.length, 0);
  assert.equal((await s.now()).status, 'open');
});

test('if Jira refuses, the finding stays open', async () => {
  for (const [fail, message] of [[403, /permission to edit AC-1/], [500, /no/]]) {
    const s = await site({ fail });
    await assert.rejects(approve({ ...s.args, how: 'edit' }), message);
    assert.equal((await s.now()).status, 'open');
    assert.equal((await s.now()).decision, undefined);
  }
});

test('a question is posted as a comment with its reason and quotes, and is never an edit', async () => {
  const q = make({ type: 'unknown', proposedEdit: undefined, proposedQuestion: 'Which format?', evidence: fromSpec });
  const s = await site({ finding: q });
  await assert.rejects(approve({ ...s.args, how: 'edit' }), /no suggested edit/);
  await assert.rejects(approve({ ...s.args, how: 'comment', words: '  ' }), /Write something/);
  await approve({ ...s.args, how: 'comment', words: 'PDF or CSV?' });
  const body = s.wrote[0][2];
  assert.deepEqual(adfLines(body), ['PDF or CSV?', 'Why: The spec wants 25.', 'Spec: “GST is separate.”']);
  assert.equal(commentFor(q, 'x').content[2].content[0].content[0].content[0].marks[0].attrs.href, 'https://x/1');
});

test('a dismissed finding writes nothing, stays away on the next check, and can come back', async () => {
  const s = await site();
  await dismiss(s.args);
  await s.store.replaceFindings('spec:1:x', [s.finding]);
  assert.equal((await s.now()).status, 'dismissed');
  await reopen(s.args);
  assert.deepEqual([(await s.now()).status, (await s.now()).decision], ['open', undefined]);
  assert.equal(s.wrote.length, 0);
  await approve({ ...s.args, how: 'comment' });
  await assert.rejects(reopen(s.args), /Only a dismissed/);
});
