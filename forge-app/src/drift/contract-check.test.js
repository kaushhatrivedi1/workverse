import test from 'node:test';
import assert from 'node:assert/strict';
import { contract as billing } from '../demo-data/contract.js';
import { ticketDescription } from '../demo-data/render.js';
import { bullets, doc, paragraph } from './adf.js';
import { checkContracts, checkTicketAgainstContract, contractScope, explainFile, nearest, pageContracts } from './contract-check.js';
import { mentions } from './contract/mentions.js';
import { readContract } from './contract/parse.js';
import { memoryBackend } from './memory-backend.js';
import { createStore } from './store.js';

const page = { id: '1', title: 'Spec', url: 'https://x.atlassian.net/wiki/spaces/A/pages/1', adf: doc() };
const check = (lines, api = billing) => {
  const ticket = { key: 'AC-1', summary: 'A ticket', url: 'https://x/browse/AC-1', adf: ticketDescription({ story: lines[0], ac: lines.slice(1) }) };
  const { title, endpoints } = readContract(api);
  return checkTicketAgainstContract({ page, ticket, files: [{ name: title, url: page.url, endpoints }] });
};
const said = fs => fs.map(f => `${f.type}: ${f.summary}`);
const openapi = (paths, components) => ({ openapi: '3.1.0', info: { title: 'T' }, paths, components });
const json = schema => ({ content: { 'application/json': { schema } } });

// ---- reading API files ----
test('references, nested lists and combined schemas are followed', () => {
  const api = openapi({
    '/orders/{id}': {
      parameters: [{ $ref: '#/components/parameters/Id' }],
      put: { requestBody: { $ref: '#/components/requestBodies/Order' }, responses: { 200: json({ type: 'array', items: { $ref: '#/components/schemas/Order' } }), 400: json({ type: 'object', properties: { problem: {} } }) } },
    },
  }, {
    parameters: { Id: { name: 'id', in: 'path' } },
    requestBodies: { Order: json({ allOf: [{ $ref: '#/components/schemas/Order' }, { type: 'object', required: ['note'], properties: { note: { type: 'string' } } }] }) },
    schemas: { Order: { type: 'object', required: ['sku'], properties: { sku: { type: 'string' }, lines: { type: 'array', items: { type: 'object', properties: { qty: { type: 'integer' } } } } } } },
  });
  const [e] = readContract(api).endpoints;
  assert.deepEqual([e.method, e.path, e.params], ['PUT', '/orders/{id}', ['id']]);
  assert.deepEqual(e.request, { names: ['sku', 'lines', 'qty', 'note'], required: ['sku', 'note'], open: false });
  assert.deepEqual(e.response.names, ['sku', 'lines', 'qty']); // errors are not what the call returns
});

test('a schema that contains itself, or sits in another file, does not hang or crash', () => {
  const tree = openapi({ '/t': { get: { responses: { 200: json({ $ref: '#/components/schemas/Node' }) } } } }, { schemas: { Node: { type: 'object', properties: { child: { $ref: '#/components/schemas/Node' }, name: {} } } } });
  assert.deepEqual(readContract(tree).endpoints[0].response.names, ['child', 'name']);
  const away = openapi({ '/t': { get: { responses: { 200: json({ $ref: 'other.json#/Thing' }) } } } });
  assert.equal(readContract(away).endpoints[0].response.open, true);
});

test('Swagger 2 and Postman files are read too, and other JSON is not', () => {
  const swagger = { swagger: '2.0', info: { title: 'S' }, paths: { '/pay': { post: { parameters: [{ in: 'body', name: 'b', schema: { properties: { cents: {} } } }, { in: 'header', name: 'X-Key', required: true }], responses: { 200: { schema: { properties: { ok: {} } } } } } } } };
  const [s] = readContract(swagger).endpoints;
  assert.deepEqual([s.request.names, s.headers, s.response.names], [['cents'], ['X-Key'], ['ok']]);
  const postman = { info: { name: 'P' }, item: [{ name: 'folder', item: [{ request: { method: 'POST', url: { raw: '{{base}}/pay?x=1', path: ['pay'], query: [{ key: 'x' }] }, body: { raw: '{"cents":1}' } }, response: [{ body: '{"ok":true}' }] }] }] };
  const [p] = readContract(postman).endpoints;
  assert.deepEqual([p.method, p.path, p.params, p.request.names, p.response.names], ['POST', '/pay', ['x'], ['cents'], ['ok']]);
  for (const other of [{ a: 1 }, [], null, 'x']) assert.equal(readContract(other), null);
});

// ---- what tickets say ----
test('endpoints and fields are picked out of a ticket', () => {
  const m = mentions(['Call `GET https://api.acme.com/v2/orders/{id}?full=1` and read `order.lines[].qty`, `CARD` and firstName.', 'Then POST /pay.']);
  assert.deepEqual(m.endpoints.map(e => `${e.method} ${e.path}`), ['GET /v2/orders/{id}', 'POST /pay']);
  assert.deepEqual(m.fields.map(f => [f.name, f.marked]), [['qty', true], ['firstName', false]]);
});

test('the closest name shares at least half its words', () => {
  assert.equal(nearest('invoiceId', ['number', 'id', 'issueDate']), 'id');
  assert.equal(nearest('amount', ['invoiceId', 'amountCents']), 'amountCents');
  assert.equal(nearest('customer_name', ['customerName']), 'customerName');
  assert.equal(nearest('colour', ['id', 'number']), null);
});

