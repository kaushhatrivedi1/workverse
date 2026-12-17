// M2: what would the team have to guess? The model points at a numbered ticket line, so the quote is always real.
import { plainWords } from './labels.js';
import { lineId } from './lines.js';
import { askForJson } from './llm/json.js';
import { makeFinding } from './model.js';
import { unknownsSystem, unknownsUser } from './prompts/unknowns.js';
import { unknownsSchema } from './schemas/unknowns.js';

const MAX_PER_TICKET = 2;
const MAX_SPEC_LINES = 400;

export const unknownsScope = (pageId, section) => `unknown:${pageId}:${section ?? ''}`;

/**
 * @param {{ page: { id: string }, section: { id: string }, spec: ({ heading: string } | { line: string })[], decisions?: string[],
 *   tickets: { key: string, summary: string, lines: string[], url: string }[], model: Function }} input spec is the whole page,
 *   because another section may hold the answer
 * @returns {Promise<{ findings: object[], dropped: string[] }>}
 */
export async function checkUnknowns({ page, section, spec, tickets, model, decisions = [] }) {
  if (!tickets.length) return { findings: [], dropped: [] };
  const linesOf = t => [t.summary, ...t.lines];
  const answer = await askForJson(model, {
    system: unknownsSystem, schema: unknownsSchema,
    user: unknownsUser({ spec: spec.slice(0, MAX_SPEC_LINES), decisions, tickets: tickets.map(t => ({ lines: linesOf(t) })) }),
  });

  const findings = [];
  const dropped = [];
  for (const q of answer.questions) {
    const [, t, l] = /^T(\d+)\.(\d+)$/.exec(q.line) ?? [];
    const ticket = tickets[t - 1];
    const line = ticket && linesOf(ticket)[l - 1];
    const drop = why => dropped.push(`${q.line} "${q.question}": ${why}`);
    if (!line) { drop('no such ticket line'); continue; }
    if (q.confidence === 'low') { drop('low confidence'); continue; }
    if (findings.filter(f => f.issueKey === ticket.key).length >= MAX_PER_TICKET) { drop('enough questions on this ticket'); continue; }
    const plain = text => plainWords(text, { own: ticket, tickets });
    const { finding, problems } = makeFinding({
      // not the question's wording, which differs a little every time
      type: 'unknown', issueKey: ticket.key, subject: `${lineId(line)}:${q.about}`, scope: unknownsScope(page.id, section.id),
      summary: plain(q.summary), proposedQuestion: plain(q.question), confidence: q.confidence,
      evidence: [{ quote: line, sourceUrl: ticket.url, from: 'ticket' }],
    });
    if (!finding) drop(problems.join(', '));
    else if (findings.some(f => f.issueKey === finding.issueKey && f.id === finding.id)) drop('same question twice');
    else findings.push(finding);
  }
  return { findings, dropped };
}
