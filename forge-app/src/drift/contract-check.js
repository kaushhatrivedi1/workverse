// M5: does a ticket call the API the way the API file says? Plain code only, so the same ticket always gets the same answer.
import { adfCodeBlocks, adfLines } from './adf.js';
import { mentions } from './contract/mentions.js';
import { readContract } from './contract/parse.js';
import { makeFinding } from './model.js';

const MAX_NAMES = 12; // of an endpoint's fields, when quoting the API file

// one scope per ticket, so checking one ticket never clears another's findings
export const contractScope = (pageId, issueKey) => `contract:${pageId}:${issueKey}`;

const segments = path => path.split('/').filter(Boolean);
const isParam = s => /^(\{.*\}|:.+|<.+>|\d+)$/.test(s);
const sameSegment = (a, b) => (isParam(a) && isParam(b)) || a.toLowerCase() === b.toLowerCase();
// tickets often write the base path too, such as /api/v2/payments
const withoutBase = path => { const s = segments(path); while (s.length > 1 && /^(api|rest|v\d+(\.\d+)?)$/i.test(s[0])) s.shift(); return s; };
const samePath = (a, b) => { const [x, y] = [withoutBase(a), withoutBase(b)]; return x.length === y.length && x.every((s, i) => sameSegment(s, y[i])); };
const nearPath = (a, b) => { const [x, y] = [withoutBase(a), withoutBase(b)]; return x.length === y.length && x.filter((s, i) => !sameSegment(s, y[i])).length === 1 && x.some((s, i) => !isParam(s) && sameSegment(s, y[i])); };

const words = name => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_-]+/).filter(Boolean);
/** The name in the list that shares the most words with this one, if they share at least half. */
export function nearest(name, list) {
  const mine = words(name);
  const rank = other => { const theirs = words(other); return mine.filter(w => theirs.includes(w)).length / Math.max(mine.length, theirs.length); };
  const best = list.map(n => [n, rank(n)]).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 0.5 ? best[0] : null;
}

const named = list => list.map(n => `\`${n}\``).join(list.length === 2 ? ' and ' : ', ');
const listed = (names, must) => {
  const shown = [...new Set([...(must ? [must] : []), ...names])].slice(0, MAX_NAMES);
  return `${names.filter(n => shown.includes(n)).join(', ')}${names.length > shown.length ? ` and ${names.length - shown.length} more` : ''}`;
};

/**
 * @param {{ page: { id: string }, ticket: { key: string, summary: string, url: string, adf: object },
 *   files: { name: string, url: string, endpoints: object[] }[] }} input files are the page's API files
 * @returns {object[]} findings
 */
