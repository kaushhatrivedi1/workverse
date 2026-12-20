import test from 'node:test';
import assert from 'node:assert/strict';
import { atLeast, resolveConfig, validate } from './config.js';
import { savings } from './cost.js';

test('defaults: Groq with its default model', () => {
  const c = resolveConfig();
  assert.equal(c.ai.provider, 'groq');
  assert.equal(c.ai.model, 'openai/gpt-oss-120b');
  assert.equal(c.cost.lateFactor, 8);
});

test('environment beats defaults, saved settings beat both', () => {
  const c = resolveConfig({ env: { DRIFT_AI_PROVIDER: 'gemini', DRIFT_HOURLY_RATE: '150' }, saved: { ai: { provider: 'forge' }, cost: { lateFactor: 12 } } });
  assert.equal(c.ai.provider, 'forge');
  assert.equal(c.ai.model, 'claude-haiku-5-5');
  assert.equal(c.cost.hourlyRate, 150);
  assert.equal(c.cost.lateFactor, 12);
  assert.equal(c.cost.hoursNow.unknown, 0.5, 'unsaved parts keep their defaults');
});

test('bad saved values are dropped, not used', () => {
  assert.deepEqual(validate({ ai: { provider: 'openai', model: 'x y; drop' }, cost: { hourlyRate: -5, lateFactor: '9' }, findings: { minConfidence: 'sure' } }),
    { ai: {}, demo: {}, findings: {}, score: {}, city: {}, cost: { lateFactor: 9 } });
  assert.equal(resolveConfig({ env: { DRIFT_AI_PROVIDER: 'nope' } }).ai.provider, 'groq');
});

test('confidence floors and a different rate change the numbers', () => {
  assert.ok(atLeast('high', 'medium') && !atLeast('low', 'medium'));
  const cost = resolveConfig({ saved: { cost: { hourlyRate: 200 } } }).cost;
  assert.equal(savings([{ type: 'spec_mismatch', confidence: 'high' }], cost).dollars, 1400);
});

test('the Spec City look defaults to Tempe × Sydney and drops unknown values', () => {
  assert.deepEqual(resolveConfig().city, { theme: 'fusion', style: 'real' });
  assert.deepEqual(resolveConfig({ saved: { city: { theme: 'au', style: 'blocks' } } }).city, { theme: 'au', style: 'blocks' });
  assert.deepEqual(resolveConfig({ saved: { city: { theme: 'mars', style: 'lego' } } }).city, { theme: 'fusion', style: 'real' });
});
