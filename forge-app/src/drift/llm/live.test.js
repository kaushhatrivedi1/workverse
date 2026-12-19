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
  await assert.rejects(daily(ask), e => e.dayUsedUp && /used up/.test(e.message));
  assert.equal(n, 1);
  const inDetails = geminiModel({ apiKey: 'k', retryMs: 0, fetch: async () => { n++; return reply(429, { error: { message: 'You exceeded your current quota', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }); } });
  await assert.rejects(inDetails(ask), e => e.dayUsedUp);
  assert.equal(n, 2);
  const { groqModel } = await import('./groq.js');
  const groq = groqModel({ apiKey: 'k', model: 'm', retryMs: 0, fetch: async () => { n++; return reply(429, { error: { message: 'Rate limit reached on tokens per day (TPD)' } }); } });
  await assert.rejects(groq(ask), e => e.dayUsedUp);
  assert.equal(n, 3);
});

test('saved answers win; the live model gets only what was never saved', async () => {
  const live = async () => 'live';
  const model = firstAnswer(recordedModel({ [requestKey(ask)]: 'saved' }), live);
  assert.equal(await model(ask), 'saved');
  assert.equal(await model({ ...ask, user: 'Ticket: edited' }), 'live');
  await assert.rejects(firstAnswer(recordedModel({}), null)(ask), NoRecording);
});

test('Groq gets a bearer key and a schema, and falls back to JSON mode when schemas are refused', async () => {
  const { groqModel } = await import('./groq.js');
  const bodies = [];
  const model = groqModel({ apiKey: 'g', model: 'm', fetch: async (url, init) => {
    bodies.push({ url, init, body: JSON.parse(init.body) });
    return bodies.length === 1 ? reply(400, { error: { message: 'response_format json_schema is not supported' } }) : reply(200, { choices: [{ message: { content: '{"a":1}' } }] });
  } });
  assert.equal(await model(ask), '{"a":1}');
  assert.match(bodies[0].url, /api\.groq\.com\/openai\/v1\/chat\/completions$/);
  assert.equal(bodies[0].init.headers.authorization, 'Bearer g');
  assert.equal(bodies[0].body.response_format.type, 'json_schema');
  assert.equal(bodies[1].body.response_format.type, 'json_object');
  assert.match(bodies[1].body.messages[0].content, /JSON Schema/);
});

test('Forge LLM: text parts are joined and a code fence is removed', async () => {
  const { forgeModel } = await import('./forge.js');
  const chat = async req => { assert.equal(req.model, 'claude-haiku-5-5'); return { choices: [{ message: { content: [{ type: 'text', text: '```json\n{"a":' }, { type: 'text', text: '1}\n```' }] } }] }; };
  assert.equal(await forgeModel({ chat, model: 'claude-haiku-5-5' })(ask), '{"a":1}');
});

test('the picker uses the configured provider, and says what is missing', async () => {
  const { pickModel } = await import('./pick.js');
  const { resolveConfig } = await import('../config.js');
  const saved = recordedModel({});
  assert.equal(pickModel({ config: resolveConfig(), env: { GROQ_API_KEY: 'k' }, saved }).live, true);
  assert.match(pickModel({ config: resolveConfig(), env: {}, saved }).problem, /GROQ_API_KEY/);
  assert.equal(pickModel({ config: resolveConfig({ saved: { ai: { provider: 'forge' } } }), env: {}, saved, chat: async () => ({}) }).live, true);
  assert.equal(pickModel({ config: resolveConfig({ saved: { ai: { provider: 'none' } } }), env: {}, saved }).live, false);
});

test('an admin can send every check to the model instead of reusing saved answers, once a model is connected', async () => {
  const { pickModel } = await import('./pick.js');
  const { resolveConfig } = await import('../config.js');
  const saved = recordedModel({ [requestKey(ask)]: 'saved' });
  const fetch = async () => reply(200, { choices: [{ message: { content: 'live' } }] });
  const answer = (savedAnswers, env) => pickModel({ config: resolveConfig({ env: { DRIFT_AI_PROVIDER: 'groq' }, saved: { demo: { savedAnswers } } }), env, saved, fetch }).model(ask);
  assert.equal(await answer(undefined, { GROQ_API_KEY: 'k' }), 'saved', 'on unless switched off');
  assert.equal(await answer(false, { GROQ_API_KEY: 'k' }), 'live');
  assert.equal(await answer(false, {}), 'saved', 'without a model, the demo still works');
});
