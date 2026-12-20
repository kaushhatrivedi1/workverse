// Answers questions about the saved findings, for the Rovo agent. Calls no AI model: Rovo does the talking.
// `jira` and `confluence` must be the person asking, because what they can open decides what they are told.
import { seenBy } from './access.js';
import { watchedPages } from './watch.js';
import { hoursSaved, savings } from './cost.js';
import { firstCheck } from './first-check.js';

// keep the answer small enough for a chat
const MAX_GAPS = 40;
const MAX_UNLINKED = 20;
const URGENT = ['meeting_change', 'spec_mismatch', 'contract_mismatch', 'demo_gap', 'unknown']; // listed first when there are too many
const KINDS = { unknown: 'open question', spec_mismatch: 'differs from spec', meeting_change: 'changed in a meeting', contract_mismatch: 'differs from API', demo_gap: 'not built' };

const projectOf = issueKey => issueKey.slice(0, issueKey.lastIndexOf('-'));

const gap = pending => f => ({
  gapId: f.id, ticket: f.issueKey,
  kind: KINDS[f.type], summary: f.summary, confidence: f.confidence,
  evidence: f.evidence.map(e => ({ from: { spec: 'spec', meeting: 'meeting notes', ticket: 'ticket', contract: 'API file' }[e.from] ?? 'source', quote: e.quote, link: e.sourceUrl })),
  ...(f.proposedQuestion ? { questionToAsk: f.proposedQuestion } : {}),
  ...(f.proposedEdit ? { suggestedEdit: f.proposedEdit } : {}),
  ...(pending ? {} : { hoursSavedIfSettledNow: hoursSaved(f) }),
});

const check = p => ({ page: p.title, link: p.url, lastChecked: p.state === 'done' ? p.at : null, ...(p.state === 'done' ? (p.warning ? { problem: p.warning } : {}) : { problem: p.error ?? 'Not checked yet, or a check is still running.' }) });

// Links, findings and page checks for one project, without anything from a ticket or page this person can't open
async function visible({ projectKey, jira, confluence, store }) {
  const [links, findings, pages] = await Promise.all([store.linksForProject(projectKey), store.findingsForProject(projectKey), watchedPages(store, projectKey)]);
  const open = findings.filter(f => f.status === 'open');
  const can = await seenBy({ jira, confluence }, open, { pageIds: [...links, ...pages].map(x => x.pageId) });
  return { pending: firstCheck(pages), links, open: can.shown, seesAll: can.shown.length === open.length && links.every(l => can.canOpen(l.pageId)), canOpen: l => can.canOpen(l.pageId), checks: pages.filter(p => can.canOpen(p.pageId)).map(check) };
}

const UNFINISHED = "Drift hasn't read all of this project's pages yet. These are only the gaps found so far, so give no totals, hours, costs or score, and don't call the rest fine.";
const PARTIAL = "Some results are left out because they come from tickets or Confluence pages you can't open.";

/** What a project's unfinished tickets leave open: those in the active sprint, or all of them when there is none. */
export async function listGaps({ projectKey, jira, confluence, store }) {
  // Jira answers 400 when the site has no sprints at all
  const inSprint = await jira.unfinished(projectKey, { inSprint: true }).catch(e => { if (e.status === 400) return []; throw e; });
  const tickets = inSprint.length ? inSprint : await jira.unfinished(projectKey);
  const { pending, links, open, seesAll, checks } = await visible({ projectKey, jira, confluence, store });

  const keys = new Set(tickets.map(t => t.key));
  const gaps = open.filter(f => keys.has(f.issueKey)).sort((a, b) => URGENT.indexOf(a.type) - URGENT.indexOf(b.type));
  const shown = new Set(gaps.slice(0, MAX_GAPS));
  const linked = new Set(links.map(l => l.issueKey));
  const unlinked = tickets.filter(t => !linked.has(t.key)).map(({ key, summary }) => ({ key, summary }));
  const counts = {};
  for (const f of gaps) counts[KINDS[f.type]] = (counts[KINDS[f.type]] ?? 0) + 1;
  return {
    project: projectKey,
    covers: inSprint.length ? 'unfinished tickets in the active sprint' : 'all unfinished tickets, because none are in an active sprint',
    unfinishedTickets: tickets.length,
    ...(pending ? { firstCheck: UNFINISHED } : { totalGaps: gaps.length, counts, reworkAvoided: { ...savings(gaps), how: 'Estimate: fixing a requirement at acceptance testing costs at least 8 times as much as before the sprint. Dollars at the hourly rate shown.' } }),
    tickets: tickets.filter(t => gaps.some(f => shown.has(f) && f.issueKey === t.key))
      .map(t => ({ ...t, gaps: gaps.filter(f => shown.has(f) && f.issueKey === t.key).map(gap(pending)) })),
    ...(gaps.length > shown.size && !pending ? { notListed: gaps.length - shown.size } : {}),
    noSpecLinked: { total: unlinked.length, tickets: unlinked.slice(0, MAX_UNLINKED) },
    pageChecks: checks,
    ...(seesAll ? {} : { note: PARTIAL }),
  };
}

/** Everything known about one ticket. */
export async function explainTicket({ issueKey, jira, confluence, store }) {
  const ticket = await jira.issue(issueKey); // also proves this person can see it
  const { pending, links, open, seesAll, canOpen, checks } = await visible({ projectKey: projectOf(issueKey), jira, confluence, store });
  const mine = links.filter(l => l.issueKey === issueKey);
  return {
    key: ticket.key, summary: ticket.summary,
    linkedSpecs: mine.filter(canOpen).map(l => ({ page: l.pageTitle, section: l.heading ?? 'whole page', link: l.pageUrl })),
    gaps: open.filter(f => f.issueKey === issueKey).map(gap(pending)),
    ...(pending ? { firstCheck: UNFINISHED } : {}),
    ...(mine.length ? {} : { warning: 'No spec is linked to this ticket, so it has not been compared with one.' }),
    pageChecks: checks,
    ...(seesAll ? {} : { note: PARTIAL }),
  };
}

const HOUR = 36e5;

/** Gaps found recently, newest first: what a meeting or a page edit just changed, and what to ask the client now. */
export async function recentGaps({ projectKey, hours = 24, jira, confluence, store, now = Date.now() }) {
  // the other questions ask Jira about the project first; this one only reads the app's storage
  if (!(await jira.canBrowse(projectKey))) throw Object.assign(new Error(`No access to ${projectKey}`), { status: 404 });
  const { pending, open, seesAll, checks } = await visible({ projectKey, jira, confluence, store });
  const since = now - hours * HOUR;
  const fresh = open.filter(f => Date.parse(f.createdAt) >= since)
    .sort((a, b) => URGENT.indexOf(a.type) - URGENT.indexOf(b.type) || b.createdAt.localeCompare(a.createdAt));
  const tickets = [...new Set(fresh.map(f => f.issueKey))];
  return {
    project: projectKey, sinceHours: hours, ...(pending ? { firstCheck: UNFINISHED } : { newGaps: fresh.length, reworkAvoided: savings(fresh) }), tickets,
    gaps: fresh.slice(0, MAX_GAPS).map(f => ({ ...gap(pending)(f), found: f.createdAt })),
    clientQuestions: fresh.filter(f => f.proposedQuestion).map(f => f.proposedQuestion),
    ...(fresh.length || pending ? {} : { note: `No new gaps in the last ${hours} hours. ${open.length} older gaps are still open in the Drift inbox.` }),
    pageChecks: checks,
    ...(seesAll ? {} : { note: PARTIAL }),
  };
}
