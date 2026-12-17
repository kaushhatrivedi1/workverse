// What happens when a Confluence page changes. Runs in the background, so nobody is waiting and nobody sees an error:
// the outcome is saved on the page's record, which the inbox shows.
import { adfLines } from './adf.js';
import { asTickets, checkSpecSection, explain, linkedSection, pageSections } from './analyse.js';
import { checkContracts, explainFile } from './contract-check.js';
import { matchLines } from './lines.js';
import { checkMeeting, isMeetingNotes, meetingScope } from './meeting.js';

const MAX_TICKETS = 60; // in one meeting notes check
const projectOf = issueKey => issueKey.slice(0, issueKey.lastIndexOf('-'));
const sameSet = (a, b) => a.size === b.size && [...a].every(x => b.has(x));

/** Only pages in a space where a ticket is linked to a spec are worth reading. */
export const isWatched = (links, { pageId, spaceId }) => links.some(l => l.pageId === String(pageId) || (l.spaceId && l.spaceId === String(spaceId)));

/** The pages the app keeps an eye on for a project: every linked spec, and meeting notes in the same spaces. */
export async function watchedPages(store, projectKey) {
  const [links, records] = await Promise.all([store.linksForProject(projectKey), store.allPages()]);
  const spaces = new Set(links.map(l => l.spaceId).filter(Boolean));
  const list = new Map(links.map(l => [l.pageId, { pageId: l.pageId, title: l.pageTitle, url: l.pageUrl, spaceId: l.spaceId, state: 'new' }]));
  for (const r of records) if (list.has(r.pageId) || (r.kind === 'meeting' && spaces.has(r.spaceId))) list.set(r.pageId, r);
  return [...list.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * Reads the pages and checks whatever changed on them since last time.
 * @param {{ pageIds: string[], full?: boolean, jira: object, confluence: object, store: object, model: Function }} input
 *   full checks everything on the pages, changed or not
 * @returns {Promise<Error[]>} what went wrong, already saved on the pages' records
 */
export async function checkPages({ pageIds, full = false, jira, confluence, store, model }) {
  const links = await store.allLinks();
  const jobs = [];
  const unread = []; // errors reading pages, other than having no access
  for (const id of pageIds) {
    const page = await confluence.page(id).catch(async e => {
      // a page the app has never read stays unknown: its title may be private
      const record = await store.getPage(id);
      const gone = e.status === 404 || e.status === 403;
      if (record) await store.savePage({ ...record, state: 'failed', at: new Date().toISOString(), error: gone ? 'This page was deleted, or the app has no access to it.' : e.message });
      if (!gone) { console.error(`Page ${id}: ${e.message}`); unread.push(e); }
      return null;
    });
    if (!page) continue;
    const kind = links.some(l => l.pageId === page.id) ? 'spec' : isWatched(links, { pageId: page.id, spaceId: page.spaceId }) && isMeetingNotes(page) ? 'meeting' : null;
    if (kind) jobs.push({ page, kind, errors: [], warnings: [] });
  }

  const save = ({ page, kind, errors, warnings }, state) => store.savePage({
    pageId: page.id, title: page.title, url: page.url, spaceId: page.spaceId, kind, state, at: new Date().toISOString(),
    ...(errors.length ? { error: [...new Set(errors.map(explain))].join(' ') } : {}),
    ...(warnings.length ? { warning: warnings.map(explainFile).join(' ') } : {}),
  });
  await Promise.all(jobs.map(j => save(j, 'checking')));

  // spec sections to check again, and which page's change caused that
  const sections = new Map();
  const add = (page, section, job) => {
    const key = `${page.id}:${section.id}`;
    const s = sections.get(key) ?? { page, section, jobs: new Set() };
    s.jobs.add(job);
    sections.set(key, s);
  };

  // meetings first, so their decisions count when the spec sections are checked
  for (const job of jobs.filter(j => j.kind === 'meeting')) {
    try {
      const touched = await runMeeting({ job, full, links, jira, store, model });
      for (const l of links.filter(l => touched.includes(l.issueKey))) {
        const page = jobs.find(j => j.page.id === l.pageId)?.page ?? await confluence.page(l.pageId);
        const section = linkedSection(page, l.sectionId);
        if (section) add(page, section, job);
      }
    } catch (e) { console.error(`Meeting notes ${job.page.id}: ${e.message}`); job.errors.push(e); }
  }

  const specs = jobs.filter(j => j.kind === 'spec');
  for (const job of specs) {
    const { page } = job;
    // costs nothing, so it runs every time, whatever changed
    const issueKeys = [...new Set(links.filter(l => l.pageId === page.id).map(l => l.issueKey))];
    job.warnings = await checkContracts({ page, issueKeys, jira, confluence, store }).catch(e => [Object.assign(e, { file: e.file ?? 'on this page' })]);
    for (const e of job.warnings) console.error(`API file on ${page.id}: ${e.message}`);
    const before = await store.listForPage('line', page.id);
    const { lines, idOf } = matchLines(before, adfLines(page.adf));
    const within = new Map(); // line id -> the sections it is in
    for (const s of pageSections(page)) for (const text of s.lines) within.set(idOf(text), [...(within.get(idOf(text)) ?? []), s.id]);
    job.lines = lines.map(l => ({ ...l, in: ['', ...(within.get(l.id) ?? [])] }));

    const linked = new Set(links.filter(l => l.pageId === page.id).map(l => l.sectionId ?? ''));
    for (const section of [...linked].map(id => linkedSection(page, id)).filter(Boolean)) {
      const was = new Set(before.filter(l => l.in?.includes(section.id)).map(l => l.id));
      const is = new Set(section.lines.map(idOf));
      if (full || !sameSet(was, is)) add(page, section, job);
    }
  }

  for (const { page, section, jobs: causes } of sections.values()) {
    const errors = await checkSpecSection({ page, section, jira, store, model }).catch(e => [e]);
    for (const e of errors) console.error(`Section "${section.heading}": ${e.message}`);
    for (const job of causes) job.errors.push(...errors);
  }
  // remember what was read only once it has been checked, so a failed check is tried again next time
  for (const job of specs.filter(j => !j.errors.length)) await store.saveForPage('line', job.page.id, job.lines);
  await Promise.all(jobs.map(j => save(j, j.errors.length ? 'failed' : 'done')));
  return [...unread, ...jobs.flatMap(j => [...j.errors, ...j.warnings])];
}

async function runMeeting({ job: { page }, full, links, jira, store, model }) {
  const loadTickets = async () => {
    const projects = [...new Set(links.filter(l => l.spaceId === page.spaceId).map(l => projectOf(l.issueKey)))].sort();
    const issues = (await Promise.all(projects.map(p => jira.openIssues(p)))).flat();
    return asTickets(issues.slice(0, MAX_TICKETS), page.url);
  };
  const before = { lines: await store.listForPage('line', page.id), decisions: await store.listForPage('decision', page.id) };
  const r = await checkMeeting({ page, before, full, loadTickets, model });
  if (r.dropped.length) console.log(`Dropped ${r.dropped.length} answers for "${page.title}": ${r.dropped.join('; ')}`);

  const keep = new Set(r.decisions.flatMap(d => d.findings.map(f => f.id)));
  const made = new Set(r.findings.map(f => f.id));
  const carried = (await store.findingsForScope(meetingScope(page.id))).filter(f => keep.has(f.id) && !made.has(f.id));
  await store.replaceFindings(meetingScope(page.id), [...carried, ...r.findings]);
  await store.saveForPage('decision', page.id, r.decisions);
  await store.saveForPage('line', page.id, r.lines);
  return r.touched;
}
