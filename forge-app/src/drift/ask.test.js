import test from 'node:test';
import assert from 'node:assert/strict';
import { explainTicket, listGaps, recentGaps } from './ask.js';
import { memoryBackend } from './memory-backend.js';
import { makeFinding } from './model.js';
import { createStore } from './store.js';

const refuse = status => { throw Object.assign(new Error('no'), { status }); };

// Two tickets linked to a spec, one linked to a page only some people can open, and one with no spec
async function site({ sprint = [], canOpen = ['1', '2', '3'], noSprints = false, read = true, keys = ['AC-1', 'AC-2', 'AC-3', 'AC-4'], browse = true } = {}) {
  const store = createStore(memoryBackend());
  const link = (issueKey, pageId) => store.saveLink({ issueKey, pageId, pageTitle: `Page ${pageId}`, pageUrl: `https://x/${pageId}`, spaceId: '7', heading: 'Export', sectionId: 'export' });
  await Promise.all([link('AC-1', '1'), link('AC-2', '1'), link('AC-3', '2'), link('ACE-1', '1')]);
  const add = async (type, issueKey, pageId, over = {}) => {
    const scope = { unknown: `unknown:${pageId}:export`, spec_mismatch: `spec:${pageId}:export`, meeting_change: `meeting:${pageId}` }[type];
    const { finding } = makeFinding({ type, issueKey, subject: `${type}${pageId}`, summary: `${type} on ${issueKey}`, scope, confidence: 'high', evidence: [{ quote: `Quote ${pageId}`, sourceUrl: `https://x/${pageId}`, from: 'spec' }], ...over });
    await store.upsertFinding(finding);
    return finding;
  };
  await add('unknown', 'AC-1', '1', { proposedQuestion: 'Which format?' });
  await add('spec_mismatch', 'AC-2', '1', { proposedEdit: 'Say PDF.' });
  await add('meeting_change', 'AC-1', '3');
  await add('spec_mismatch', 'AC-3', '2');
  await add('spec_mismatch', 'ACE-1', '1');
  await store.savePage({ pageId: '1', title: 'Page 1', url: 'https://x/1', spaceId: '7', kind: 'spec', state: 'done', at: '2026-12-12T00:00:00Z' });
  const call = { pageId: '3', title: 'Call', url: 'https://x/3', spaceId: '7', kind: 'meeting', at: '2026-12-12T00:00:00Z' };
  await store.savePage(read ? { ...call, state: 'done' } : { ...call, state: 'failed', error: 'It broke.' });
  if (read) await store.savePage({ pageId: '2', title: 'Page 2', url: 'https://x/2', spaceId: '7', kind: 'spec', state: 'done', at: '2026-12-12T00:00:00Z' });
  const jira = {
    issues: async wanted => wanted.filter(k => keys.includes(k)).map(key => ({ key, summary: `Ticket ${key}` })),
    canBrowse: async () => browse,
    issue: async key => (keys.includes(key) ? { key, summary: `Ticket ${key}` } : refuse(404)),
    unfinished: async (_, { inSprint } = {}) => {
      if (inSprint && noSprints) refuse(400);
      return (inSprint ? sprint : keys).map(key => ({ key, summary: `Ticket ${key}`, status: 'To Do' }));
    },
  };
  const confluence = { page: async id => (canOpen.includes(id) ? { id } : refuse(404)) };
  return { store, add, app: { store, jira, confluence } };
}

test('with a sprint running, only its tickets are covered', async () => {
  const { app } = await site({ sprint: ['AC-2'] });
  const r = await listGaps({ projectKey: 'AC', ...app });
  assert.match(r.covers, /active sprint$/);
  assert.deepEqual(r.tickets.map(t => t.key), ['AC-2']);
  assert.equal(r.tickets[0].gaps[0].suggestedEdit, 'Say PDF.');
});

test('without a sprint, or on a site that has none, every unfinished ticket is covered', async () => {
  for (const noSprints of [false, true]) {
    const { app } = await site({ noSprints });
    const r = await listGaps({ projectKey: 'AC', ...app });
    assert.match(r.covers, /none are in an active sprint/);
    assert.equal(r.unfinishedTickets, 4);
    assert.deepEqual(r.counts, { 'changed in a meeting': 1, 'differs from spec': 2, 'open question': 1 });
    assert.deepEqual(r.noSpecLinked, { total: 1, tickets: [{ key: 'AC-4', summary: 'Ticket AC-4' }] });
    assert.equal(r.note, undefined);
  }
});

test('a failed check is passed on, so no gaps is never mistaken for all clear', async () => {
  const { app } = await site({ read: false });
  const { pageChecks } = await listGaps({ projectKey: 'AC', ...app });
  assert.equal(pageChecks.find(p => p.page === 'Call').problem, 'It broke.');
  assert.equal(pageChecks.find(p => p.page === 'Page 1').problem, undefined);
  assert.match(pageChecks.find(p => p.page === 'Page 2').problem, /Not checked yet/);
});

