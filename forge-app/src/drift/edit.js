// Works out how an approved finding changes a ticket's description: swap a line, or add one to the acceptance criteria.
// Everything else in the description stays exactly as it was.
import { blockText, bullets, heading, inline, isOneSentence } from './adf.js';
import { containsQuote, normalise } from './text.js';

const CRITERIA = /\b(acceptance criteria|criteria|requirements?|definition of done)\b/i;
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isPlain = block => (block.content ?? []).length > 0 && block.content.every(n => n.type === 'text' && (n.marks ?? []).every(m => m.type === 'code'));

function textBlocks(node, out = []) {
  if (node.type === 'paragraph' || node.type === 'taskItem') out.push(node);
  else for (const n of node.content ?? []) textBlocks(n, out);
  return out;
}

// "total" must not match inside "totalCents", nor "/customer" inside "/customer/{id}"
const exactly = find => new RegExp(`(?<![\\w$])${escape(find)}(?![\\w$]|/[\\w{:])`, 'g');

/**
 * @param {object | null} adf the description as it is now
 * @param {object} finding
 * @param {string} [text] what the PM wants it to say, if they changed the suggestion. Backticks make inline code.
 * @returns {{ how: 'replace' | 'add', before: string | null, after: string, adf: object }}
 */
export function planEdit(adf, finding, text) {
  const next = adf ? structuredClone(adf) : { type: 'doc', version: 1, content: [] };
  const blocks = textBlocks(next);
  const wanted = text?.trim();
  const quote = finding.evidence.find(e => e.from === 'ticket')?.quote;

  if (finding.fix) {
    // the quoted line first, in case the same word is used elsewhere in the ticket
    const inOrder = [...blocks].sort((a, b) => containsQuote(blockText(b), quote) - containsQuote(blockText(a), quote));
    const block = inOrder.find(b => b.content?.some(n => n.type === 'text' && n.text.search(exactly(finding.fix.find)) >= 0));
    if (block) {
      const before = blockText(block, { code: true });
      const kept = structuredClone(block.content);
      for (const n of block.content) if (n.type === 'text') n.text = n.text.replace(exactly(finding.fix.find), () => finding.fix.replace);
      const after = blockText(block, { code: true });
      if (!wanted || wanted === after) return { how: 'replace', before, after, adf: next };
      if (isPlain(block)) { block.content = inline(wanted); return { how: 'replace', before, after: wanted, adf: next }; }
      block.content = kept; // rewriting this line would lose a link or a mention, so add a line instead
    }
  } else if (quote && ['spec_mismatch', 'meeting_change'].includes(finding.type)) {
    const block = blocks.find(b => containsQuote(blockText(b), quote) && isPlain(b) && isOneSentence(blockText(b)));
    if (block) {
      const before = blockText(block, { code: true });
      const after = wanted || finding.proposedEdit;
      block.content = inline(after);
      return { how: 'replace', before, after, adf: next };
    }
  }

  const after = wanted || finding.proposedEdit;
  if (!blocks.some(b => normalise(blockText(b, { code: true })) === normalise(after))) addCriterion(next, after);
  return { how: 'add', before: null, after, adf: next };
}

function addCriterion(doc, text) {
  const at = doc.content.findIndex(n => ['heading', 'paragraph'].includes(n.type) && CRITERIA.test(blockText(n)) && blockText(n).length < 60);
  const list = at >= 0 ? doc.content[at + 1] : null;
  if (list?.type === 'bulletList' || list?.type === 'orderedList') { list.content.push(bullets([text]).content[0]); return; }
  if (at >= 0) { doc.content.splice(at + 1, 0, bullets([text])); return; }
  doc.content.push(heading('Acceptance criteria'), bullets([text]));
}
