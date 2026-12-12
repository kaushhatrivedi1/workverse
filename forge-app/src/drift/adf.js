// Builds the Atlassian Document Format that Jira descriptions need. `code` in backticks becomes inline code.

function inline(text) {
  return text.split(/(`[^`]+`)/).filter(Boolean).map(part => (
    part.startsWith('`') && part.endsWith('`') && part.length > 2
      ? { type: 'text', text: part.slice(1, -1), marks: [{ type: 'code' }] }
      : { type: 'text', text: part }
  ));
}

export const paragraph = text => ({ type: 'paragraph', content: inline(text) });
export const heading = (text, level = 3) => ({ type: 'heading', attrs: { level }, content: inline(text) });
export const bullets = items => ({ type: 'bulletList', content: items.map(t => ({ type: 'listItem', content: [paragraph(t)] })) });
export const doc = (...content) => ({ type: 'doc', version: 1, content });

// ---- Reading it back ----

const inlineText = node => {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return ' ';
  if (node.type === 'inlineCard') return node.attrs?.url ?? '';
  if (node.type === 'date') return new Date(Number(node.attrs?.timestamp)).toISOString().slice(0, 10);
  return node.attrs?.text ?? (node.content ?? []).map(inlineText).join('');
};
const textOf = nodes => (nodes ?? []).map(inlineText).join('').replace(/\s+/g, ' ').trim();

const sentences = text => [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)].map(s => s.segment.trim()).filter(Boolean);

// Calls back with each heading and each line that could state one requirement, in reading order.
function walk(node, onHeading, onLine) {
  const each = nodes => (nodes ?? []).forEach(n => walk(n, onHeading, onLine));
  const line = text => { if (text) onLine(text); };
  switch (node.type) {
    case 'heading': { const t = textOf(node.content); if (t) onHeading(t, node.attrs?.level ?? 1); break; }
    case 'paragraph': sentences(textOf(node.content)).forEach(line); break;
    case 'taskItem': case 'decisionItem': line(textOf(node.content)); break;
    case 'codeBlock': line(textOf(node.content)); break;
    case 'listItem': {
      // a bullet's own words stay together as one line; lists nested inside it become their own lines
      const own = (node.content ?? []).filter(n => n.type === 'paragraph');
      line(own.map(n => textOf(n.content)).join(' ').trim());
      each((node.content ?? []).filter(n => n.type !== 'paragraph'));
      break;
    }
    case 'tableRow': {
      const cells = node.content ?? [];
      if (cells.some(c => c.type !== 'tableHeader')) line(cells.map(c => (c.content ?? []).map(b => textOf(b.content)).join(' ')).filter(Boolean).join(' | '));
      break;
    }
    default: each(node.content);
  }
}

/** Every line of text in a document, headings included. */
export function adfLines(node) {
  const out = [];
  if (node) walk(node, h => out.push(h), l => out.push(l));
  return out;
}

/** A document in reading order, as { heading } and { line } blocks. */
export function adfBlocks(node) {
  const out = [];
  if (node) walk(node, heading => out.push({ heading }), line => out.push({ line }));
  return out;
}

/**
 * A page split at its headings. A section also holds the lines of the smaller headings under it.
 * @returns {{ id: string, heading: string, level: number, lines: string[] }[]}
 */
export function adfSections(node, idOf) {
  const all = [];
  let open = [];
  const used = new Map();
  if (node) {
    walk(node, (text, level) => {
      const base = idOf(text) || 'section';
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      open = open.filter(s => s.level < level);
      const section = { id: n === 1 ? base : `${base}-${n}`, heading: text, level, lines: [] };
      all.push(section);
      open.push(section);
    }, line => open.forEach(s => s.lines.push(line)));
  }
  return all;
}
