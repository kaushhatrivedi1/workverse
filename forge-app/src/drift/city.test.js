import test from 'node:test';
import assert from 'node:assert/strict';
import { cityData } from './city.js';

const ev = [{ quote: 'Show 25 a page.', sourceUrl: 'https://x/1', from: 'spec' }];
const links = [{ issueKey: 'AC-2', heading: 'Invoice list' }, { issueKey: 'AC-10', heading: 'Invoice list' }, { issueKey: 'AC-3', heading: 'Export' }];
const findings = [
  { id: 'a', issueKey: 'AC-2', type: 'unknown', summary: 'Sort?', confidence: 'high', status: 'open', evidence: ev },
  { id: 'b', issueKey: 'AC-2', type: 'spec_mismatch', summary: '50 vs 25', confidence: 'high', status: 'open', evidence: ev },
  { id: 'c', issueKey: 'AC-3', type: 'unknown', summary: 'Format?', confidence: 'high', status: 'dismissed', evidence: ev },
  { id: 'd', issueKey: 'AC-9', type: 'unknown', summary: 'Who?', confidence: 'medium', status: 'open', evidence: ev },
];

test('sections become districts, tickets buildings, worst open gap first', () => {
  const c = cityData({ links, findings, tickets: new Map([['AC-2', { summary: 'Invoice list paging', done: true }]]) });
  assert.deepEqual(c.sections.map(s => [s.name, s.tickets.map(t => t.key)]), [['Invoice list', ['AC-2', 'AC-10']], ['Export', ['AC-3']], ['No spec linked', ['AC-9']]]);
  const ac2 = c.sections[0].tickets[0];
  assert.equal(ac2.state, 'contradicts');
  assert.equal(ac2.gaps[0].type, 'spec_mismatch');
  assert.equal(ac2.done, true);
  assert.equal(ac2.gaps[0].quote, 'Show 25 a page.');
  assert.equal(c.sections[1].tickets[0].state, 'aligned', 'a dismissed gap no longer counts');
  assert.equal(c.sections[2].tickets[0].state, 'question');
  assert.deepEqual(c.totals, { tickets: 4, aligned: 2, gaps: 3, hours: ac2.hours + c.sections[2].tickets[0].hours });
});
