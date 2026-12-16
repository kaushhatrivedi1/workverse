import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAnswers, questionsPage, questionsToAsk, readAnswers } from './answers.js';
import { memoryBackend } from './memory-backend.js';
import { makeFinding } from './model.js';
import { createStore } from './store.js';

const finding = (issueKey, subject, over = {}) => makeFinding({ type: 'unknown', issueKey, subject, summary: `${subject}?`, scope: 'unknown:1:x', confidence: 'high', evidence: [{ quote: 'Export the list.', sourceUrl: 'https://x/1', from: 'spec' }], proposedQuestion: `Which ${subject}?`, ...over }).finding;

// a table as Confluence gives it back once the client has typed in it
const cell = (t, type = 'tableCell') => ({ type, content: [{ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] }] });
const page = rows => ({ type: 'doc', content: [{ type: 'table', content: [
  { type: 'tableRow', content: ['Ref', 'Question', 'Answer'].map(t => cell(t, 'tableHeader')) },
  ...rows.map(r => ({ type: 'tableRow', content: r.map(t => cell(t)) })),
] }] });

test('questions to ask skip low confidence, answered and decided findings', () => {
  const qs = questionsToAsk([finding('AC-2', 'format'), finding('AC-1', 'size', { confidence: 'medium' }), finding('AC-3', 'colour', { confidence: 'low' }), { ...finding('AC-4', 'time'), status: 'dismissed' }, { ...finding('AC-5', 'zone'), answer: { text: 'UTC' } }]);
  assert.deepEqual(qs.map(q => [q.ref, q.issueKey]), [['Q1', 'AC-2'], ['Q2', 'AC-1']]);
});

test('the page escapes the questions and has an empty answer for each', () => {
  const html = questionsPage({ project: 'Acme <portal>', date: '15 Dec 2026', questions: [{ ref: 'Q1', question: 'PDF & CSV, or <b>PDF</b>?' }] });
  assert.match(html, /Acme &lt;portal&gt;/);
  assert.match(html, /PDF &amp; CSV, or &lt;b&gt;PDF&lt;\/b&gt;\?/);
  assert.match(html, /<td><p>Q1<\/p><\/td>.*<td><p><\/p><\/td><\/tr>/);
});

test('answers are read by ref; empty rows and the header are skipped', () => {
  assert.deepEqual(readAnswers(page([['Q1', 'Which format?', '  Both,  PDF and CSV. '], ['Q2', 'Which size?', ''], ['note', 'x', 'y']])), [{ ref: 'Q1', answer: 'Both, PDF and CSV.' }]);
});

test('an answer is kept on its finding, survives a recheck, and is not saved twice', async () => {
  const store = createStore(memoryBackend());
  const f = finding('AC-2', 'format');
  await store.upsertFinding(f);
  const sent = { questions: [{ ref: 'Q1', issueKey: 'AC-2', id: f.id }] };
  const answers = [{ ref: 'Q1', answer: 'Both.' }, { ref: 'Q9', answer: 'Not ours.' }];
  assert.equal((await applyAnswers({ sent, answers, store })).length, 1);
  assert.equal((await applyAnswers({ sent, answers, store })).length, 0, 'the same answer again changes nothing');
  await store.upsertFinding(f); // the ticket is checked again
  assert.equal((await store.getFinding('AC-2', f.id)).answer.text, 'Both.');
});

test('the page is found again by its id', async () => {
  const store = createStore(memoryBackend());
  await store.saveClientPage({ projectKey: 'AC', pageId: '77', questions: [] });
  assert.equal((await store.clientPageById('77')).projectKey, 'AC');
  assert.equal(await store.clientPageById('78'), null);
});
