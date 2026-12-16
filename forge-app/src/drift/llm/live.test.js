import test from 'node:test';
import assert from 'node:assert/strict';
import { firstAnswer } from './chain.js';
import { geminiModel } from './gemini.js';
import { NoRecording, recordedModel, requestKey } from './recorded.js';

const ask = { system: 'You check tickets.', user: 'Ticket: export CSV', schema: { type: 'object' } };
const reply = (status, body) => ({ status, ok: status < 400, json: async () => body });

test('Gemini gets the prompt, the schema and the key in a header, and its text comes back', async () => {
  const calls = [];
  const model = geminiModel({ apiKey: 'k', fetch: async (url, init) => { calls.push({ url, init }); return reply(200, { candidates: [{ content: { parts: [{ text: '{"ok":' }, { text: 'true}' }] } }] }); } });
  assert.equal(await model(ask), '{"ok":true}');
  assert.match(calls[0].url, /generativelanguage\.googleapis\.com\/v1beta\/models\/.+:generateContent$/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'k');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.systemInstruction.parts[0].text, 'You check tickets.');
  assert.deepEqual(body.generationConfig.responseJsonSchema, { type: 'object' });
  assert.ok(!calls[0].url.includes('k='), 'the key is never in the URL');
});

test('busy is tried once more, then reported with its status so the queue retries; a used-up day is not retried', async () => {
  let n = 0;
  const busy = geminiModel({ apiKey: 'k', retryMs: 0, fetch: async () => { n++; return reply(503, { error: { message: 'overloaded' } }); } });
  await assert.rejects(busy(ask), e => e.status === 503);
  assert.equal(n, 2);
  n = 0;
  const daily = geminiModel({ apiKey: 'k', retryMs: 0, fetch: async () => { n++; return reply(429, { error: { message: 'Quota exceeded per day' } }); } });
  await assert.rejects(daily(ask), /used up/);
  assert.equal(n, 1);
});

test('saved answers win; the live model gets only what was never saved', async () => {
  const live = async () => 'live';
  const model = firstAnswer(recordedModel({ [requestKey(ask)]: 'saved' }), live);
  assert.equal(await model(ask), 'saved');
  assert.equal(await model({ ...ask, user: 'Ticket: edited' }), 'live');
  await assert.rejects(firstAnswer(recordedModel({}), null)(ask), NoRecording);
});