export function checkTicketAgainstContract({ page, ticket, files }) {
  const said = mentions([ticket.summary, ...adfLines(ticket.adf, { code: true })]);
  if (!said.endpoints.length || !files.length) return [];
  const known = files.flatMap(f => f.endpoints.map(e => ({ ...e, file: f, name: `${e.method} ${e.path}` })));

  const findings = [];
  const report = ({ type = 'contract_mismatch', subject, summary, quote, file, says, confidence = 'high', ...rest }) => {
    const { finding } = makeFinding({
      type, issueKey: ticket.key, subject: `${page.id}:${subject}`, scope: contractScope(page.id, ticket.key), summary, confidence, ...rest,
      evidence: [{ quote: says, sourceUrl: file.url, from: 'contract' }, { quote, sourceUrl: ticket.url, from: 'ticket' }],
    });
    if (finding) findings.push(finding);
  };

  // which endpoint of the API each call in the ticket means; null when the file doesn't have it
  const calls = said.endpoints.map(e => {
    const found = known.find(k => k.method === e.method && samePath(k.path, e.path));
    if (found) return found;
    const ours = `${e.method} ${e.path}`;
    const sameWay = known.filter(k => samePath(k.path, e.path));
    if (sameWay.length) {
      const methods = sameWay.map(k => k.method);
      report({
        subject: `method ${ours}`, quote: e.line, file: sameWay[0].file, says: `${sameWay[0].path} accepts ${methods.join(', ')}`,
        summary: `The API has no ${e.method} for ${e.path}. It has ${methods.join(' and ')}.`,
        ...(methods.length === 1 ? { proposedEdit: `Call \`${sameWay[0].name}\`.`, fix: { find: ours, replace: sameWay[0].name } } : { proposedQuestion: `Should this ticket use ${methods.join(' or ')} for ${sameWay[0].path}?` }),
      });
      return null;
    }
    const near = known.find(k => k.method === e.method && nearPath(k.path, e.path));
    const file = near?.file ?? files[0];
    report(near
      ? { subject: `path ${ours}`, quote: e.line, file, says: near.name, summary: `The API file has no ${ours}. The closest is ${near.name}.`, proposedEdit: `Call \`${near.name}\`.`, fix: { find: ours, replace: near.name } }
      : { type: 'unknown', subject: `path ${ours}`, quote: e.line, file, confidence: 'medium', says: `${file.name} lists ${listed(file.endpoints.map(k => `${k.method} ${k.path}`))}`, summary: `${ours} is not in the API file ${file.name}.`, proposedQuestion: `Does ${ours} exist, and where is it documented? It is not in ${file.name}.` });
    return null;
  });
  const used = [...new Set(calls.filter(Boolean))];

  for (const call of used) {
    const e = said.endpoints[calls.indexOf(call)];
    const missing = call.headers.filter(h => !said.text.toLowerCase().includes(h.toLowerCase()));
    if (missing.length) {
      const many = missing.length > 1;
      report({
        subject: `headers ${call.name} ${missing.join(' ')}`, quote: e.line, file: call.file, says: `${call.name} requires the header${call.headers.length > 1 ? 's' : ''} ${call.headers.join(', ')}`,
        summary: `${call.name} needs the header${many ? 's' : ''} ${missing.join(' and ')}, and this ticket doesn't mention ${many ? 'them' : 'it'}.`,
        proposedEdit: `Send the ${named(missing)} header${many ? 's' : ''} with \`${call.name}\`.`,
      });
    }
    // only when the ticket lists what it sends: otherwise it may just leave the details to the developer
    const sent = said.fields.filter(f => call.request.names.includes(f.name));
    const left = call.request.required.filter(r => !said.fields.some(f => f.name === r));
    if (sent.length && left.length) {
      report({
        subject: `required ${call.name} ${left.join(' ')}`, quote: sent[0].line, file: call.file, confidence: 'medium', says: `${call.name} requires ${call.request.required.join(', ')}`,
        summary: `${call.name} also requires ${left.join(' and ')}, and this ticket doesn't send ${left.length > 1 ? 'them' : 'it'}.`,
        proposedEdit: `Send ${named(left)} in the request.`,
      });
    }
  }

  // a field counts as wrong only if none of the ticket's endpoints has it anywhere
  const all = new Set(used.flatMap(c => [...c.params, ...c.headers, ...c.request.names, ...c.response.names]));
  for (const f of said.fields) {
    if (all.has(f.name) || !used.length || calls.includes(null)) continue;
    const call = calls[Math.max(0, f.at - 1)];
    const side = f.sends ? call.request : call.response;
    if (side.open) continue; // the file doesn't say what the fields are
    const near = nearest(f.name, side.names);
    if (!near && !(f.marked && (f.sends || f.reads))) continue; // probably not an API field at all
    const verb = f.sends ? 'accepts' : 'returns';
    report({
      subject: `field ${call.name} ${f.name}`, quote: f.line, file: call.file, confidence: near ? 'high' : 'medium', says: `${call.name} ${verb} ${listed(side.names, near)}`,
      summary: near ? `The API ${verb} ${near}, not ${f.name}.` : `${call.name} has no field called ${f.name}.`,
      ...(near ? { proposedEdit: `Use \`${near}\` instead of \`${f.name}\`.`, fix: { find: f.name, replace: near } } : { proposedQuestion: `Where does ${f.name} come from? ${call.name} doesn't have it.` }),
    });
  }
  return findings;
}

/**
 * The API files on a page: JSON files attached to it, and JSON code blocks in its text.
 * @returns {Promise<{ files: object[], errors: Error[] }>} errors are files that could not be downloaded
 */
export async function pageContracts(page, confluence) {
  const files = [];
  const errors = [];
  const add = (name, url, text) => {
    let json;
    try { json = JSON.parse(text); } catch { return; }
    const contract = readContract(json);
    if (contract?.endpoints.length) files.push({ name, url, endpoints: contract.endpoints });
  };
  for (const text of adfCodeBlocks(page.adf)) add(page.title, page.url, text);
  for (const a of await confluence.jsonFiles(page.id)) {
    try { add(a.name, a.url ?? page.url, await confluence.fileText(page.id, a.id)); } catch (e) { errors.push(Object.assign(e, { file: a.name })); }
  }
  return { files, errors };
}

/**
 * Checks tickets linked to a page against the page's API files, and saves the result.
 * @returns {Promise<Error[]>} files that could not be read. Their tickets keep the findings they had.
 */
export async function checkContracts({ page, issueKeys, jira, confluence, store }) {
  if (!issueKeys.length) return [];
  const { files, errors } = await pageContracts(page, confluence);
  if (errors.length) return errors;
  const site = new URL(page.url).origin;
  const projects = [...new Set(issueKeys.map(k => k.slice(0, k.lastIndexOf('-'))))];
  const had = new Set((await Promise.all(projects.map(p => store.findingsForProject(p)))).flat().map(f => f.scope));
  for (const issue of await jira.issues(issueKeys)) {
    const ticket = { ...issue, url: `${site}/browse/${issue.key}` };
    const scope = contractScope(page.id, issue.key);
    const findings = checkTicketAgainstContract({ page, ticket, files });
    if (findings.length || had.has(scope)) await store.replaceFindings(scope, findings);
  }
  return [];
}

/** What to tell the reader when an API file can't be read. */
export const explainFile = e => (/BLOCKED_EGRESS/i.test(`${e.message} ${JSON.stringify(e.body ?? '')}`)
  ? `Couldn't check the API file ${e.file}: this app isn't allowed to download attachments yet. Paste the JSON into a code block on the page instead.`
  : `Couldn't read the API file ${e.file}. ${e.message}`);
