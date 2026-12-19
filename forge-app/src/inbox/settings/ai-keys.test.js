import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig } from '../../drift/config.js';
import { cleanKey, createKeyStore } from '../../drift/llm/keys.js';
import { pickModel } from '../../drift/llm/pick.js';
import { recordedModel } from '../../drift/llm/recorded.js';
import { aiKeyActions } from './ai-keys.js';

// Forge KVS stand-in: secrets live apart from normal values, like the real thing
function fakeKvs() {
  const plain = new Map(), secret = new Map();
  return {
    plain, secret,
    get: async k => plain.get(k), set: async (k, v) => { plain.set(k, v); }, delete: async k => { plain.delete(k); },
    getSecret: async k => secret.get(k), setSecret: async (k, v, o) => { secret.set(k, v); if (o) secret.set(`${k}#options`, o); }, deleteSecret: async k => { secret.delete(k); },
  };
}
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const KEY = 'sk-or-v1-0123456789abcdef';

// a fake OpenRouter: knows one key, answers the made-up question, trades one code
function fakeOpenRouter() {
  const seen = [];
  const fetch = async (url, init = {}) => {
    seen.push({ url, init });
    const auth = init.headers?.authorization;
    if (url.endsWith('/key')) return auth === `Bearer ${KEY}` || auth === 'Bearer sk-or-from-signin-1234' ? reply(200, { data: { free_model_daily_requests: { limit: 50, remaining: 49 } } }) : reply(401, { error: { message: 'User not found' } });
    if (url.endsWith('/chat/completions')) return reply(200, { choices: [{ message: { content: '{"covered":"yes","reason":"The button exports CSV."}' } }] });
    if (url.endsWith('/auth/keys')) return JSON.parse(init.body).code === 'good-code-123' ? reply(200, { key: 'sk-or-from-signin-1234' }) : reply(403, {});
    return reply(404, {});
  };
  return { fetch, seen };
}

test('a pasted key is cleaned, checked, stored as a secret, and only its last four characters are kept in the open', async () => {
  const kv = fakeKvs(), or = fakeOpenRouter();
  const actions = aiKeyActions({ keys: createKeyStore(kv), secrets: kv, env: {}, fetch: or.fetch });
  assert.match(await actions.saveKey({ provider: 'openrouter', key: `  ${KEY}\n` }), /Key saved\. OpenRouter accepted the key\. Free-model calls left today: 49 of 50/);
  assert.equal(kv.secret.get('drift:key:openrouter'), KEY);
  assert.equal(kv.plain.get('drift:keyinfo:openrouter').last4, 'cdef');
  assert.ok(!JSON.stringify([...kv.plain.values()]).includes(KEY), 'the key never lands in plain storage');
  const status = await actions.keyStatus();
  assert.equal(status.openrouter.source, 'linked');
  assert.ok(!JSON.stringify(status).includes(KEY), 'the page never gets the key back');
});

