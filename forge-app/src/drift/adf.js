// Builds the Atlassian Document Format that Jira descriptions need. `code` in backticks becomes inline code.

export function inline(text) {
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

// `code` keeps inline code in backticks, the way paragraph() above takes it
const inlineText = (node, code) => {
  if (node.type === 'text') return code && node.marks?.some(m => m.type === 'code') ? `\`${node.text}\`` : node.text ?? '';
  if (node.type === 'hardBreak') return ' ';
  if (node.type === 'inlineCard') return node.attrs?.url ?? '';
  if (node.type === 'date') return new Date(Number(node.attrs?.timestamp)).toISOString().slice(0, 10);
  return node.attrs?.text ?? (node.content ?? []).map(n => inlineText(n, code)).join('');
};
const textOf = (nodes, code) => (nodes ?? []).map(n => inlineText(n, code)).join('').replace(/\s+/g, ' ').trim();

// a JSON code block is an API file, not something the page says
const rawText = node => (node.content ?? []).map(n => n.text ?? '').join('');
const isJson = node => { const t = rawText(node).trim(); if (!t.startsWith('{')) return false; try { JSON.parse(t); return true; } catch { return false; } };

const sentences = text => [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)].map(s => s.segment.trim()).filter(Boolean);

/** The text of one paragraph, heading or task. */
export const blockText = (node, { code = false } = {}) => textOf(node.content, code);
export const isOneSentence = text => sentences(text).length === 1;

// Calls back with each heading and each line that could state one requirement, in reading order.
function walk(node, onHeading, onLine, code = false) {
  const each = nodes => (nodes ?? []).forEach(n => walk(n, onHeading, onLine, code));
  const line = text => { if (text) onLine(text); };
  switch (node.type) {
    case 'heading': { const t = textOf(node.content, code); if (t) onHeading(t, node.attrs?.level ?? 1); break; }
    case 'paragraph': sentences(textOf(node.content, code)).forEach(line); break;
    case 'taskItem': case 'decisionItem': line(textOf(node.content, code)); break;
    case 'codeBlock': if (!isJson(node)) line(textOf(node.content)); break;
    case 'listItem': {
      // a bullet's own words stay together as one line; lists nested inside it become their own lines
      const own = (node.content ?? []).filter(n => n.type === 'paragraph');
      line(own.map(n => textOf(n.content, code)).join(' ').trim());
      each((node.content ?? []).filter(n => n.type !== 'paragraph'));
      break;
    }
    case 'tableRow': {
      const cells = node.content ?? [];
      if (cells.some(c => c.type !== 'tableHeader')) line(cells.map(c => (c.content ?? []).map(b => textOf(b.content, code)).join(' ')).filter(Boolean).join(' | '));
      break;
    }
    default: each(node.content);
  }
}

/** Every line of text in a document, headings included. With `code`, inline code keeps its backticks. */
export function adfLines(node, { code = false } = {}) {
  const out = [];
  if (node) walk(node, h => out.push(h), l => out.push(l), code);
  return out;
}

/** The JSON code blocks in a document. */
export function adfCodeBlocks(node) {
  if (!node) return [];
  if (node.type === 'codeBlock') return isJson(node) ? [rawText(node)] : [];
  return (node.content ?? []).flatMap(adfCodeBlocks);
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
