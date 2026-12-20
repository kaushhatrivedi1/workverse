// The work behind the issue panel: link a ticket to a spec section, and check it against that section.
// Takes its Jira, Confluence, storage and model from the caller, so it runs the same from a button, an event or a test.
import { adfBlocks, adfLines, adfSections } from './adf.js';
import { checkContracts, contractScope, explainFile } from './contract-check.js';
import { matchLines } from './lines.js';
import { NoRecording } from './llm/recorded.js';
import { checkSection, specScope } from './spec-check.js';
import { suggestSection } from './suggest.js';
import { sectionId } from './text.js';
import { checkUnknowns, unknownsScope } from './unknowns.js';

const MAX_TICKETS = 20; // per section, so one call stays small
const MAX_PAGES = 5; // spec pages considered when suggesting a link

export const pageSections = page => adfSections(page.adf, sectionId);
const issueNumber = key => Number(key.split('-').pop());

export async function linkTicket({ issueKey, pageId, section, accountId, confluence, store }) {
  const page = await confluence.page(pageId); // also proves this person can see it
  const found = section ? pageSections(page).find(s => s.id === section) : null;
  if (section && !found) throw new Error('That section is no longer on the page. Choose another one.');
  const link = {
    issueKey, pageId: page.id, pageTitle: page.title, pageUrl: page.url, ...(page.spaceId ? { spaceId: page.spaceId } : {}),
    ...(found ? { sectionId: found.id, heading: found.heading } : {}), ...(accountId ? { confirmedBy: accountId } : {}),
  };
  await store.saveLink(link);
  return link;
}

export async function unlinkTicket({ issueKey, pageId, section, store }) {
  await store.removeLink({ issueKey, pageId, sectionId: section });
  // this ticket's gaps from that section no longer mean anything; its neighbours keep theirs
  for (const scope of [specScope(pageId, section), unknownsScope(pageId, section)]) {
    const others = (await store.findingsForScope(scope)).filter(f => f.issueKey !== issueKey);
    await store.replaceFindings(scope, others);
  }
  // the API file belongs to the page, so it still applies while another section of that page is linked
  if (!(await store.linksForIssue(issueKey)).some(l => l.pageId === pageId)) await store.replaceFindings(contractScope(pageId, issueKey), []);
}

/** The spec section this ticket seems to be about, from pages this project already links to. */
export async function suggestLink({ issueKey, projectKey, jira, confluence, store }) {
  const links = await store.linksForProject(projectKey);
  const pageIds = [...new Set(links.map(l => l.pageId))].slice(0, MAX_PAGES);
  if (!pageIds.length) return null;
  const [issue, ...pages] = await Promise.all([jira.issue(issueKey), ...pageIds.map(id => confluence.page(id).catch(skipUnreadable))]);
  const sections = pages.filter(Boolean).flatMap(page => pageSections(page).map(s => ({ ...s, page })));
  const best = suggestSection([issue.summary, ...adfLines(issue.adf)].join('\n'), sections);
  return best && { pageId: best.page.id, pageTitle: best.page.title, section: best.id, heading: best.heading };
}

// pages and tickets this person can't see, or that are gone, are left out rather than failing the whole check
export function skipUnreadable(e) {
  if (e.status === 403 || e.status === 404) return null;
  throw e;
}

/** The section a link points at, or undefined if it is no longer on the page. No section id means the whole page. */
export function linkedSection(page, id) {
  return id ? pageSections(page).find(s => s.id === id) : { id: '', heading: page.title, lines: adfLines(page.adf) };
}

const asTicket = (issue, site) => ({ key: issue.key, summary: issue.summary, lines: adfLines(issue.adf), url: `${site}/browse/${issue.key}` });
export const asTickets = (issues, pageUrl) => issues.sort((a, b) => issueNumber(a.key) - issueNumber(b.key)).map(i => asTicket(i, new URL(pageUrl).origin)); // Jira and Confluence share a site

