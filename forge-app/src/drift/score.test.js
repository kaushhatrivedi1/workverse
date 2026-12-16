import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryBackend } from './memory-backend.js';
import { alignment, recordScore } from './score.js';
import { createStore } from './store.js';

const links = ['AC-1', 'AC-2', 'AC-3', 'AC-3', 'AC-10'].map(issueKey => ({ issueKey }));
const f = (issueKey, confidence = 'high', status = 'open') => ({ issueKey, confidence, status });

test('the score counts linked tickets with a confident open gap as drifting', () => {
  const r = alignment({ links, findings: [f('AC-10'), f('AC-2', 'low'), f('AC-3', 'high', 'dismissed'), f('AC-1', 'medium'), f('AC-1')] });
  assert.deepEqual(r, { score: 50, tickets: 4, aligned: 2, drifting: ['AC-1', 'AC-10'] });
  assert.equal(alignment({ links: [], findings: [] }).score, null);
});

test('one score is kept a day, and the trend comes back oldest first', async () => {
  const store = createStore(memoryBackend());
  await recordScore(store, 'AC', { score: 40, tickets: 5, aligned: 2 }, new Date('2026-12-14T09:00:00Z'));
  await recordScore(store, 'AC', { score: 60, tickets: 5, aligned: 3 }, new Date('2026-12-15T09:00:00Z'));
  const trend = await recordScore(store, 'AC', { score: 80, tickets: 5, aligned: 4 }, new Date('2026-12-15T17:00:00Z'));
  assert.deepEqual(trend.map(t => [t.day, t.score]), [['2026-12-14', 40], ['2026-12-15', 80]]);
  assert.deepEqual(await recordScore(store, 'ZZ', { score: null }), []);
});
