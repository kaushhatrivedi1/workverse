import test from 'node:test';
import assert from 'node:assert/strict';
import { adfLines, adfSections, bullets, doc, heading, paragraph } from './adf.js';
import { analyseTicket, linkTicket, suggestLink, unlinkTicket } from './analyse.js';
import { askForJson, BadAnswer, schemaProblems } from './llm/json.js';
import { NoRecording, recordedModel, requestKey } from './llm/recorded.js';
import { memoryBackend } from './memory-backend.js';
import { specCheckSchema } from './schemas/spec-check.js';
import { checkSection } from './spec-check.js';
import { createStore } from './store.js';
import { suggestSection } from './suggest.js';
import { sectionId } from './text.js';

// ---- reading documents ----
test('splits a page into sections, and a section includes its smaller headings', () => {
  const page = doc(paragraph('Intro.'), heading('Export', 2), bullets(['PDF only. Never Word.']), heading('Limits', 3), paragraph('Ten a day. Admins too.'), heading('Sign-in', 2), bullets(['MFA.']));
  const s = adfSections(page, sectionId);
  assert.deepEqual(s.map(x => [x.id, x.lines]), [
    ['export', ['PDF only. Never Word.', 'Ten a day.', 'Admins too.']],
    ['limits', ['Ten a day.', 'Admins too.']],
    ['sign-in', ['MFA.']],
  ]);
});

test('two headings with the same words get different ids', () => {
  assert.deepEqual(adfSections(doc(heading('Notes'), heading('Notes')), sectionId).map(s => s.id), ['notes', 'notes-2']);
});

test('reads nested lists, tables, tasks and mentions', () => {
  const li = (...content) => ({ type: 'listItem', content });
  const cell = (type, t) => ({ type, content: [paragraph(t)] });
  const page = doc(
    { type: 'bulletList', content: [li(paragraph('Outer'), { type: 'bulletList', content: [li(paragraph('Inner'))] })] },
    { type: 'table', content: [{ type: 'tableRow', content: [cell('tableHeader', 'Field'), cell('tableHeader', 'Rule')] }, { type: 'tableRow', content: [cell('tableCell', 'ABN'), cell('tableCell', '11 digits')] }] },
    { type: 'taskList', content: [{ type: 'taskItem', content: [{ type: 'mention', attrs: { text: '@Sam' } }, { type: 'text', text: ' to check' }] }] },
    { type: 'panel', content: [paragraph('In a panel')] },
  );
  assert.deepEqual(adfLines(page), ['Outer', 'Inner', 'ABN | 11 digits', '@Sam to check', 'In a panel']);
  assert.deepEqual(adfLines(null), []);
});

// ---- talking to a model ----
const request = { system: 's', user: 'u', schema: { type: 'object', required: ['a'], properties: { a: { type: 'string', enum: ['x'] } } } };
const replies = (...list) => { const m = async () => list[m.calls++]; m.calls = 0; return m; };

test('a bad answer is asked for again once, then given up on', async () => {
  const good = replies('not json', '{"a":"x"}');
  assert.deepEqual(await askForJson(good, request), { a: 'x' });
  const bad = replies('{"a":"y"}', '{}', '{"a":"x"}');
  await assert.rejects(askForJson(bad, request), BadAnswer);
  assert.equal(bad.calls, 2);
});

test('a failing model is not asked twice', async () => {
  let calls = 0;
  await assert.rejects(askForJson(async () => { calls++; throw new Error('offline'); }, request), /offline/);
  assert.equal(calls, 1);
});

test('the schema check names what is wrong', () => {
  assert.deepEqual(schemaProblems(specCheckSchema, { lines: [] }), []);
  assert.match(schemaProblems(specCheckSchema, { lines: [{ line: 'R1' }] })[0], /lines\[0\]\.verdict is missing/);
  assert.match(schemaProblems(specCheckSchema, [])[0], /should be object/);
});

test('a saved answer only fits the exact same request', async () => {
  const model = recordedModel({ [requestKey(request)]: 'yes' });
  assert.equal(await model(request), 'yes');
  await assert.rejects(model({ ...request, user: 'u2' }), NoRecording);
});

