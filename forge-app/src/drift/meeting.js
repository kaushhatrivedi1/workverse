// M4: do these meeting notes change any ticket?
import { adfBlocks } from './adf.js';
import { plainWords, ticketAt } from './labels.js';
import { matchLines } from './lines.js';
import { askForJson } from './llm/json.js';
import { makeFinding } from './model.js';
import { meetingSystem, meetingUser } from './prompts/meeting.js';
import { meetingSchema } from './schemas/meeting.js';
import { containsQuote, normalise } from './text.js';

export const meetingScope = pageId => `meeting:${pageId}`;

const NOTES_TITLE = /\b(meeting|call|minutes|stand-?up|catch-?up|workshop|kick-?off)\b/i;
const NOTES_HEADING = /^(key )?(decisions?|action items?|attendees|participants)\b/i;

/** Does this page look like notes from a meeting? Going by its title, or the headings Loom and Confluence's own template use. */
export const isMeetingNotes = page => NOTES_TITLE.test(page.title) || adfBlocks(page.adf).some(b => 'heading' in b && NOTES_HEADING.test(b.heading));

/**
 * Checks the lines that are new since `before`, and carries over what was found on the lines that aren't.
 * @param {{ page: object, before: { lines: object[], decisions: object[] }, full?: boolean, loadTickets: () => Promise<object[]>,
 *   model: Function }} input full checks every line again
 * @returns {Promise<{ lines: object[], decisions: object[], findings: object[], touched: string[], dropped: string[] }>}
 *   findings are the new ones, and touched is every ticket whose decisions changed
 */
export async function checkMeeting({ page, before, full = false, loadTickets, model }) {
  const blocks = adfBlocks(page.adf);
  const { lines, idOf, fresh } = matchLines(before.lines, blocks.filter(b => 'line' in b).map(b => b.line));
  const here = new Set(lines.map(l => l.id));
  const kept = full ? [] : before.decisions.filter(d => here.has(d.id));
  const lost = before.decisions.filter(d => !kept.includes(d));
  const all = full || !before.lines.length;

  const findings = [];
  const dropped = [];
  const decisions = new Map(kept.map(d => [d.id, d]));
  if (all ? lines.length : fresh.size) {
    let n = 0;
    let heading = '';
    const numbered = blocks.map(b => { if ('heading' in b) { heading = b.heading; return b; } return { line: b.line, label: `N${++n}`, heading }; });
    const isNew = b => 'line' in b && fresh.has(idOf(b.line));
    const tickets = await loadTickets();
    const answer = tickets.length === 0 ? { changes: [] } : await askForJson(model, {
      system: meetingSystem, schema: meetingSchema,
      user: meetingUser({
        blocks: numbered.map(b => ('line' in b ? { line: b.line, label: b.label } : b)),
        only: all ? null : numbered.filter(isNew).map(b => b.label), tickets,
      }),
    });

    const at = new Map(numbered.filter(b => 'line' in b).map(b => [b.label, b]));
    // if a point is reported twice, keep the one written under "Decisions"
    const rank = c => (/^(key )?decision/i.test(at.get(c.line)?.heading ?? '') ? 0 : 1);
    const said = new Set();
    for (const c of [...answer.changes].sort((a, b) => rank(a) - rank(b))) {
      const block = at.get(c.line);
      const ticket = ticketAt(c.ticket, tickets);
      const drop = why => dropped.push(`${c.line} ${c.kind} on ${c.ticket}: ${why}`);
      if (!block) { drop('no such line'); continue; }
      if (!all && !isNew(block)) { drop('not a new line'); continue; }
      if (!ticket) { drop('no such ticket'); continue; }
      if (c.confidence === 'low') { drop('low confidence'); continue; }
      if (c.ticketQuote && !containsQuote([ticket.summary, ...ticket.lines].join('\n'), c.ticketQuote)) { drop(`"${c.ticketQuote}" is not in the ticket`); continue; }
      const id = idOf(block.line);
      const points = [`${id} ${ticket.key}`, ...(c.ticketQuote ? [`${ticket.key} ${normalise(c.ticketQuote)}`] : [])];
      if (points.some(p => said.has(p))) { drop('already reported'); continue; }
      points.forEach(p => said.add(p));

      const plain = text => plainWords(text, { own: ticket, tickets, letter: 'N', name: 'the meeting' });
      const { finding, problems } = makeFinding({
        type: c.kind === 'decision' ? 'meeting_change' : 'unknown', issueKey: ticket.key, subject: `${page.id}:${id}`, scope: meetingScope(page.id),
        summary: plain(c.summary), confidence: c.confidence,
        ...(c.kind === 'decision' ? { proposedEdit: plain(c.proposedEdit) } : { proposedQuestion: plain(c.question) }),
        evidence: [{ quote: block.line, sourceUrl: page.url, from: 'meeting' }, ...(c.ticketQuote ? [{ quote: c.ticketQuote, sourceUrl: ticket.url, from: 'ticket' }] : [])],
      });
      if (!finding) { drop(problems.join(', ')); continue; }
      findings.push(finding);
      const d = decisions.get(id) ?? { id, pageId: page.id, text: block.line, kind: c.kind, findings: [] };
      decisions.set(id, { ...d, findings: [...d.findings, { issueKey: finding.issueKey, id: finding.id }] });
    }
  }
  const touched = [...new Set([...lost.flatMap(d => d.findings.map(f => f.issueKey)), ...findings.map(f => f.issueKey)])];
  return { lines, decisions: [...decisions.values()], findings, touched, dropped };
}
