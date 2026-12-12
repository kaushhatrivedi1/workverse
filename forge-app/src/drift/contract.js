// M5: does the ticket agree with the API it calls? Plain code, no model: read the contract (OpenAPI or a Postman
// collection), find the endpoints a ticket names, and compare the fields and headers the ticket uses with the contract.
// Only the integration points a ticket names are checked, never the whole API.
import { makeFinding } from './model.js';

export const contractScope = issueKey => `contract:${issueKey}`;

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const lower = s => s.toLowerCase();

// "/customers/{id}/invoices", "/customers/:id/invoices" and "/customers/{customerId}/invoices/" are the same route
export const routeKey = path => path.split('?')[0].replace(/\/+$/, '').split('/').map(s => (/^(\{.*\}|:.+)$/.test(s) ? '{}' : s)).join('/');

// ---------- reading the contract ----------

// every property name in a JSON schema, nested ones included: arrays of objects contribute their items' fields
function schemaFields(schema, root, seen = new Set()) {
  if (!schema || typeof schema !== 'object' || seen.has(schema)) return [];
  seen.add(schema);
  if (schema.$ref) return schemaFields(resolveRef(root, schema.$ref), root, seen);
  const out = [];
  for (const key of ['allOf', 'oneOf', 'anyOf']) for (const s of schema[key] ?? []) out.push(...schemaFields(s, root, seen));
  if (schema.items) out.push(...schemaFields(schema.items, root, seen));
  for (const [name, sub] of Object.entries(schema.properties ?? {})) out.push(name, ...schemaFields(sub, root, seen));
  return out;
}

function resolveRef(root, ref) {
  if (!ref.startsWith('#/')) return null;
  return ref.slice(2).split('/').reduce((o, k) => o?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], root);
}

const jsonSchemas = content => Object.entries(content ?? {}).filter(([type]) => /json/.test(type)).map(([, c]) => c.schema);
const unique = list => [...new Set(list)];

function fromOpenApi(doc) {
  const endpoints = [];
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    for (const method of METHODS) {
      const op = item?.[method];
      if (!op) continue;
      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map(p => (p.$ref ? resolveRef(doc, p.$ref) : p)).filter(Boolean);
      const ok = Object.entries(op.responses ?? {}).filter(([code]) => /^2/.test(code)).map(([, r]) => (r.$ref ? resolveRef(doc, r.$ref) : r));
      const body = op.requestBody?.$ref ? resolveRef(doc, op.requestBody.$ref) : op.requestBody;
      endpoints.push({
        method: method.toUpperCase(), path,
        requestFields: unique([...jsonSchemas(body?.content).flatMap(s => schemaFields(s, doc)), ...params.filter(p => p.in === 'query').map(p => p.name)]),
        responseFields: unique(ok.flatMap(r => jsonSchemas(r?.content).flatMap(s => schemaFields(s, doc)))),
        requiredHeaders: params.filter(p => p.in === 'header' && p.required).map(p => p.name),
      });
    }
  }
  return endpoints;
}

// keys of a sample JSON body, nested ones included
function sampleFields(value) {
  if (Array.isArray(value)) return value.flatMap(sampleFields);
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => [k, ...sampleFields(v)]);
}
const parseSample = raw => { try { return sampleFields(JSON.parse(raw)); } catch { return []; } };

function fromPostman(doc) {
  const endpoints = [];
  const walk = items => {
    for (const item of items ?? []) {
      if (item.item) { walk(item.item); continue; }
      const r = item.request;
      if (!r) continue;
      const url = typeof r.url === 'string' ? r.url : r.url?.raw ?? `/${(r.url?.path ?? []).join('/')}`;
      const path = `/${url.replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/^\{\{[^}]+\}\}/, '').replace(/^\/+/, '')}`.split('?')[0];
      endpoints.push({
        method: (r.method ?? 'GET').toUpperCase(), path,
        requestFields: unique(parseSample(r.body?.raw ?? '')),
        responseFields: unique((item.response ?? []).filter(x => !x.code || x.code < 300).flatMap(x => parseSample(x.body ?? ''))),
        // Postman has no "required": a header every saved request sends is treated as required
        requiredHeaders: (r.header ?? []).filter(h => !h.disabled && !/^(content-type|accept|authorization)$/i.test(h.key)).map(h => h.key),
      });
    }
  };
  walk(doc.item);
  return endpoints;
}

