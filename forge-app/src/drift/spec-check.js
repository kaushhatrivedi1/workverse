// M3: does what the tickets say match the spec section they are linked to?
// Plain code splits the section into lines, so every quote is real. The model only judges each line.
import { plainWords, ticketAt } from './labels.js';
import { lineId } from './lines.js';
import { askForJson } from './llm/json.js';
import { makeFinding } from './model.js';
import { specCheckSystem, specCheckUser } from './prompts/spec-check.js';
import { specCheckSchema } from './schemas/spec-check.js';
import { containsQuote } from './text.js';

export const specScope = (pageId, section) => `spec:${pageId}:${section ?? ''}`;

/**
 * @param {{ page: { id: string, url: string }, section: { id: string, heading: string, lines: string[] },
 *   tickets: { key: string, summary: string, lines: string[], url: string }[], model: Function,
 *   decisions?: string[], idOf?: (text: string) => string }} input decisions are newer than the spec and win over it
 * @returns {Promise<{ findings: object[], dropped: string[] }>} dropped says which answers were thrown away and why
 */
export async function checkSection({ page, section, tickets, model, decisions = [], idOf = lineId }) {
  if (!section.lines.length || !tickets.length) return { findings: [], dropped: [] };
  const answer = await askForJson(model, {
    system: specCheckSystem, schema: specCheckSchema,
    user: specCheckUser({ heading: section.heading, lines: section.lines, tickets, decisions }),
  });

  const findings = [];
  const dropped = [];
  const seen = new Set();
  // Confluence anchors are the heading with dashes for spaces
  const sourceUrl = section.id ? `${page.url}#${encodeURIComponent(section.heading.replace(/\s+/g, '-'))}` : page.url;

  for (const a of answer.lines) {
    if (a.verdict !== 'different' && a.verdict !== 'missing') continue;
    const line = section.lines[Number(/^R(\d+)$/.exec(a.line)?.[1]) - 1];
    const ticket = ticketAt(a.ticket, tickets);
    const drop = why => dropped.push(`${a.line} ${a.verdict}: ${why}`);
    if (!line) { drop('no such spec line'); continue; }
    if (!ticket) { drop(`no such ticket "${a.ticket}"`); continue; }
    if (seen.has(a.line)) { drop('second verdict for this line'); continue; }
    seen.add(a.line);
    if (a.confidence === 'low') { drop('low confidence'); continue; }
    const quoteIsReal = containsQuote([ticket.summary, ...ticket.lines].join('\n'), a.ticketQuote);
    if (a.verdict === 'different' && !quoteIsReal) { drop(`"${a.ticketQuote}" is not in the ticket`); continue; }

    const plain = text => plainWords(text, { own: ticket, tickets, letter: 'R', name: 'the spec' });
    const { finding, problems } = makeFinding({
      type: 'spec_mismatch', issueKey: ticket.key, subject: `${page.id}:${idOf(line)}`, scope: specScope(page.id, section.id),
      summary: plain(a.summary), confidence: a.confidence, proposedEdit: plain(a.proposedEdit),
      evidence: [{ quote: line, sourceUrl, from: 'spec' }, ...(a.verdict === 'different' ? [{ quote: a.ticketQuote, sourceUrl: ticket.url, from: 'ticket' }] : [])],
    });
    if (finding) findings.push(finding); else drop(problems.join(', '));
  }
  return { findings, dropped };
}
