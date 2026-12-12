// Recognises a page's lines from one version to the next, so a fixed typo doesn't look like a new requirement
// and doesn't bring back a finding the PM dismissed.
import { createHash } from 'node:crypto';
import { normalise, sameButForTypos } from './text.js';

export const lineId = text => createHash('sha256').update(normalise(text)).digest('hex').slice(0, 10);

/**
 * @param {{ id: string, text: string }[]} before the lines saved when the page was last read
 * @param {string[]} texts the lines on the page now
 * @returns {{ lines: { id: string, text: string }[], idOf: (text: string) => string, fresh: Set<string> }} fresh holds
 *   the ids of lines that weren't there before
 */
export function matchLines(before, texts) {
  const now = new Map(texts.map(t => [normalise(t), t]));
  const ids = new Map();
  const unused = [];
  for (const l of before) { if (now.has(normalise(l.text))) ids.set(normalise(l.text), l.id); else unused.push(l); }
  const fresh = new Set();
  for (const [key, text] of now) {
    if (ids.has(key)) continue;
    const i = unused.findIndex(l => sameButForTypos(l.text, text));
    if (i >= 0) { ids.set(key, unused.splice(i, 1)[0].id); continue; }
    ids.set(key, lineId(text));
    fresh.add(lineId(text));
  }
  return { lines: [...now].map(([key, text]) => ({ id: ids.get(key), text })), idOf: text => ids.get(normalise(text)) ?? lineId(text), fresh };
}
