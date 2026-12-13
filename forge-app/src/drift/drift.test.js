import test from 'node:test';
import assert from 'node:assert/strict';
import { confluenceClient } from './clients/confluence.js';
import { readJson } from './clients/http.js';
import { jiraClient } from './clients/jira.js';
import { memoryBackend } from './memory-backend.js';
import { makeFinding } from './model.js';
import { createStore } from './store.js';
import { containsQuote, sectionId } from './text.js';

const input = (over = {}) => ({
  type: 'spec_mismatch', issueKey: 'PROJ-4', subject: 'export-pdf', summary: 'Ticket does not say PDF', confidence: 'high',
  evidence: [{ quote: 'Customers can export an invoice as a PDF.', sourceUrl: 'https://x/wiki/1' }], ...over,
});
const finding = over => makeFinding(input(over)).finding;

test('a finding without usable evidence is refused', () => {
  for (const evidence of [undefined, [], [{ quote: '  ', sourceUrl: 'https://x' }], [{ quote: 'a quote' }]]) {
    const r = makeFinding(input({ evidence }));
    assert.equal(r.finding, null);
    assert.deepEqual(r.problems, ['no evidence']);
  }
});

test('a finding with a made-up type or confidence is refused', () => {
  assert.match(makeFinding(input({ type: 'vibes' })).problems[0], /unknown type/);
  assert.match(makeFinding(input({ confidence: 'certain' })).problems[0], /unknown confidence/);
});

test('the id follows the subject, not the wording', () => {
  assert.equal(finding().id, finding({ summary: 'Says it differently' }).id);
  assert.notEqual(finding().id, finding({ subject: 'export-gst' }).id);
  assert.notEqual(finding().id, finding({ issueKey: 'PROJ-5' }).id);
});

test('analysing again updates an open finding and leaves a decided one alone', async () => {
  const store = createStore(memoryBackend());
  const first = await store.upsertFinding(makeFinding(input(), new Date('2026-12-01')).finding);
  const again = await store.upsertFinding(makeFinding(input({ summary: 'Clearer wording' }), new Date('2026-12-05')).finding);
  assert.equal(again.summary, 'Clearer wording');
  assert.equal(again.createdAt, first.createdAt);

  await store.setFindingStatus('PROJ-4', first.id, 'dismissed');
  await store.upsertFinding(finding({ summary: 'Back again' }));
  const all = await store.findingsForIssue('PROJ-4');
  assert.equal(all.length, 1);
  assert.equal(all[0].status, 'dismissed');
  assert.equal(all[0].summary, 'Clearer wording');
});

test('lookups never mix up similar keys', async () => {
  const store = createStore(memoryBackend());
  for (const issueKey of ['PROJ-4', 'PROJ-42', 'PROJX-4']) {
    await store.upsertFinding(finding({ issueKey }));
    await store.saveLink({ issueKey, pageId: '10', sectionId: 'invoice-export' });
  }
  assert.deepEqual((await store.findingsForIssue('PROJ-4')).map(f => f.issueKey), ['PROJ-4']);
  assert.deepEqual((await store.findingsForProject('PROJ')).map(f => f.issueKey), ['PROJ-4', 'PROJ-42']);
  assert.deepEqual((await store.linksForIssue('PROJ-4')).map(l => l.issueKey), ['PROJ-4']);
  assert.equal((await store.linksForPage('10')).length, 3);
  assert.equal((await store.linksForPage('1')).length, 0);
});

test('saving a page again replaces what was extracted from it', async () => {
  const store = createStore(memoryBackend());
  assert.deepEqual(await store.listForPage('line', '10'), []);
  await store.saveForPage('line', '10', [{ id: 'a' }, { id: 'b' }]);
  await store.saveForPage('line', '10', [{ id: 'c' }]);
  assert.deepEqual(await store.listForPage('line', '10'), [{ id: 'c' }]);
  assert.throws(() => store.saveForPage('opinion', '10', []), /Unknown kind/);
});

test('quotes match despite spacing and curly quotes, but not when invented', () => {
  assert.ok(containsQuote('The portal\n  doesn’t store cards.', "portal doesn't store cards"));
  assert.ok(!containsQuote('The portal stores cards.', 'PDF only'));
  assert.ok(!containsQuote('anything', ''));
  assert.equal(sectionId('Invoice export'), 'invoice-export');
});

