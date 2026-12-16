import test from 'node:test';
import assert from 'node:assert/strict';
import { hoursSaved, hoursText, savings } from './cost.js';

test('a confident spec mismatch saves 7 hours, an unsure question much less', () => {
  assert.equal(hoursSaved({ type: 'spec_mismatch', confidence: 'high' }), 7);
  assert.equal(hoursSaved({ type: 'unknown', confidence: 'high' }), 3.5);
  assert.equal(hoursSaved({ type: 'unknown', confidence: 'low' }), 1);
});

test('totals carry the rate and factor they were worked out with', () => {
  const s = savings([{ type: 'spec_mismatch', confidence: 'high' }, { type: 'contract_mismatch', confidence: 'medium' }]);
  assert.deepEqual(s, { hours: 11, dollars: 1100, rate: 100, lateFactor: 8, findings: 2 });
  assert.equal(savings([]).hours, 0);
});

test('hours read naturally', () => {
  assert.equal(hoursText(1), 'about 1 hour');
  assert.equal(hoursText(3.5), 'about 3.5 hours');
  assert.equal(hoursText(7), 'about 7 hours');
});