// what meetings have decided about these tickets, leaving out anything the PM dismissed, and the pages that say so
async function decisionsFor(keys, store) {
  const about = (await store.allDecisions()).filter(d => d.kind === 'decision' && d.findings.some(f => keys.includes(f.issueKey)));
  if (!about.length) return { decisions: [], basis: [] };
  const dismissed = new Set((await Promise.all(keys.map(k => store.findingsForIssue(k)))).flat().filter(f => f.status === 'dismissed').map(f => f.id));
  const used = about.filter(d => d.findings.some(f => keys.includes(f.issueKey) && !dismissed.has(f.id)));
  return { decisions: used.map(d => d.text), basis: [...new Set(used.map(d => d.pageId).filter(Boolean))] };
}

/**
 * Runs both AI checks on one section and the tickets linked to it, and saves what they find. One check failing
 * doesn't lose the other's results. When a person runs it, tickets they can't open aren't checked, and keep the gaps
 * they have.
 * @returns {Promise<Error[]>} what went wrong, if anything
 */
export async function checkSpecSection({ page, section, first, jira, store, model }) {
  const keys = [...new Set((await store.linksForPage(page.id)).filter(l => (l.sectionId ?? '') === section.id).map(l => l.issueKey))]
    .sort((a, b) => (b === first) - (a === first) || issueNumber(a) - issueNumber(b)).slice(0, MAX_TICKETS);
  const issues = (await Promise.all(keys.map(k => jira.issue(k).catch(skipUnreadable)))).filter(Boolean);
  const tickets = asTickets(issues, page.url); // always in the same order, which keeps the prompt the same each time
  const { decisions, basis } = await decisionsFor(tickets.map(t => t.key), store);
  const unread = new Set(keys.filter(k => !tickets.some(t => t.key === k)));
  const { idOf } = matchLines(await store.listForPage('line', page.id), adfLines(page.adf));

  const checks = [
    [specScope, checkSection({ page, section, tickets, decisions, idOf, model })],
    [unknownsScope, checkUnknowns({ page, section, spec: adfBlocks(page.adf), tickets, decisions, model })],
  ];
  const errors = [];
  const results = await Promise.allSettled(checks.map(([, check]) => check));
  for (const [i, r] of results.entries()) {
    if (r.status === 'rejected') { errors.push(r.reason); continue; }
    if (r.value.dropped.length) console.log(`Dropped ${r.value.dropped.length} answers for "${section.heading}": ${r.value.dropped.join('; ')}`);
    const scope = checks[i][0](page.id, section.id);
    const kept = unread.size ? (await store.findingsForScope(scope)).filter(f => unread.has(f.issueKey)) : [];
    // the check was told what meetings decided, so its words can repeat them: say which pages that came from
    await store.replaceFindings(scope, [...kept, ...r.value.findings.map(f => (basis.length ? { ...f, basis } : f))]);
  }
  return errors;
}

/** What to tell the reader when an AI check fails. */
export const explain = e => (e instanceof NoRecording
  ? 'No AI model is connected, so only unedited demo data gets the AI checks. A Jira admin can choose a provider on the Drift settings page.'
  : `The AI check didn't finish. ${e.message}`);

/** Checks every spec section the ticket is linked to, together with the other tickets linked there, and the pages' API files. */
export async function analyseTicket({ issueKey, jira, confluence, store, model }) {
  const problems = new Map(); // what went wrong, and the page it is about
  const pages = new Map();
  for (const link of await store.linksForIssue(issueKey)) {
    const page = await confluence.page(link.pageId).catch(skipUnreadable);
    if (!page) { problems.set("A page this ticket is linked to was deleted, or Drift doesn't have access to it, so it wasn't checked.", null); continue; }
    pages.set(page.id, page);
    const section = linkedSection(page, link.sectionId);
    if (!section) { problems.set(`"${link.heading}" is no longer on the page "${page.title}". Link this ticket again.`, page.id); continue; }
    for (const e of await checkSpecSection({ page, section, first: issueKey, jira, store, model })) {
      console.error(`Checking "${section.heading}": ${e.message}`);
      problems.set(explain(e), page.id);
    }
  }
  for (const page of pages.values()) {
    for (const e of await checkContracts({ page, issueKeys: [issueKey], jira, confluence, store }).catch(e => [e])) {
      console.error(`API file on ${page.id}: ${e.message}`);
      problems.set(explainFile(e), page.id);
    }
  }
  return { findings: (await store.findingsForIssue(issueKey)).filter(f => f.status === 'open'), problems: [...problems.keys()], notes: [...problems].map(([text, pageId]) => ({ text, pageId })) };
}
