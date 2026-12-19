import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig } from '../config.js';
import { isBusy, rolling } from './chain.js';
import { createKeyStore, REST } from './keys.js';
import { pickModel } from './pick.js';
import { recordedModel, requestKey } from './recorded.js';

const ask = { system: 's', user: 'u', schema: { type: 'object' } };
const reply = (status, body, headers = {}) => ({ status, ok: status < 400, json: async () => body, headers: new Headers(headers) });
const chat = text => reply(200, { choices: [{ message: { content: text } }] });
const gemini = text => reply(200, { candidates: [{ content: { parts: [{ text }] } }] });
const dayOver = {
  openrouter: reply(429, { error: { message: 'Rate limit exceeded: free-models-per-day' } }),
  gemini: reply(429, { error: { message: 'You exceeded your current quota', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }),
  groq: reply(429, { error: { message: 'Rate limit reached on requests per day (RPD): Limit 100' } }),
};

function site(answers, linked = ['openrouter', 'gemini', 'groq']) {
  const kv = new Map();
  const s = { asked: [], answers, keys: createKeyStore({ get: async k => kv.get(k), set: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); }, getSecret: async k => kv.get(`s:${k}`), setSecret: async (k, v) => { kv.set(`s:${k}`, v); }, deleteSecret: async () => {} }), kv };
  const fetch = async url => {
    const who = /openrouter/.test(url) ? 'openrouter' : /groq/.test(url) ? 'groq' : 'gemini';
    s.asked.push(who);
    return s.answers[who];
  };
  s.pick = (saved = {}) => pickModel({ config: resolveConfig({ saved: { ai: { provider: 'rolling' } } }), env: {}, keys: Object.fromEntries(linked.map(id => [id, `key-${id}`])), rests: s.keys, saved: recordedModel(saved), fetch });
  return s;
}

test('OpenRouter answers first; when its day is used up Gemini takes over, then Groq', async () => {
  const s = site({ openrouter: chat('from openrouter'), gemini: gemini('from gemini'), groq: chat('from groq') });
  assert.equal(await s.pick().model(ask), 'from openrouter');
  s.answers.openrouter = dayOver.openrouter;
  assert.equal(await s.pick().model(ask), 'from gemini');
  s.answers.gemini = dayOver.gemini;
  assert.equal(await s.pick().model(ask), 'from groq');
  assert.deepEqual(s.asked, ['openrouter', 'openrouter', 'gemini', 'gemini', 'groq']);
});

test('a used-up provider is passed over for an hour, then asked again; a new key is asked at once', async () => {
  const s = site({ openrouter: dayOver.openrouter, gemini: gemini('from gemini'), groq: chat('from groq') });
  await s.pick().model(ask);
  s.asked.length = 0;
  await s.pick().model(ask);
  assert.deepEqual(s.asked, ['gemini'], 'OpenRouter is not asked for nothing');
  s.answers.openrouter = chat('from openrouter');
  s.kv.set('drift:airest:openrouter', s.kv.get('drift:airest:openrouter') - REST);
  assert.equal(await s.pick().model(ask), 'from openrouter');
  await s.keys.rest('openrouter');
  await s.keys.save('openrouter', 'another-key');
  assert.equal(await s.pick().model(ask), 'from openrouter');
});

test('any other trouble also moves on to the next one, but is not held against it', async () => {
  for (const trouble of [reply(504, { error: { message: 'timed out' } }), reply(401, { error: { message: 'bad key' } }), reply(402, {})]) {
    const s = site({ openrouter: trouble, gemini: gemini('from gemini') });
    assert.equal(await s.pick().model(ask), 'from gemini');
    assert.equal(await s.keys.isResting('openrouter'), false);
  }
  const slow = rolling({ eachMs: 5, providers: [{ id: 'a', name: 'A', ask: () => new Promise(() => {}) }, { id: 'b', name: 'B', ask: async () => 'from b' }] });
  assert.equal(await slow(ask), 'from b');
});

test('when nobody can answer it says why, and only tries again in a minute if that could help', async () => {
  const s = site({ ...dayOver });
  await assert.rejects(s.pick().model(ask), e => !isBusy(e) && e.dayUsedUp && /used up on every linked AI provider \(OpenRouter, Google Gemini, Groq\)/.test(e.message));
  s.answers.gemini = gemini('a new day');
  assert.equal(await s.pick().model(ask), 'a new day', 'all resting: they are asked anyway');
  s.answers.gemini = reply(500, { error: { message: 'down' } });
  await assert.rejects(s.pick().model(ask), e => isBusy(e) && !e.dayUsedUp && /None of the linked.*Used up for today: OpenRouter, Groq\. .*down/.test(e.message));
});

test('only linked providers are asked, saved demo answers still come first, and no key at all is said on the settings page', async () => {
  const s = site({ openrouter: chat('no'), gemini: gemini('no'), groq: chat('from groq') }, ['groq']);
  assert.equal(await s.pick().model(ask), 'from groq');
  assert.equal(await s.pick({ [requestKey(ask)]: 'saved' }).model(ask), 'saved');
  assert.deepEqual(s.asked, ['groq']);
  const none = site({}, []).pick();
  assert.equal(none.live, false);
  assert.match(none.problem, /none of its providers has a key/);
});

test('Groq waits as long as it is told to when its minute is full', async () => {
  const s = site({ groq: null }, ['groq']);
  const queue = [reply(429, { error: { message: 'Rate limit reached on tokens per minute (TPM)' } }, { 'retry-after': '0.01' }), reply(429, { error: { message: 'tokens per minute' } }, { 'retry-after': '0.01' }), chat('from groq')];
  Object.defineProperty(s.answers, 'groq', { get: () => queue.shift() });
  assert.equal(await s.pick().model(ask), 'from groq');
  assert.equal(s.asked.length, 3);
});
