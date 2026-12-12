// The work behind the issue panel: link a ticket to a spec section, and check it against that section.
// Takes its Jira, Confluence, storage and model from the caller, so it runs the same from a button, an event or a test.
import { adfBlocks, adfLines, adfSections } from './adf.js';
import { matchLines } from './lines.js';
import { NoRecording } from './llm/recorded.js';
import { checkContract, codeSpans, contractScope, parseContract } from './contract.js';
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

// what meetings have decided about these tickets, leaving out anything the PM dismissed
async function decisionsFor(keys, store) {
  const about = (await store.allDecisions()).filter(d => d.kind === 'decision' && d.findings.some(f => keys.includes(f.issueKey)));
  if (!about.length) return [];
  const dismissed = new Set((await Promise.all(keys.map(k => store.findingsForIssue(k)))).flat().filter(f => f.status === 'dismissed').map(f => f.id));
  return about.filter(d => d.findings.some(f => keys.includes(f.issueKey) && !dismissed.has(f.id))).map(d => d.text);
}

/**
 * Runs both AI checks on one section and the tickets linked to it, and saves what they find. One check failing
 * doesn't lose the other's results.
 * @returns {Promise<Error[]>} what went wrong, if anything
 */
export async function checkSpecSection({ page, section, first, jira, store, model }) {
  const keys = [...new Set((await store.linksForPage(page.id)).filter(l => (l.sectionId ?? '') === section.id).map(l => l.issueKey))]
    .sort((a, b) => (b === first) - (a === first) || issueNumber(a) - issueNumber(b)).slice(0, MAX_TICKETS);
  const issues = (await Promise.all(keys.map(k => jira.issue(k).catch(skipUnreadable)))).filter(Boolean);
  const tickets = asTickets(issues, page.url); // always in the same order, which keeps the prompt the same each time
  const decisions = await decisionsFor(tickets.map(t => t.key), store);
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
    await store.replaceFindings(checks[i][0](page.id, section.id), r.value.findings);
  }
  return errors;
}

/** What to tell the reader when an AI check fails. */
export const explain = e => (e instanceof NoRecording
  ? 'No AI model is connected yet, so only unedited demo data can be checked.'
  : `The AI check didn't finish. ${e.message}`);

/** The API contracts attached to these pages: OpenAPI or Postman JSON files. Other JSON files are skipped. */
export async function contractsOn(pageIds, confluence) {
  const files = (await Promise.all(pageIds.map(id => confluence.jsonAttachments(id).catch(skipUnreadable)))).filter(Boolean).flat();
  return files.flatMap(f => {
    let json;
    try { json = JSON.parse(f.text); } catch { return []; }
    const parsed = parseContract(json);
    return parsed ? [{ ...parsed, url: f.url, text: f.text }] : [];
  });
}

/**
 * M5: compares the API calls a ticket names with the contracts on its linked pages. Plain code, so it runs even
 * when no AI model is connected. A call is checked against the first contract that has its route.
 */
export async function checkTicketContract({ issueKey, pageIds, jira, confluence, store }) {
  const contracts = await contractsOn([...new Set(pageIds)], confluence);
  const issue = await jira.issue(issueKey);
  const site = contracts[0]?.url ? new URL(contracts[0].url).origin : '';
  const ticket = { key: issue.key, url: `${site}/browse/${issue.key}`, lines: [issue.summary, ...adfLines(issue.adf)], code: codeSpans(issue.adf) };
  const findings = contracts.flatMap(contract => checkContract({ ticket, contract }).findings);
  // the same gap found in two contracts is one finding
  const unique = [...new Map(findings.map(f => [f.id, f])).values()];
  await store.replaceFindings(contractScope(issueKey), unique);
  return unique;
}

/** Checks every spec section the ticket is linked to, together with the other tickets linked there. */
export async function analyseTicket({ issueKey, jira, confluence, store, model }) {
  const problems = new Set();
  const links = await store.linksForIssue(issueKey);
  try {
    await checkTicketContract({ issueKey, pageIds: links.map(l => l.pageId), jira, confluence, store });
  } catch (e) {
    console.error(`Contract check for ${issueKey}: ${e.message}`);
    problems.add(`The API contract check didn't finish. ${e.message}`);
  }
  for (const link of links) {
    const page = await confluence.page(link.pageId).catch(skipUnreadable);
    if (!page) { problems.add(`"${link.pageTitle}" was deleted, or you don't have access to it. Link this ticket to another page.`); continue; }
    const section = linkedSection(page, link.sectionId);
    if (!section) { problems.add(`"${link.heading}" is no longer on the page "${page.title}". Link this ticket again.`); continue; }
    for (const e of await checkSpecSection({ page, section, first: issueKey, jira, store, model })) {
      console.error(`Checking "${section.heading}": ${e.message}`);
      problems.add(explain(e));
    }
  }
  return { findings: (await store.findingsForIssue(issueKey)).filter(f => f.status === 'open'), problems: [...problems] };
}