test('a key the provider refuses is not saved, and nonsense is turned away before any call', async () => {
  const kv = fakeKvs(), or = fakeOpenRouter();
  const actions = aiKeyActions({ keys: createKeyStore(kv), secrets: kv, env: {}, fetch: or.fetch });
  await assert.rejects(actions.saveKey({ provider: 'openrouter', key: 'sk-or-v1-wrongwrongwrong' }), /Not saved/);
  await assert.rejects(actions.saveKey({ provider: 'openrouter', key: 'two words here and more' }), /doesn't look like a key/);
  await assert.rejects(actions.saveKey({ provider: 'forge', key: KEY }), /doesn't use a key/);
  assert.equal(kv.secret.size, 0);
  assert.equal(or.seen.length, 1, 'only the refused key reached OpenRouter');
  assert.equal(cleanKey('short'), null);
});

test('removing a linked key falls back to the deployer\'s variable, and says so', async () => {
  const kv = fakeKvs(), or = fakeOpenRouter();
  const actions = aiKeyActions({ keys: createKeyStore(kv), secrets: kv, env: { OPENROUTER_API_KEY: 'from-env' }, fetch: or.fetch });
  assert.equal((await actions.keyStatus()).openrouter.source, 'variable');
  await actions.saveKey({ provider: 'openrouter', key: KEY });
  assert.match(await actions.removeKey({ provider: 'openrouter' }), /OPENROUTER_API_KEY/);
  assert.equal(kv.secret.size, 0);
  assert.equal((await actions.keyStatus()).openrouter.source, 'variable');
});

test('a linked key wins over the variable when checks pick their model', async () => {
  const config = resolveConfig({ saved: { ai: { provider: 'openrouter' } } });
  const saved = recordedModel({});
  assert.equal(pickModel({ config, env: {}, saved }).live, false);
  assert.match(pickModel({ config, env: {}, saved }).problem, /settings page.*OPENROUTER_API_KEY/);
  const or = fakeOpenRouter();
  const { model } = pickModel({ config, env: { OPENROUTER_API_KEY: 'from-env' }, keys: { openrouter: KEY }, saved, fetch: or.fetch });
  await model({ system: 's', user: 'u', schema: { type: 'object' } });
  assert.equal(or.seen[0].init.headers.authorization, `Bearer ${KEY}`);
});

test('trying a model sends the made-up question and reports the answer; no key or no model says what is missing', async () => {
  const kv = fakeKvs(), or = fakeOpenRouter();
  const actions = aiKeyActions({ keys: createKeyStore(kv), secrets: kv, env: {}, fetch: or.fetch });
  assert.match((await actions.tryModel({ provider: 'openrouter', model: '' })).text, /no key yet/);
  await actions.saveKey({ provider: 'openrouter', key: KEY });
  const tried = await actions.tryModel({ provider: 'openrouter', model: 'some/model:free' });
  assert.equal(tried.ok, true);
  assert.match(tried.text, /some\/model:free\) answered in [\d.]+ s.*"yes"/);
  const body = JSON.parse(or.seen.find(c => c.url.endsWith('/chat/completions')).init.body);
  assert.match(body.messages[1].content, /Download CSV/);
  assert.equal((await actions.tryModel({ provider: 'none' })).ok, false);
});

test('sign in with OpenRouter: the verifier waits as a short-lived secret per person, and the code becomes a linked key', async () => {
  const kv = fakeKvs(), or = fakeOpenRouter();
  const actions = aiKeyActions({ keys: createKeyStore(kv), secrets: kv, env: {}, fetch: or.fetch });
  await assert.rejects(actions.finishSignIn({ accountId: 'admin-1', code: 'good-code-123' }), /expired/);
  const { url } = await actions.startSignIn({ accountId: 'admin-1' });
  assert.match(url, /^https:\/\/openrouter\.ai\/auth\?code_challenge=/);
  assert.deepEqual(kv.secret.get('drift:signin:openrouter:admin-1#options'), { ttl: { value: 15, unit: 'MINUTES' } });
  await assert.rejects(actions.finishSignIn({ accountId: 'admin-1', code: 'used-code-999' }), /start the sign-in again/);
  assert.match(await actions.finishSignIn({ accountId: 'admin-1', code: ' good-code-123 ' }), /OpenRouter account linked/);
  assert.equal(kv.secret.get('drift:key:openrouter'), 'sk-or-from-signin-1234');
  assert.equal(kv.secret.get('drift:signin:openrouter:admin-1'), undefined, 'the verifier is used once');
  assert.equal((await actions.keyStatus()).openrouter.via, 'OpenRouter sign-in');
});

test('the rolling choice tries every linked provider and gives each its own line', async () => {
  const kv = fakeKvs(), or = fakeOpenRouter();
  const actions = aiKeyActions({ keys: createKeyStore(kv), secrets: kv, env: {}, fetch: or.fetch });
  assert.match((await actions.tryModel({ provider: 'rolling' })).text, /None of these has a key/);
  await actions.saveKey({ provider: 'openrouter', key: KEY });
  await createKeyStore(kv).save('groq', 'gsk-0123456789abcdef');
  const tried = await actions.tryModel({ provider: 'rolling' });
  assert.equal(tried.lines.length, 2);
  assert.match(tried.lines[0], /^OpenRouter.*answered in/);
  assert.match(tried.lines[1], /^Groq/);
  assert.equal(tried.ok, false, 'the fake Groq refuses its key');
});
