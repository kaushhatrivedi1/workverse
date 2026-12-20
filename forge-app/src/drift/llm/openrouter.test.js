import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { checkOpenRouterKey, exchangeCode, freeModels, openrouterModel, pkcePair, signInLink } from './openrouter.js';

const ask = { system: 'You check tickets.', user: 'Ticket: export CSV', schema: { type: 'object' } };
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const answer = text => reply(200, { choices: [{ message: { content: text } }] });

test('OpenRouter gets a bearer key, the model, a schema and Drift\'s name, and its text comes back', async () => {
  const calls = [];
  const model = openrouterModel({ apiKey: 'sk-or-test', model: 'some/model:free', fetch: async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return answer('{"ok":true}'); } });
  assert.equal(await model(ask), '{"ok":true}');
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(calls[0].init.headers.authorization, 'Bearer sk-or-test');
  assert.equal(calls[0].init.headers['X-OpenRouter-Title'], 'Drift for Jira');
  assert.equal(calls[0].body.model, 'some/model:free');
  assert.equal(calls[0].body.response_format.type, 'json_schema');
  assert.deepEqual(calls[0].body.response_format.json_schema.schema, { type: 'object' });
});

test('a model without schemas gets plain JSON mode with the schema in the prompt', async () => {
  const bodies = [];
  const model = openrouterModel({ apiKey: 'k', model: 'm', fetch: async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return bodies.length === 1 ? reply(400, { error: { code: 400, message: 'This model does not support structured outputs (json_schema)' } }) : answer('{"a":1}');
  } });
  assert.equal(await model(ask), '{"a":1}');
  assert.equal(bodies[1].response_format.type, 'json_object');
  assert.match(bodies[1].messages[0].content, /JSON Schema/);
});

test('a busy model is tried once more; a used-up free day, a bad key or no credits are not, and say what to do', async () => {
  let n = 0;
  const busy = openrouterModel({ apiKey: 'k', model: 'm', retryMs: 0, fetch: async () => { n++; return reply(429, { error: { code: 429, message: 'Rate limit exceeded: limit_rpm/some/model' } }); } });
  await assert.rejects(busy(ask), e => e.status === 429 && /tried again/.test(e.message));
  assert.equal(n, 2);

  n = 0;
  const day = openrouterModel({ apiKey: 'k', model: 'm', retryMs: 0, fetch: async () => { n++; return reply(429, { error: { code: 429, message: 'Rate limit exceeded: free-models-per-day' } }); } });
  await assert.rejects(day(ask), e => e.dayUsedUp && /used up/.test(e.message));
  assert.equal(n, 1);

  const bad = openrouterModel({ apiKey: 'k', model: 'm', fetch: async () => reply(401, { error: { code: 401, message: 'No auth credentials found' } }) });
  await assert.rejects(bad(ask), e => e.status === 401 && /settings page/.test(e.message));
  const broke = openrouterModel({ apiKey: 'k', model: 'm', fetch: async () => reply(402, { error: { code: 402, message: 'Insufficient credits' } }) });
  await assert.rejects(broke(ask), /free model/);
  const privacy = openrouterModel({ apiKey: 'k', model: 'm', fetch: async () => reply(404, { error: { code: 404, message: 'No endpoints found matching your data policy' } }) });
  await assert.rejects(privacy(ask), /privacy settings/);
});

test('an error inside a 200 answer is still an error, and an empty answer is too', async () => {
  const inside = openrouterModel({ apiKey: 'k', model: 'm', retryMs: 0, fetch: async () => reply(200, { choices: [{ error: { code: 502, message: 'upstream died' } }] }) });
  await assert.rejects(inside(ask), e => e.status === 502);
  const empty = openrouterModel({ apiKey: 'k', model: 'm', fetch: async () => reply(200, { choices: [{ message: { content: '' }, finish_reason: 'length' }] }) });
  await assert.rejects(empty(ask), /nothing back \(length\)/);
});

test('the key check reads free calls left today, and never needs a model', async () => {
  let url;
  const ok = await checkOpenRouterKey({ apiKey: 'k', fetch: async u => { url = u; return reply(200, { data: { free_model_daily_requests: { limit: 50, remaining: 38, used: 12 }, limit_remaining: null } }); } });
  assert.equal(url, 'https://openrouter.ai/api/v1/key');
  assert.deepEqual(ok, { ok: true, detail: 'OpenRouter accepted the key. Free-model calls left today: 38 of 50.' });
  const no = await checkOpenRouterKey({ apiKey: 'k', fetch: async () => reply(401, { error: { message: 'User not found' } }) });
  assert.equal(no.ok, false);
  assert.equal(no.status, 401);
});

test('free models: only text models that charge nothing and can answer in JSON, schema-following first', async () => {
  const data = [
    { id: 'b/json:free', name: 'B', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format'] },
    { id: 'a/schema:free', name: 'A', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format', 'structured_outputs'] },
    { id: 'c/paid', name: 'C', pricing: { prompt: '0.000001', completion: '0.000002' }, supported_parameters: ['response_format', 'structured_outputs'] },
    { id: 'd/tools:free', name: 'D', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools'] },
    { id: 'e/song', name: 'E', pricing: { prompt: '0', completion: '0', request: '0.1' }, supported_parameters: ['response_format'] },
    { id: 'f/voice:free', name: 'F', pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text', 'audio'] }, supported_parameters: ['response_format'] },
  ];
  const list = await freeModels({ fetch: async () => reply(200, { data }) });
  assert.deepEqual(list.map(m => m.id), ['a/schema:free', 'b/json:free']);
  assert.equal(list[0].schemas, true);
});

test('sign in: the link carries only the challenge, which is the verifier\'s SHA-256; the code is traded for a key', async () => {
  const { verifier, challenge } = pkcePair();
  assert.match(verifier, /^[\w-]{43}$/);
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'));
  const url = new URL(signInLink({ challenge }));
  assert.equal(url.origin + url.pathname, 'https://openrouter.ai/auth');
  assert.equal(url.searchParams.get('code_challenge'), challenge);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('callback_url'), null, 'no callback: OpenRouter shows the code to paste');
  assert.ok(!url.href.includes(verifier));

  let sent;
  const key = await exchangeCode({ code: 'abc', verifier, fetch: async (u, init) => { sent = { u, body: JSON.parse(init.body) }; return reply(200, { key: 'sk-or-new', user_id: 'u' }); } });
  assert.equal(key, 'sk-or-new');
  assert.equal(sent.u, 'https://openrouter.ai/api/v1/auth/keys');
  assert.deepEqual(sent.body, { code: 'abc', code_verifier: verifier, code_challenge_method: 'S256' });
  await assert.rejects(exchangeCode({ code: 'old', verifier, fetch: async () => reply(403, { error: { message: 'Authorization code expired' } }) }), /start the sign-in again/);
});
