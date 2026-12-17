// Answers questions about the saved findings, for the Rovo agent. Calls no AI model: Rovo does the talking.
// `jira` and `confluence` must be the person asking, because what they can open decides what they are told.
import { pageOf, readablePages } from './access.js';
import { watchedPages } from './watch.js';
import { hoursSaved, savings } from './cost.js';

// keep the answer small enough for a chat
const MAX_GAPS = 40;
const MAX_UNLINKED = 20;
const URGENT = ['meeting_change', 'spec_mismatch', 'contract_mismatch', 'demo_gap', 'unknown']; // listed first when there are too many
const KINDS = { unknown: 'open question', spec_mismatch: 'differs from spec', meeting_change: 'changed in a meeting', contract_mismatch: 'differs from API', demo_gap: 'not built' };

const projectOf = issueKey => issueKey.slice(0, issueKey.lastIndexOf('-'));

const gap = f => ({
  gapId: f.id, ticket: f.issueKey,
  kind: KINDS[f.type], summary: f.summary, confidence: f.confidence,
  evidence: f.evidence.map(e => ({ from: { spec: 'spec', meeting: 'meeting notes', ticket: 'ticket', contract: 'API file' }[e.from] ?? 'source', quote: e.quote, link: e.sourceUrl })),
  ...(f.proposedQuestion ? { questionToAsk: f.proposedQuestion } : {}),
  ...(f.proposedEdit ? { suggestedEdit: f.proposedEdit } : {}),
  hoursSavedIfSettledNow: hoursSaved(f),
});

const check = p => ({ page: p.title, link: p.url, lastChecked: p.state === 'done' ? p.at : null, ...(p.state === 'done' ? (p.warning ? { problem: p.warning } : {}) : { problem: p.error ?? 'Not checked yet, or a check is still running.' }) });

// Links, findings and page checks for one project, without anything from a page this person can't open
async function visible({ projectKey, confluence, store }) {
  const [links, findings, pages] = await Promise.all([store.linksForProject(projectKey), store.findingsForProject(projectKey), watchedPages(store, projectKey)]);
  const open = findings.filter(f => f.status === 'open');
  const can = await readablePages([...links.map(l => l.pageId), ...pages.map(p => p.pageId), ...open.map(pageOf)], confluence);
  const shown = f => !pageOf(f) || can.has(pageOf(f));
  return { links, open: open.filter(shown), seesAll: open.every(shown) && links.every(l => can.has(l.pageId)), canOpen: l => can.has(l.pageId), checks: pages.filter(p => can.has(p.pageId)).map(check) };
}

const PARTIAL = "Some results are left out because they come from Confluence pages you can't open.";

/** What a project's unfinished tickets leave open: those in the active sprint, or all of them when there is none. */
export async function listGaps({ projectKey, jira, confluence, store }) {
  // Jira answers 400 when the site has no sprints at all
  const inSprint = await jira.unfinished(projectKey, { inSprint: true }).catch(e => { if (e.status === 400) return []; throw e; });
  const tickets = inSprint.length ? inSprint : await jira.unfinished(projectKey);
  const { links, open, seesAll, checks } = await visible({ projectKey, confluence, store });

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
    unfinishedTickets: tickets.length, totalGaps: gaps.length, counts,
    reworkAvoided: { ...savings(gaps), how: 'Estimate: fixing a requirement at acceptance testing costs at least 8 times as much as before the sprint. Dollars at the hourly rate shown.' },
    tickets: tickets.filter(t => gaps.some(f => shown.has(f) && f.issueKey === t.key))
      .map(t => ({ ...t, gaps: gaps.filter(f => shown.has(f) && f.issueKey === t.key).map(gap) })),
    ...(gaps.length > shown.size ? { notListed: gaps.length - shown.size } : {}),
    noSpecLinked: { total: unlinked.length, tickets: unlinked.slice(0, MAX_UNLINKED) },
    pageChecks: checks,
    ...(seesAll ? {} : { note: PARTIAL }),
  };
}

/** Everything known about one ticket. */
export async function explainTicket({ issueKey, jira, confluence, store }) {
  const ticket = await jira.issue(issueKey); // also proves this person can see it
  const { links, open, seesAll, canOpen, checks } = await visible({ projectKey: projectOf(issueKey), confluence, store });
  const mine = links.filter(l => l.issueKey === issueKey);
  return {
    key: ticket.key, summary: ticket.summary,
    linkedSpecs: mine.filter(canOpen).map(l => ({ page: l.pageTitle, section: l.heading ?? 'whole page', link: l.pageUrl })),
    gaps: open.filter(f => f.issueKey === issueKey).map(gap),
    ...(mine.length ? {} : { warning: 'No spec is linked to this ticket, so it has not been compared with one.' }),
    pageChecks: checks,
    ...(seesAll ? {} : { note: PARTIAL }),
  };
}

const HOUR = 36e5;

/** Gaps found recently, newest first: what a meeting or a page edit just changed, and what to ask the client now. */
export async function recentGaps({ projectKey, hours = 24, confluence, store, now = Date.now() }) {
  const { open, seesAll, checks } = await visible({ projectKey, confluence, store });
  const since = now - hours * HOUR;
  const fresh = open.filter(f => Date.parse(f.createdAt) >= since)
    .sort((a, b) => URGENT.indexOf(a.type) - URGENT.indexOf(b.type) || b.createdAt.localeCompare(a.createdAt));
  const tickets = [...new Set(fresh.map(f => f.issueKey))];
  return {
    project: projectKey, sinceHours: hours, newGaps: fresh.length, tickets,
    gaps: fresh.slice(0, MAX_GAPS).map(f => ({ ...gap(f), found: f.createdAt })),
    clientQuestions: fresh.filter(f => f.proposedQuestion).map(f => f.proposedQuestion),
    reworkAvoided: savings(fresh),
    ...(fresh.length ? {} : { note: `No new gaps in the last ${hours} hours. ${open.length} older gaps are still open in the Drift inbox.` }),
    pageChecks: checks,
    ...(seesAll ? {} : { note: PARTIAL }),
  };
}
