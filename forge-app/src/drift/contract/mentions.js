// What a ticket says about an API: the endpoints it calls and the fields it names. Plain code, no model.

const ENDPOINT = /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(?:https?:\/\/[^\s/]+)?(\/[^\s,;"'()`]*)/g;
const FIELD = /^[A-Za-z_$][\w$]*(?:(?:\[\])?\.[A-Za-z_$][\w$]*)*(?:\[\])?$/;
const CAMEL = /\b[a-z]+[a-z0-9]*(?:[A-Z][a-z0-9]*)+\b/g;
const NOT_FIELDS = ['true', 'false', 'null', 'undefined', 'string', 'number', 'boolean', 'integer', 'object', 'array', 'json'];
const SENDS = /\b(sends?|sending|includes?|including|pass(?:es|ing)?|submits?|posts?|request|body|payload)\b/i;
const READS = /\b(reads?|reading|returns?|returned|receives?|response|shows?|displays?|uses?|gets?)\b/i;

const strip = line => line.replace(/`/g, '');

/**
 * @param {string[]} lines the ticket's lines, with inline code in backticks
 * @returns {{ endpoints: { method: string, path: string, line: string }[], fields: { name: string, marked: boolean,
 *   sends: boolean, reads: boolean, line: string, at: number }[], text: string }} at is how many endpoints came before the field
 */
export function mentions(lines) {
  const endpoints = [];
  const fields = [];
  for (const raw of lines) {
    const line = strip(raw);
    for (const [, method, path] of line.matchAll(ENDPOINT)) {
      const clean = path.split(/[?#]/)[0].replace(/[.:]+$/, '');
      if (!endpoints.some(e => e.method === method && e.path === clean)) endpoints.push({ method, path: clean, line });
    }
    const rest = raw.replace(ENDPOINT, ' ').replace(/`\s*`/g, ' ');
    const marked = [...rest.matchAll(/`([^`]+)`/g)].map(m => m[1].trim());
    const loose = rest.replace(/`[^`]+`/g, ' ').match(CAMEL) ?? [];
    const add = (text, isMarked) => {
      if (!FIELD.test(text) || NOT_FIELDS.includes(text.toLowerCase()) || /^[A-Z0-9_]+$/.test(text)) return; // CAPITALS are values
      const name = text.replace(/\[\]/g, '').split('.').pop();
      if (fields.some(f => f.name === name)) return;
      const sends = SENDS.test(line);
      fields.push({ name, marked: isMarked, sends, reads: READS.test(line) && !sends, line, at: endpoints.length });
    };
    marked.forEach(t => add(t, true));
    loose.forEach(t => add(t, false));
  }
  return { endpoints, fields, text: lines.map(strip).join('\n') };
}
