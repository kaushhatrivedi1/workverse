import test from 'node:test';
import assert from 'node:assert/strict';
import { contract } from '../demo-data/contract.js';
import { ticketDescription } from '../demo-data/render.js';
import { tickets } from '../demo-data/scenario.js';
import { adfLines } from './adf.js';
import { checkContract, closestField, codeSpans, parseContract, routeKey, ticketCalls } from './contract.js';

const demoContract = { ...parseContract(contract), url: 'https://x/wiki/att/1', text: JSON.stringify(contract, null, 2) };
const asTicket = t => { const adf = ticketDescription(t); return { key: t.ref, url: `https://x/browse/${t.ref}`, lines: [t.summary, ...adfLines(adf)], code: codeSpans(adf) }; };
const check = t => checkContract({ ticket: asTicket(t), contract: demoContract }).findings;

test('reads an OpenAPI file: fields, nested list items and required headers', () => {
  const invoices = demoContract.endpoints.find(e => e.method === 'GET' && e.path === '/customers/{id}/invoices');
  assert.ok(invoices.responseFields.includes('totalCents'), 'fields of array items count');
  assert.deepEqual(invoices.requiredHeaders, ['X-Tenant-Id']);
  assert.ok(invoices.requestFields.includes('pageSize'), 'query parameters count as request fields');
  const pay = demoContract.endpoints.find(e => e.method === 'POST' && e.path === '/payments');
  assert.deepEqual(pay.requestFields.sort(), ['amountCents', 'invoiceId', 'method']);
});

test('reads a Postman collection', () => {
  const c = parseContract({
    info: { name: 'Billing', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [{ name: 'Pay', request: { method: 'POST', url: { raw: '{{base}}/payments' }, header: [{ key: 'X-Tenant-Id', value: '1' }, { key: 'Content-Type', value: 'application/json' }],
      body: { raw: '{"invoiceId":"1","amountCents":100}' } }, response: [{ code: 201, body: '{"id":"p1","status":"OK"}' }] }],
  });
  assert.deepEqual(c.endpoints, [{ method: 'POST', path: '/payments', requestFields: ['invoiceId', 'amountCents'], responseFields: ['id', 'status'], requiredHeaders: ['X-Tenant-Id'] }]);
});

test('a file that is not a contract is ignored', () => {
  assert.equal(parseContract({ hello: 'world' }), null);
  assert.equal(parseContract(null), null);
});

test('routes match whatever the path parameters are called', () => {
  assert.equal(routeKey('/customers/{customerId}/invoices/'), routeKey('/customers/:id/invoices'));
});

test('suggests the contract name a ticket probably meant', () => {
  assert.equal(closestField('total', ['id', 'totalCents', 'gstCents']), 'totalCents');
  assert.equal(closestField('invoiceId', ['id', 'number']), 'id');
  assert.equal(closestField('staus', ['status']), 'status');
  assert.equal(closestField('colour', ['id', 'status']), null);
});

test('finds every planted contract gap in the demo, and nothing on the other tickets', () => {
  const byRef = Object.fromEntries(tickets.map(t => [t.ref, check(t)]));
  const quotes = ref => byRef[ref].flatMap(f => f.evidence.map(e => e.quote));
  assert.equal(byRef['invoice-api'].length, 3);
  for (const q of ['X-Tenant-Id', 'id', 'totalCents']) assert.ok(quotes('invoice-api').includes(q), q);
  assert.equal(byRef['card-payment'].length, 2);
  for (const q of ['amountCents', 'Idempotency-Key']) assert.ok(quotes('card-payment').includes(q), q);
  for (const [ref, found] of Object.entries(byRef)) if (!['invoice-api', 'card-payment'].includes(ref)) assert.deepEqual(found, [], ref);
});

test('every finding quotes the ticket, and contract quotes are really in the file', () => {
  for (const f of tickets.flatMap(check)) {
    assert.ok(f.evidence.some(e => e.from === 'ticket'));
    for (const e of f.evidence.filter(x => x.from === 'contract')) assert.ok(demoContract.text.includes(`"${e.quote}"`));
  }
});

test('a fixed ticket has no findings', () => {
  const ticket = {
    key: 'P-1', url: 'u', lines: ['Call GET /customers/{id}/invoices with X-Tenant-Id.', 'Read id and totalCents.'],
    code: ['X-Tenant-Id', 'id', 'totalCents'],
  };
  assert.deepEqual(checkContract({ ticket, contract: demoContract }).findings, []);
});

test('a wrong method and an unknown endpoint are both reported', () => {
  const ticket = { key: 'P-2', url: 'u', lines: ['Call PUT /customers/{id} to save the email.', 'Then call GET /refunds.'], code: [] };
  const found = checkContract({ ticket, contract: demoContract }).findings;
  assert.match(found[0].summary, /takes PATCH/);
  assert.match(found[1].summary, /not in Harbourline Billing API/);
});

test('fields on a write are sent unless the line reads them from the answer', () => {
  const [call] = ticketCalls(['Call POST /payments.', 'Send `invoiceId`.', 'Show the `status` it returns.'], ['invoiceId', 'status']);
  assert.deepEqual(call.sends.map(f => f.name), ['invoiceId']);
  assert.deepEqual(call.reads.map(f => f.name), ['status']);
});