/**
 * The endpoints in a contract file, or null when the file isn't a contract we can read.
 * @returns {{ title: string, endpoints: import('./model.js').ContractEndpoint[] } | null}
 */
export function parseContract(json) {
  if (!json || typeof json !== 'object') return null;
  if (json.openapi || json.swagger) return { title: json.info?.title ?? 'API contract', endpoints: fromOpenApi(json) };
  if (json.info?.schema?.includes('postman') || (Array.isArray(json.item) && json.info)) return { title: json.info?.name ?? 'Postman collection', endpoints: fromPostman(json) };
  return null;
}

// ---------- reading the ticket ----------

const CALL = /\b(GET|POST|PUT|PATCH|DELETE)\s+`?(\/[^\s`,;)]*)/g;
const METHOD_ONLY = /^(GET|POST|PUT|PATCH|DELETE)\b/;
const SENDS = /\b(send|sends|sent|sending|request|body|submit|submits|pass|passes|post|posts|include in the request)\b/i;
const READS = /\b(read|reads|show|shows|display|displays|return|returns|response|receive|receives|use the)\b/i;
const isHeader = s => /^[A-Za-z]+(-[A-Za-z0-9]+)+$/.test(s) && /^[A-Z]/.test(s);
const isField = s => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !/^(GET|POST|PUT|PATCH|DELETE|true|false|null)$/.test(s);

/** Text marked as code in an ADF document, in reading order. */
export function codeSpans(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'text' && node.marks?.some(m => m.type === 'code')) out.push(node.text.trim());
  for (const child of node.content ?? []) codeSpans(child, out);
  return out;
}

const wordIn = (line, word) => new RegExp(`(^|[^A-Za-z0-9_-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_-])`).test(line);

/**
 * What a ticket assumes about the API: each call it names, with the fields it sends or reads and the headers it sets.
 * A field is anything written as code on a line about that call.
 * @param {string[]} lines the ticket's summary and description lines
 * @param {string[]} code the ticket's code spans
 */
export function ticketCalls(lines, code) {
  const calls = [];
  let current = null;
  for (const line of lines) {
    const named = [...line.matchAll(CALL)].map(m => ({ method: m[1], path: m[2], line, sends: [], reads: [], headers: [] }));
    for (const c of named) if (!calls.some(x => x.method === c.method && routeKey(x.path) === routeKey(c.path))) calls.push(c);
    if (named.length) current = calls.find(x => x.method === named.at(-1).method && routeKey(x.path) === routeKey(named.at(-1).path));
    const target = current ?? null;
    if (!target) continue;
    const here = unique(code.filter(c => wordIn(line, c) && !c.startsWith('/') && !METHOD_ONLY.test(c)));
    for (const c of here) {
      if (isHeader(c)) { target.headers.push({ name: c, line }); continue; }
      if (!isField(c)) continue;
      // a GET only reads; a write sends, unless the line says the field is read from the answer
      const reading = target.method === 'GET' || (READS.test(line) && !SENDS.test(line));
      (reading ? target.reads : target.sends).push({ name: c, line });
    }
  }
  return calls;
}

// ---------- comparing ----------

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

/** The contract's name for a field the ticket got wrong, if one is close enough to be what it meant. */
export function closestField(name, fields) {
  const n = lower(name);
  const starts = fields.filter(f => lower(f).startsWith(n) && f.length > name.length); // total -> totalCents
  if (starts.length) return starts.sort((a, b) => a.length - b.length)[0];
  if (/[a-z]Id$/.test(name) && fields.includes('id')) return 'id'; // invoiceId -> id
  const near = fields.map(f => [f, distance(n, lower(f))]).filter(([f, d]) => d <= (f.length > 6 ? 2 : 1)).sort((a, b) => a[1] - b[1]);
  return near[0]?.[0] ?? null;
}