test('until every page has been read, the gaps found so far come without totals, hours or cost', async () => {
  const { app } = await site({ read: false });
  const answers = [await listGaps({ projectKey: 'AC', ...app }), await recentGaps({ projectKey: 'AC', ...app }), await explainTicket({ issueKey: 'AC-1', ...app })];
  for (const r of answers) {
    assert.match(r.firstCheck, /hasn't read all/);
    assert.ok(JSON.stringify(r).includes('meeting_change on AC-1'), 'a gap already found is still told');
    assert.ok(!/totalGaps|counts|newGaps|notListed|reworkAvoided|hoursSaved|dollars/.test(JSON.stringify(r)));
  }
  const { app: done } = await site();
  assert.equal((await listGaps({ projectKey: 'AC', ...done })).firstCheck, undefined);
});

test('nothing from a page the person cannot open is passed on', async () => {
  const { app } = await site({ canOpen: ['1'] });
  const all = await listGaps({ projectKey: 'AC', ...app });
  assert.equal(all.totalGaps, 2);
  assert.ok(!/Quote [23]|Page 2|Call|It broke/.test(JSON.stringify(all)));
  assert.match(all.note, /can't open/);
  const one = await explainTicket({ issueKey: 'AC-3', ...app });
  assert.deepEqual([one.linkedSpecs, one.gaps], [[], []]);
  assert.equal(one.warning, undefined); // it does have a spec
  assert.match(one.note, /can't open/);
});

test('nothing about a ticket the person cannot open is passed on, even when they can read its spec', async () => {
  const { app } = await site({ keys: ['AC-2'] });
  const fresh = await recentGaps({ projectKey: 'AC', hours: 24, ...app });
  assert.deepEqual(fresh.tickets, ['AC-2']);
  assert.ok(!/AC-1|AC-3|Which format/.test(JSON.stringify(fresh)));
  assert.match(fresh.note ?? '', /can't open/);
});

test('a project the person cannot open answers like one that does not exist', async () => {
  const { app } = await site({ browse: false });
  await assert.rejects(recentGaps({ projectKey: 'AC', ...app }), e => e.status === 404);
});

test('an outage is an error, not an empty answer', async () => {
  const { app } = await site();
  await assert.rejects(listGaps({ projectKey: 'AC', ...app, confluence: { page: async () => refuse(503) } }));
  await assert.rejects(listGaps({ projectKey: 'AC', ...app, jira: { unfinished: async () => refuse(503) } }));
});

test('dismissed findings are left out', async () => {
  const { app, store, add } = await site();
  const f = await add('spec_mismatch', 'AC-2', '1');
  await store.decideFinding('AC-2', f.id, 'dismissed');
  assert.deepEqual((await explainTicket({ issueKey: 'AC-2', ...app })).gaps, []);
});

test('one ticket comes with its quotes, its spec and its questions', async () => {
  const { app } = await site();
  const r = await explainTicket({ issueKey: 'AC-1', ...app });
  assert.deepEqual(r.linkedSpecs, [{ page: 'Page 1', section: 'Export', link: 'https://x/1' }]);
  assert.equal(r.gaps.length, 2);
  assert.equal(r.gaps.find(g => g.kind === 'open question').questionToAsk, 'Which format?');
  assert.match((await explainTicket({ issueKey: 'AC-4', ...app })).warning, /No spec is linked/);
  await assert.rejects(explainTicket({ issueKey: 'AC-99', ...app }), { status: 404 });
});

test('a long list keeps the most urgent gaps and says how many are missing', async () => {
  const { app, add } = await site();
  for (let i = 0; i < 45; i++) await add('unknown', 'AC-2', '1', { subject: `q${i}` });
  const r = await listGaps({ projectKey: 'AC', ...app });
  assert.equal(r.totalGaps, 49);
  assert.equal(r.notListed, 9);
  assert.ok(r.tickets.find(t => t.key === 'AC-1').gaps.some(g => g.kind === 'changed in a meeting'));
});

test('what is new lists only recent gaps, meeting changes first, with their ids and client questions', async () => {
  const { app } = await site();
  const later = new Date(Date.now() + 30 * 864e5); // a month on, the gaps above are old
  const fresh = (type, over) => makeFinding({ type, issueKey: 'AC-4', subject: type, summary: `${type} today`, scope: `meeting:3`, confidence: 'high', evidence: [{ quote: 'We agreed CSV.', sourceUrl: 'https://x/1', from: 'meeting' }], ...over }, later).finding;
  await app.store.upsertFinding(fresh('unknown', { proposedQuestion: 'CSV or Excel?' }));
  await app.store.upsertFinding(fresh('meeting_change', {}));
  const r = await recentGaps({ projectKey: 'AC', hours: 24, ...app, now: later.getTime() + 36e5 });
  assert.equal(r.newGaps, 2);
  assert.deepEqual(r.tickets, ['AC-4']);
  assert.equal(r.gaps[0].kind, 'changed in a meeting');
  assert.ok(r.gaps.every(g => g.gapId && g.ticket === 'AC-4'));
  assert.deepEqual(r.clientQuestions, ['CSV or Excel?']);
  assert.ok(r.reworkAvoided.hours > 0);
});

test('nothing new says how many older gaps are still open', async () => {
  const { app } = await site();
  const r = await recentGaps({ projectKey: 'AC', hours: 1, ...app, now: Date.now() + 48 * 36e5 });
  assert.equal(r.newGaps, 0);
  assert.match(r.note, /older gaps are still open/);
});