// ---- the spec check ----
const page = { id: '10', title: 'Spec', url: 'https://x.atlassian.net/wiki/spaces/S/pages/10/Spec', version: 1 };
const section = { id: 'invoice-export', heading: 'Invoice export', lines: ['Export as PDF.', 'Admins only.', 'Agreed in May.'] };
const ticket = (n, ...lines) => ({ key: `PROJ-${n}`, summary: 'Export', lines, url: `https://x.atlassian.net/browse/PROJ-${n}` });
const verdict = (line, over = {}) => ({ line, verdict: 'missing', ticket: 'T1', ticketQuote: '', summary: 'Gap', proposedEdit: 'Fix it', confidence: 'high', ...over });
const answering = (...lines) => async () => JSON.stringify({ lines });
const check = (model, tickets = [ticket(1, 'Anyone can export.'), ticket(2, 'Second.')]) => checkSection({ page, section, tickets, model });

test('gaps become findings on the right ticket, quoting the spec and the ticket', async () => {
  const { findings, dropped } = await check(answering(
    verdict('R1', { ticket: 'T2' }), verdict('R2', { verdict: 'different', ticketQuote: 'Anyone can export.' }), verdict('R3', { verdict: 'not_a_requirement', ticket: '' }),
  ));
  assert.deepEqual(dropped, []);
  assert.deepEqual(findings.map(f => [f.issueKey, f.evidence]), [
    ['PROJ-2', [{ quote: 'Export as PDF.', sourceUrl: `${page.url}#Invoice-export`, from: 'spec' }]],
    ['PROJ-1', [{ quote: 'Admins only.', sourceUrl: `${page.url}#Invoice-export`, from: 'spec' }, { quote: 'Anyone can export.', sourceUrl: 'https://x.atlassian.net/browse/PROJ-1', from: 'ticket' }]],
  ]);
});

test('answers that do not hold up are dropped', async () => {
  const { findings, dropped } = await check(answering(
    verdict('R9'), verdict('R1', { ticket: 'T7' }), verdict('R2', { verdict: 'different', ticketQuote: 'made up words' }), verdict('R2'), verdict('R3', { confidence: 'low' }),
  ));
  assert.deepEqual(findings, []);
  assert.deepEqual(dropped.map(d => d.split(':')[0]), ['R9 missing', 'R1 missing', 'R2 different', 'R2 missing', 'R3 missing']);
});

test('the labels we gave the model never reach the reader', async () => {
  const { findings } = await check(answering(
    verdict('R1', { ticket: 'T1', summary: 'R1 wants a PDF, but ticket T1 and T2 do not say so.', proposedEdit: 'T2 exports a PDF.' }),
    verdict('R2', { ticket: 'T2', summary: 'T2 lets anyone in, and T4 slips are fine.' }),
  ));
  assert.equal(findings[0].summary, 'The spec wants a PDF, but this ticket and PROJ-2 do not say so.');
  assert.equal(findings[0].proposedEdit, 'PROJ-2 exports a PDF.');
  assert.equal(findings[1].summary, 'This ticket lets anyone in, and T4 slips are fine.');
});

test('nothing is asked when there is nothing to check', async () => {
  const never = async () => { throw new Error('asked'); };
  assert.deepEqual(await checkSection({ page, section: { ...section, lines: [] }, tickets: [ticket(1)], model: never }), { findings: [], dropped: [] });
});

// ---- linking and checking a ticket ----
function site(tickets = { 'PROJ-1': 'Anyone can export.', 'PROJ-2': 'Second.' }) {
  const denied = () => Object.assign(new Error('denied'), { status: 404 });
  return {
    store: createStore(memoryBackend()),
    confluence: { jsonFiles: async () => [], page: async id => { if (id !== '10') throw denied(); return { ...page, adf: doc(heading('Invoice export', 2), bullets(section.lines), heading('Sign-in', 2), bullets(['Use two-factor codes.'])) }; } },
    jira: { issues: async () => [], issue: async key => { if (!tickets[key]) throw denied(); return { key, summary: 'Export', adf: doc(paragraph(tickets[key])) }; } },
  };
}
const link = (s, n, over = {}) => linkTicket({ issueKey: `PROJ-${n}`, pageId: '10', section: 'invoice-export', accountId: 'me', ...s, ...over });

