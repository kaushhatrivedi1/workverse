// Data model for the drift app (WORKPLAN.md section 5). Plain JS, so the types live in JSDoc.
import { createHash } from 'node:crypto';

/**
 * @typedef {{ issueKey: string, pageId: string, sectionId?: string, confirmedBy?: string, pageTitle: string, pageUrl: string,
 *   heading?: string, spaceId?: string }} Link
 * @typedef {{ id: string, text: string, in?: string[] }} Line one line of a page as last read; `in` lists the sections it is in
 * @typedef {{ id: string, pageId: string, text: string, kind: 'decision'|'question', findings: { issueKey: string, id: string }[] }} Decision
 *   a line of meeting notes that affects tickets; `id` is the line's id
 * @typedef {{ pageId: string, title: string, url: string, spaceId: string, kind: 'spec'|'meeting', state: 'checking'|'done'|'failed',
 *   at: string, error?: string, warning?: string }} WatchedPage
 *   a warning means the page was checked, but not against its API file or every ticket
 * @typedef {{ quote: string, sourceUrl: string, from?: 'spec'|'meeting'|'ticket'|'contract' }} Evidence
 * @typedef {{ id: string, type: string, issueKey: string, summary: string, evidence: Evidence[], proposedQuestion?: string,
 *   proposedEdit?: string, fix?: { find: string, replace: string }, scope?: string, confidence: 'high'|'medium'|'low', status: 'open'|'approved'|'dismissed', createdAt: string,
 *   decision?: { how?: 'edit'|'comment', text?: string, by: string, at: string, writing?: boolean } }} Finding
 */

export const FINDING_TYPES = ['unknown', 'spec_mismatch', 'meeting_change', 'contract_mismatch', 'demo_gap'];
export const CONFIDENCE = ['high', 'medium', 'low'];
export const STATUSES = ['open', 'approved', 'dismissed'];

const filled = s => typeof s === 'string' && s.trim().length > 0;

/**
 * The id depends only on what the finding is about, so analysing a ticket twice gives the same finding
 * and a dismissed one stays dismissed. `subject` names that thing: a requirement id, or "field:invoiceId".
 */
export function findingId({ type, issueKey, subject }) {
  return createHash('sha256').update([type, issueKey, subject].join('\n')).digest('hex').slice(0, 16);
}

/**
 * Builds a finding, or says why it can't be one. No evidence, no finding.
 * @returns {{ finding: Finding, problems: [] } | { finding: null, problems: string[] }}
 */
export function makeFinding(input, now = new Date()) {
  const problems = [];
  if (!FINDING_TYPES.includes(input.type)) problems.push(`unknown type "${input.type}"`);
  if (!CONFIDENCE.includes(input.confidence)) problems.push(`unknown confidence "${input.confidence}"`);
  for (const k of ['issueKey', 'subject', 'summary']) if (!filled(input[k])) problems.push(`missing ${k}`);
  const evidence = (input.evidence ?? []).filter(e => filled(e?.quote) && filled(e?.sourceUrl));
  if (!evidence.length) problems.push('no evidence');
  if (problems.length) return { finding: null, problems };

  const finding = {
    id: findingId(input), type: input.type, issueKey: input.issueKey, summary: input.summary.trim(),
    evidence: evidence.map(({ quote, sourceUrl, from }) => ({ quote, sourceUrl, ...(from ? { from } : {}) })),
    confidence: input.confidence, status: 'open', createdAt: now.toISOString(),
  };
  if (filled(input.proposedQuestion)) finding.proposedQuestion = input.proposedQuestion;
  if (filled(input.proposedEdit)) finding.proposedEdit = input.proposedEdit;
  if (input.fix) finding.fix = input.fix; // the exact words in the ticket to swap, when that is all it takes
  if (filled(input.scope)) finding.scope = input.scope; // which check made it, so that check can clear it later
  return { finding, problems: [] };
}