// ---- comparing ----
test('a wrong field says which one is right, with both quotes and the exact swap', () => {
  const [header, field] = check(['Call `GET /customers/{id}/invoices`.', 'Read `invoiceId` and `status`.']);
  assert.match(header.summary, /needs the header X-Tenant-Id/);
  assert.equal(field.summary, 'The API returns id, not invoiceId.');
  assert.deepEqual(field.fix, { find: 'invoiceId', replace: 'id' });
  assert.deepEqual(field.evidence.map(e => e.from), ['contract', 'ticket']);
  assert.match(field.evidence[0].quote, /^GET \/customers\/\{id\}\/invoices returns items, id, number/);
  assert.equal(field.evidence[1].quote, 'Read invoiceId and status.');
});

test('a ticket that matches the API stays quiet', () => {
  for (const lines of [
    ['Call `GET /customers/{id}/invoices` with `X-Tenant-Id`.', 'Read `id`, `totalCents` and `status`, 25 per `pageSize`.'],
    ['Call GET /v2/customers/:customerId/invoices with x-tenant-id', 'Show the totalCents.'],
    ['Call `POST /payments` with `X-Tenant-Id` and `Idempotency-Key`.', 'Send `invoiceId`, `amountCents` and `method`, which is `CARD`.'],
    ['Call `GET /invoices/{id}/document` with the X-Tenant-Id header.', 'Save `fileName` to the phone.'], // a PDF has no fields
    ['Pay an invoice.', 'Send `invoiceId` and `amount`.'], // no endpoint, so nothing to compare with
    ['Call `GET /customers/{id}/invoices` with `X-Tenant-Id`.', 'Hide the button unless `isAdmin`. Works on iPhone and macOS.'],
  ]) assert.deepEqual(said(check(lines)), [], lines.join(' '));
});

test('a wrong method or path is caught, and an unknown endpoint becomes a question', () => {
  const [method] = check(['Call `PUT /customers/{id}` to save.', 'Send `billingEmail`.']);
  assert.equal(method.summary, 'The API has no PUT for /customers/{id}. It has PATCH.');
  assert.deepEqual(method.fix, { find: 'PUT /customers/{id}', replace: 'PATCH /customers/{id}' });
  const [path, ...more] = check(['Call `GET /customer/{id}/invoices`.', 'Read `invoiceId`.']);
  assert.match(path.summary, /closest is GET \/customers\/\{id\}\/invoices/);
  assert.equal(more.length, 0); // one problem at a time: the fields can't be judged until the endpoint is right
  const [unknown] = check(['Call `GET /refunds`.']);
  assert.equal(unknown.type, 'unknown');
  assert.match(unknown.proposedQuestion, /Does GET \/refunds exist/);
  assert.match(unknown.evidence[0].quote, /POST \/payments/);
});

test('required fields are only asked for when the ticket lists what it sends', () => {
  const api = openapi({ '/pay': { post: { requestBody: json({ required: ['cents', 'currency'], properties: { cents: {}, currency: {} } }), responses: {} } } });
  assert.deepEqual(said(check(['Call `POST /pay`.'], api)), []);
  assert.deepEqual(said(check(['Call `POST /pay`.', 'Send `cents`.'], api)), ["contract_mismatch: POST /pay also requires currency, and this ticket doesn't send it."]);
});

test('the same gap keeps its id, so a dismissed one stays away', () => {
  const ids = lines => check(lines).map(f => f.id);
  assert.deepEqual(ids(['Call `GET /customers/{id}/invoices`.', 'Read `invoiceId`.']), ids(['Please call `GET /customers/{id}/invoices` soon.', 'Read `invoiceId` from each one.']));
});

// ---- files on a page ----
const codeBlock = text => ({ type: 'codeBlock', attrs: { language: 'json' }, content: [{ type: 'text', text }] });
test('API files come from attachments and from code blocks', async () => {
  const withBlock = { ...page, adf: doc(paragraph('Hi'), codeBlock(JSON.stringify(billing, null, 2)), codeBlock('{"not":"an api"}')) };
  const confluence = { jsonFiles: async () => [{ id: 'a', name: 'billing.json', url: 'https://x/a' }, { id: 'b', name: 'junk.json' }], fileText: async (_, id) => (id === 'a' ? JSON.stringify(billing) : 'not json') };
  const r = await pageContracts(withBlock, confluence);
  assert.deepEqual(r.files.map(f => f.name), ['Spec', 'billing.json']);
  assert.equal(r.errors.length, 0);
});

test('findings are saved per ticket, cleared once fixed, and kept when the file cannot be read', async () => {
  const store = createStore(memoryBackend());
  let text = 'Call `POST /payments` with `X-Tenant-Id` and `Idempotency-Key`, sending `amount`.';
  const jira = { issues: async keys => keys.map(key => ({ key, summary: 'S', adf: doc(bullets([text])) })) };
  const confluence = { jsonFiles: async () => [{ id: 'a', name: 'billing.json' }], fileText: async () => JSON.stringify(billing) };
  const run = over => checkContracts({ page, issueKeys: ['AC-1', 'AC-2'], jira, confluence, store, ...over });
  await run();
  assert.equal((await store.findingsForProject('AC')).length, 2);
  text = text.replace('`amount`', '`amountCents`');
  const blocked = { ...confluence, fileText: async () => { throw new Error('failed (403): BLOCKED_EGRESS'); } };
  const errors = await run({ confluence: blocked });
  assert.match(explainFile(errors[0]), /billing\.json: this app isn't allowed to download attachments yet/);
  assert.equal((await store.findingsForProject('AC')).length, 2);
  await run({ issueKeys: ['AC-1'] });
  assert.equal((await store.findingsForScope(contractScope('1', 'AC-1'))).length, 0);
  assert.equal((await store.findingsForScope(contractScope('1', 'AC-2'))).length, 1);
});