test('linking records the page and heading, and refuses a section that is not there', async () => {
  const s = site();
  assert.equal((await link(s, 1)).heading, 'Invoice export');
  await assert.rejects(link(s, 1, { section: 'gone' }), /no longer on the page/);
  await assert.rejects(link(s, 1, { pageId: '99' }), /denied/);
  assert.equal((await s.store.linksForIssue('PROJ-1')).length, 1);
});

test('checking one ticket also files gaps on its neighbours, and a fixed gap goes away', async () => {
  const s = site();
  await link(s, 1); await link(s, 2);
  const both = await analyseTicket({ ...s, issueKey: 'PROJ-1', model: answering(verdict('R1'), verdict('R2', { ticket: 'T2' })) });
  assert.equal(both.findings.length, 1);
  assert.equal((await s.store.findingsForIssue('PROJ-2')).length, 1);

  const [decided] = await s.store.findingsForIssue('PROJ-2');
  await s.store.decideFinding('PROJ-2', decided.id, 'dismissed');
  const fixed = await analyseTicket({ ...s, issueKey: 'PROJ-1', model: answering(verdict('R1', { verdict: 'covered' })) });
  assert.equal(fixed.findings.length, 0);
  assert.equal((await s.store.findingsForIssue('PROJ-2'))[0].status, 'dismissed');
});

test('a neighbour this person cannot see is left out', async () => {
  const s = site();
  await link(s, 1); await link(s, 2);
  s.jira = site({ 'PROJ-1': 'Anyone can export.' }).jira;
  let prompt;
  await analyseTicket({ ...s, issueKey: 'PROJ-1', model: async r => { prompt = r.user; return '{"lines":[]}'; } });
  assert.ok(prompt.includes('T1') && !prompt.includes('T2'));
});

test('a section that was renamed is reported, not guessed at', async () => {
  const s = site();
  await s.store.saveLink({ issueKey: 'PROJ-1', pageId: '10', sectionId: 'old-name', heading: 'Old name', pageTitle: 'Spec', pageUrl: page.url });
  const r = await analyseTicket({ ...s, issueKey: 'PROJ-1', model: async () => { throw new Error('asked'); } });
  assert.match(r.problems[0], /"Old name" is no longer on the page/);
});

test('a spec page that is gone is reported', async () => {
  const s = site();
  await s.store.saveLink({ issueKey: 'PROJ-1', pageId: '99', pageTitle: 'Old spec', pageUrl: page.url });
  const r = await analyseTicket({ ...s, issueKey: 'PROJ-1', model: async () => { throw new Error('asked'); } });
  assert.match(r.problems[0], /was deleted, or Drift doesn't have access/);
  assert.ok(!r.problems[0].includes('Old spec'), 'the title of a page they may not open is not given away');
});

test('unlinking clears this ticket’s gaps and keeps its neighbour’s', async () => {
  const s = site();
  await link(s, 1); await link(s, 2);
  await analyseTicket({ ...s, issueKey: 'PROJ-1', model: answering(verdict('R1'), verdict('R2', { ticket: 'T2' })) });
  await unlinkTicket({ issueKey: 'PROJ-1', pageId: '10', section: 'invoice-export', store: s.store });
  assert.equal((await s.store.linksForIssue('PROJ-1')).length, 0);
  assert.equal((await s.store.findingsForIssue('PROJ-1')).length, 0);
  assert.equal((await s.store.findingsForIssue('PROJ-2')).length, 1);
});

test('suggests a section from pages the project already uses', async () => {
  const s = site({ 'PROJ-1': 'x', 'PROJ-3': 'Ask for a two-factor code at sign-in.' });
  assert.equal(await suggestLink({ ...s, issueKey: 'PROJ-3', projectKey: 'PROJ' }), null);
  await link(s, 1);
  assert.equal((await suggestLink({ ...s, issueKey: 'PROJ-3', projectKey: 'PROJ' })).section, 'sign-in');
});

test('suggests nothing when no section is close', () => {
  assert.equal(suggestSection('Redesign the office kitchen', [{ heading: 'Invoice export', lines: ['Export as PDF.'] }]), null);
});