/**
 * Compares one ticket with the contract and returns findings. Every finding quotes the ticket line and the contract.
 * @param {{ ticket: { key: string, url: string, lines: string[], code: string[] },
 *   contract: { title: string, endpoints: object[], url: string, text: string } }} input text is the contract file as
 *   stored, so a quote taken from it is checked against the real thing
 */
export function checkContract({ ticket, contract }) {
  const findings = [];
  const dropped = [];
  const add = input => {
    const { finding, problems } = makeFinding({ type: 'contract_mismatch', issueKey: ticket.key, scope: contractScope(ticket.key), ...input });
    if (finding) findings.push(finding); else dropped.push(`${input.subject}: ${problems.join(', ')}`);
  };
  // a quote from the contract must really be in the file
  const fromContract = word => (contract.text.includes(`"${word}"`) ? [{ quote: word, sourceUrl: contract.url, from: 'contract' }] : []);
  const fromTicket = line => ({ quote: line, sourceUrl: ticket.url, from: 'ticket' });
  const api = contract.title;

  for (const call of ticketCalls(ticket.lines, ticket.code)) {
    const name = `${call.method} ${call.path}`;
    const same = contract.endpoints.filter(e => routeKey(e.path) === routeKey(call.path));
    const ep = same.find(e => e.method === call.method);
    if (!ep) {
      if (same.length) {
        add({
          subject: `method:${call.method}:${routeKey(call.path)}`, confidence: 'high',
          summary: `${api} has no ${call.method} on ${call.path}; it takes ${same.map(e => e.method).join(' or ')}`,
          proposedEdit: `Call ${same[0].method} ${same[0].path} instead of ${call.method}.`,
          evidence: [fromTicket(call.line), ...fromContract(same[0].path)],
        });
      } else {
        add({
          subject: `endpoint:${call.method}:${routeKey(call.path)}`, confidence: 'medium',
          summary: `${name} is not in ${api}`,
          proposedQuestion: `Which ${api} endpoint should "${ticket.key}" call instead of ${name}?`,
          evidence: [fromTicket(call.line)],
        });
      }
      continue;
    }

    const sentHeaders = new Set(call.headers.map(h => lower(h.name)));
    const missing = ep.requiredHeaders.filter(h => !sentHeaders.has(lower(h)));
    if (missing.length) {
      add({
        subject: `headers:${ep.method}:${routeKey(ep.path)}`, confidence: 'high',
        summary: `${name} needs the ${missing.join(' and ')} header${missing.length > 1 ? 's' : ''}, which the ticket doesn't mention`,
        proposedEdit: `Send ${missing.map(h => `\`${h}\``).join(' and ')} with every call to ${name}.`,
        evidence: [fromTicket(call.line), ...missing.flatMap(fromContract)],
      });
    }

    for (const [used, have, verb, side] of [[call.reads, ep.responseFields, 'returns', 'response'], [call.sends, ep.requestFields, 'expects', 'request']]) {
      const known = new Set(have.map(lower));
      for (const f of used) {
        if (known.has(lower(f.name))) continue;
        const near = closestField(f.name, have);
        add({
          subject: `${side}:${ep.method}:${routeKey(ep.path)}:${f.name}`, confidence: near ? 'high' : 'medium',
          summary: near ? `The ticket uses \`${f.name}\`; ${name} ${verb} \`${near}\`` : `\`${f.name}\` is not in the ${side} of ${name}`,
          ...(near ? { proposedEdit: `Use \`${near}\` instead of \`${f.name}\`.` } : { proposedQuestion: `Where does \`${f.name}\` come from? ${name} doesn't ${side === 'request' ? 'take' : 'return'} it.` }),
          evidence: [fromTicket(f.line), ...(near ? fromContract(near) : [])],
        });
      }
    }
  }
  return { findings, dropped };
}
