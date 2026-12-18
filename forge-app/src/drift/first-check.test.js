import test from 'node:test';
import assert from 'node:assert/strict';
import { STUCK, firstCheck, readLinks } from './first-check.js';
import { memoryBackend } from './memory-backend.js';
import { recordScore } from './score.js';
import { createStore } from './store.js';

const now = Date.parse('2026-12-18T12:00:00Z');
const page = (pageId, state, over = {}) => ({ pageId, state, kind: 'spec', at: new Date(now - 60_000).toISOString(), ...over });

test('a project is finished only when every page has been read once', () => {
  assert.equal(firstCheck([], now), null);
  assert.equal(firstCheck([page('1', 'done'), page('2', 'done')], now), null);
  assert.deepEqual(firstCheck([page('1', 'done'), page('2', 'checking', { left: 3 }), page('3', 'checking', { left: 2 })], now), { state: 'running', left: 5 });
  assert.deepEqual(firstCheck([page('1', 'checking', { left: 3 }), page('2', 'checking')], now), { state: 'running' }, 'no number when one of the pages has not said');
  assert.deepEqual(firstCheck([page('1', 'done'), page('2', 'failed')], now), { state: 'stopped' });
  assert.deepEqual(firstCheck([page('1', 'checking', { at: new Date(now - STUCK).toISOString() })], now), { state: 'stopped' }, 'a check that went quiet is not running');
  assert.deepEqual(firstCheck([page('1', 'done'), page('2', 'new')], now), { state: 'new' });
});

test('a page read before stays read while it is checked again, even if that fails', () => {
  assert.equal(firstCheck([page('1', 'checking', { checked: true }), page('2', 'failed', { checked: true })], now), null);
});

test('a page nobody can read holds nothing up, and its tickets do not count as matching', () => {
  const pages = [page('1', 'done'), page('2', 'failed', { gone: true }), page('3', 'failed', { gone: true, checked: true })];
  assert.equal(firstCheck(pages, now), null);
  assert.deepEqual(readLinks([{ pageId: '1' }, { pageId: '2' }, { pageId: '3' }], pages).map(l => l.pageId), ['1', '3']);
});

test('a score saved by an earlier version, perhaps from an unfinished check, is not in the trend', async () => {
  const store = createStore(memoryBackend());
  await store.saveScore('AC', { day: '2026-12-17', score: 100, tickets: 7, aligned: 7 });
  assert.deepEqual((await recordScore(store, 'AC', { score: 57, tickets: 7, aligned: 4 }, new Date(now))).map(s => s.score), [57]);
});