// ---- API clients, against canned responses ----
const reply = (status, body) => ({ ok: status < 400, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const fake = replies => {
  const calls = [];
  const request = async (path, init = {}) => { calls.push({ path: path.value ?? String(path.value_ ?? path), init }); return replies.shift(); };
  return { calls, request };
};

test('errors carry what Atlassian said, whatever shape it came in', async () => {
  await assert.rejects(readJson(reply(400, { errorMessages: ['No project'], errors: { summary: 'Required' } }), 'X'), /X failed \(400\): No project; summary: Required/);
  await assert.rejects(readJson(reply(400, { errors: [{ title: 'Bad title', detail: null }] }), 'X'), /Bad title/);
  await assert.rejects(readJson(reply(502, 'Bad gateway'), 'X'), /Bad gateway/);
  await assert.rejects(readJson(reply(404, ''), 'X'), /no details given/);
});

test('picks a type that needs no extra fields, preferring stories and tasks', async () => {
  const types = { issueTypes: [{ id: '1', name: 'Bug', subtask: false }, { id: '2', name: 'Sub-task', subtask: true }, { id: '3', name: 'Story', subtask: false }, { id: '4', name: 'Task', subtask: false }] };
  const storyFields = { fields: [{ fieldId: 'summary', required: true }, { fieldId: 'customfield_1', name: 'Team', required: true, hasDefaultValue: false }] };
  const taskFields = { fields: [{ fieldId: 'summary', required: true }, { fieldId: 'labels', required: false }] };
  const { request } = fake([reply(200, types), reply(200, storyFields), reply(200, taskFields)]);
  const t = await jiraClient(request).creatableType('PROJ');
  assert.equal(t.name, 'Task');
  assert.deepEqual(t.fields, ['summary', 'labels']);
});

test('bulk create says which tickets failed and keeps the ones that worked', async () => {
  const { request } = fake([reply(201, { issues: [{ key: 'PROJ-1' }, { key: 'PROJ-2' }], errors: [{ failedElementNumber: 1, elementErrors: { errorMessages: [], errors: { summary: 'Too long' } } }] })]);
  const r = await jiraClient(request).createIssues([{}, {}, {}]);
  assert.deepEqual(r.created, ['PROJ-1', null, 'PROJ-2']);
  assert.deepEqual(r.errors, ['summary: Too long']);
});

test('bulk create reports the reasons when every ticket is rejected', async () => {
  const bad = n => ({ failedElementNumber: n, elementErrors: { errorMessages: [], errors: { labels: 'Not on screen' } } });
  const { request } = fake([reply(400, { issues: [], errors: [bad(0), bad(1)] })]);
  const r = await jiraClient(request).createIssues([{}, {}]);
  assert.deepEqual(r, { created: [null, null], errors: ['labels: Not on screen'] });
});

test('bulk create passes on a refusal that is not about the tickets', async () => {
  const { request } = fake([reply(403, { errorMessages: ['No permission'] })]);
  await assert.rejects(jiraClient(request).createIssues([{}]), /No permission/);
});

test('a page comes back with a full link, and a file upload is valid multipart', async () => {
  const { calls, request } = fake([
    reply(200, { id: '10', title: 'Spec', version: { number: 1 }, _links: { base: 'https://x.atlassian.net/wiki', webui: '/spaces/S/pages/10' } }),
    reply(200, { results: [{ id: 'att5' }] }),
  ]);
  const c = confluenceClient(request);
  assert.equal((await c.createPage({ spaceId: '1', title: 'Spec', html: '<p>x</p>' })).url, 'https://x.atlassian.net/wiki/spaces/S/pages/10');
  await c.attachJson({ pageId: '10', filename: 'api.json', json: { a: 1 } });
  const { headers, body } = calls[1].init;
  const boundary = headers['content-type'].match(/boundary=(.+)$/)[1];
  const form = await new Response(body, { headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } }).formData();
  assert.deepEqual(JSON.parse(await form.get('file').text()), { a: 1 });
  assert.equal(form.get('file').name, 'api.json');
  assert.equal(form.get('minorEdit'), 'true');
});

test('JSON files on a page are listed with v2 and downloaded with v1', async () => {
  const { calls, request } = fake([
    reply(200, { results: [{ id: 'att1', title: 'billing-api.json', mediaType: 'application/json', webuiLink: '/pages/viewpageattachments.action?pageId=10' }, { id: 'att2', title: 'logo.png', mediaType: 'image/png' }], _links: { base: 'https://x.atlassian.net/wiki' } }),
    reply(200, { openapi: '3.0.3' }),
  ]);
  const [file, ...rest] = await confluenceClient(request).jsonAttachments('10');
  assert.equal(rest.length, 0, 'only JSON files');
  assert.equal(JSON.parse(file.text).openapi, '3.0.3');
  assert.equal(file.url, 'https://x.atlassian.net/wiki/pages/viewpageattachments.action?pageId=10');
  assert.match(calls[1].path, /child\/attachment\/att1\/download/);
});

test('comments and description edits go to the right Jira endpoints', async () => {
  const { calls, request } = fake([reply(201, { id: '100' }), { ok: true, status: 204, text: async () => '' }]);
  const j = jiraClient(request);
  assert.deepEqual(await j.addComment('PROJ-1', { type: 'doc' }), { id: '100' });
  await j.setDescription('PROJ-1', { type: 'doc', content: [] });
  assert.match(calls[0].path, /issue\/PROJ-1\/comment$/);
  assert.equal(JSON.parse(calls[0].init.body).body.type, 'doc');
  assert.equal(calls[1].init.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[1].init.body), { fields: { description: { type: 'doc', content: [] } } });
});
