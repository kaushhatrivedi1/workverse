// What happens when a Confluence page changes. Runs in the background, so nobody is waiting and nobody sees an error:
// the outcome is saved on the page's record, which the inbox shows.
import { asLoaded } from '../demo-data/load.js';
import { adfLines } from './adf.js';
import { asTickets, checkSpecSection, explain, linkedSection, pageSections } from './analyse.js';
import { checkContracts, explainFile } from './contract-check.js';
import { matchLines } from './lines.js';
import { isBusy } from './llm/chain.js';
import { NoRecording } from './llm/recorded.js';
import { checkMeeting, isMeetingNotes, meetingScope } from './meeting.js';

const MAX_TICKETS = 60; // in one meeting notes check
const MAX_TRIES = 2; // how often work is tried again when a service is busy
const DEMO_ONLY = "Only the demo's own tickets were checked against these notes. Checking the project's other tickets needs an AI model, which a Jira admin can choose on the Drift settings page.";
// an error handed on from an earlier step is already in words
const asText = explainIt => e => (typeof e === 'string' ? e : explainIt(e));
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

/** Reads the pages and checks whatever changed on them, in one go. See checkStep. @returns {Promise<Error[]>} what went wrong */
export const checkPages = async input => (await checkStep({ ...input, tries: MAX_TRIES })).errors;

/**
 * One step of checking pages. An AI answer can take a minute or more and a background job is cut off after 15, so a
 * step stops starting new work once `until` has passed and hands back what is left as `next`, for another job.
 * @param {{ pageIds?: string[], full?: boolean, todo?: object[], carried?: object[], tries?: number, until?: number,
 *   jira: object, confluence: object, store: object, model: Function }} input
 *   pageIds: pages to start on; full checks everything on them, changed or not
 *   todo, carried, tries: from an earlier step: sections still to check, the pages they are for, and how often a busy
 *   service has already been tried again
 * @returns {Promise<{ errors: (Error|string)[], next: object|null, wait: boolean }>}
 *   errors: what went wrong, already saved on the pages' records; wait: give a busy service a minute before `next`
 */
export async function checkStep({ pageIds = [], full = false, todo = [], carried = [], tries = 0, until = Infinity, jira, confluence, store, model }) {
  const links = await store.allLinks();
  const jobs = [];
  const unread = []; // errors reading pages, other than having no access
  // everything a step does can be done again, so when a service is busy before any section was checked, start over later
  const later = () => ({ errors: [], next: { pageIds, full, todo, carried, tries: tries + 1 }, wait: true });
  const busy = errors => errors.some(isBusy) && tries < MAX_TRIES;

  const read = id => confluence.page(id).catch(async e => {
    // a page the app has never read stays unknown: its title may be private
    const record = await store.getPage(id);
    const gone = e.status === 404 || e.status === 403;
    if (record) await store.savePage({ ...record, state: 'failed', at: new Date().toISOString(), gone, error: gone ? 'This page was deleted, or the app has no access to it.' : e.message });
    if (!gone) { console.error(`Page ${id}: ${e.message}`); unread.push(e); }
    return null;
  });
  for (const id of pageIds) {
    const page = await read(id);
    if (!page) continue;
    const kind = links.some(l => l.pageId === page.id) ? 'spec' : isWatched(links, { pageId: page.id, spaceId: page.spaceId }) && isMeetingNotes(page) ? 'meeting' : null;
    if (kind) jobs.push({ page, kind, version: page.version, started: true, errors: [], warnings: [], demoOnly: (await store.getPage(page.id))?.warning === DEMO_ONLY });
  }
  for (const { pageId, ...rest } of carried) {
    const page = await read(pageId);
    if (page) jobs.push({ page, ...rest });
  }

  // `left` is how many sections are still to be checked; `checked` stays once a page has been checked in full
  const save = async ({ page, kind, errors, warnings }, state, left) => {
    const was = await store.getPage(page.id);
    return store.savePage({
      pageId: page.id, title: page.title, url: page.url, spaceId: page.spaceId, kind, state, at: new Date().toISOString(),
      ...(state === 'done' || was?.checked || was?.state === 'done' ? { checked: true } : {}),
      ...(left ? { left } : {}),
      ...(errors.length ? { error: [...new Set(errors.map(asText(explain)))].join(' ') } : {}),
      ...(warnings.length ? { warning: warnings.map(asText(explainFile)).join(' ') } : {}),
    });
  };

  // spec sections to check, and which pages are waiting for that
  const sections = new Map();
  const add = (page, section, job, tries = 0) => {
    const key = `${page.id}:${section.id}`;
    const s = sections.get(key) ?? { page, section, jobs: new Set(), tries };
    if (job) s.jobs.add(job);
    sections.set(key, s);
  };
  const leftFor = job => [...sections.values()].filter(s => s.jobs.has(job)).length;
  for (const t of todo) {
    const page = jobs.find(j => j.page.id === t.pageId)?.page ?? await confluence.page(t.pageId).catch(() => null);
    const section = page && linkedSection(page, t.sectionId);
    if (section) for (const id of t.for) add(page, section, jobs.find(j => j.page.id === id), t.tries);
  }
  await Promise.all(jobs.map(j => save(j, 'checking', leftFor(j))));
  if (busy(unread)) return later();

  const started = jobs.filter(j => j.started);
  const specs = started.filter(j => j.kind === 'spec');
  // API files cost nothing to check, so they go first, every time, whatever changed
  for (const job of specs) {
    const { page } = job;
    const issueKeys = [...new Set(links.filter(l => l.pageId === page.id).map(l => l.issueKey))];
    job.warnings = await checkContracts({ page, issueKeys, jira, confluence, store }).catch(e => [Object.assign(e, { file: e.file ?? 'on this page' })]);
    for (const e of job.warnings) console.error(`API file on ${page.id}: ${e.message}`);
    if (busy(job.warnings)) return later();
  }

  // meetings before spec sections, so their decisions count when the sections are checked
  const meetings = started.filter(j => j.kind === 'meeting');
  for (const job of meetings) {
    try {
      const touched = await runMeeting({ job, full, links, jira, store, model });
      for (const l of links.filter(l => touched.includes(l.issueKey))) {
        const page = jobs.find(j => j.page.id === l.pageId)?.page ?? await confluence.page(l.pageId);
        const section = linkedSection(page, l.sectionId);
        if (section) add(page, section, job);
      }
    } catch (e) {
      console.error(`Meeting notes ${job.page.id}: ${e.message}`);
      if (busy([e])) return later();
      job.errors.push(e);
    }
  }

  for (const job of specs) {
    const { page } = job;
    const before = await store.listForPage('line', page.id);
    const { idOf } = matchLines(before, adfLines(page.adf));
    const linked = new Set(links.filter(l => l.pageId === page.id).map(l => l.sectionId ?? ''));
    for (const section of [...linked].map(id => linkedSection(page, id)).filter(Boolean)) {
      const was = new Set(before.filter(l => l.in?.includes(section.id)).map(l => l.id));
      const is = new Set(section.lines.map(idOf));
      if (full || !sameSet(was, is)) add(page, section, job);
    }
  }

  const rest = [], again = []; // out of time, and to be tried again because a service was busy
  let worked = meetings.length > 0;
  for (const s of sections.values()) {
    if (worked && Date.now() >= until) { rest.push(s); continue; }
    worked = true;
    const errors = await checkSpecSection({ page: s.page, section: s.section, jira, store, model }).catch(e => [e]);
    for (const e of errors) console.error(`Section "${s.section.heading}": ${e.message}`);
    if (errors.some(isBusy) && Math.max(s.tries, tries) < MAX_TRIES) { again.push({ ...s, tries: s.tries + 1 }); continue; }
    for (const job of s.jobs) job.errors.push(...errors);
  }

  const left = [...rest, ...again];
  const open = new Set(left.flatMap(s => [...s.jobs]));
  for (const job of jobs.filter(j => !open.has(j))) {
    // remember what was read only once it has been checked, so a failed check is tried again next time. A page edited
    // between two steps is left for the check its edit started.
    if (job.kind === 'spec' && !job.errors.length && job.page.version === job.version) await store.saveForPage('line', job.page.id, await linesOf(job.page, store));
    await save(job, job.errors.length ? 'failed' : 'done');
  }
  await Promise.all([...open].map(j => save(j, 'checking', left.filter(s => s.jobs.has(j)).length)));
  return {
    errors: [...unread, ...jobs.flatMap(j => [...j.errors, ...j.warnings])],
    next: left.length ? {
      todo: left.map(s => ({ pageId: s.page.id, sectionId: s.section.id, for: [...s.jobs].map(j => j.page.id), tries: s.tries })),
      carried: [...open].map(j => ({ pageId: j.page.id, kind: j.kind, version: j.version, errors: j.errors.map(asText(explain)), warnings: j.warnings.map(asText(explainFile)) })),
    } : null,
    wait: !rest.length && again.length > 0,
  };
}

// The page's lines as they are kept, each with the sections it is in
async function linesOf(page, store) {
  const { lines, idOf } = matchLines(await store.listForPage('line', page.id), adfLines(page.adf));
  const within = new Map(); // line id -> the sections it is in
  for (const s of pageSections(page)) for (const text of s.lines) within.set(idOf(text), [...(within.get(idOf(text)) ?? []), s.id]);
  return lines.map(l => ({ ...l, in: ['', ...(within.get(l.id) ?? [])] }));
}

async function runMeeting({ job, full, links, jira, store, model }) {
  const { page } = job;
  const projects = [...new Set(links.filter(l => l.spaceId === page.spaceId).map(l => projectOf(l.issueKey)))].sort();
  const openTickets = async () => asTickets((await Promise.all(projects.map(p => jira.openIssues(p)))).flat().slice(0, MAX_TICKETS), page.url);
  const before = { lines: await store.listForPage('line', page.id), decisions: await store.listForPage('decision', page.id) };
  const check = (loadTickets, every = full) => checkMeeting({ page, before, full: every, loadTickets, model });
  let demoOnly = job.demoOnly && !full; // stays true until every line has been checked against every ticket
  const r = await check(openTickets).catch(async e => {
    // With no AI connected, only the demo exactly as loaded has answers, and one more ticket in the project (Jira puts
    // samples in a new one) makes it a different question. So ask about the demo's own tickets, and say so.
    const demo = e instanceof NoRecording && (await Promise.all(projects.map(p => store.getDemo(p)))).find(d => d?.pages.meeting?.id === page.id);
    if (!demo) throw e;
    const own = (await jira.issues(Object.values(demo.issues))).filter(i => !i.done);
    const ownTickets = async () => asTickets(own, page.url);
    const answer = await check(ownTickets).catch(again => {
      // "Check now" asks about every line, which has no answer once the notes were edited. The lines read before keep
      // what was found on them, because nothing changed on either side: only the new ones are left to ask about.
      if (!(again instanceof NoRecording && full && before.lines.length && asLoaded(demo, own))) throw again;
      return check(ownTickets, false);
    });
    const keys = new Set(own.map(i => i.key));
    demoOnly = (await openTickets()).some(t => !keys.has(t.key));
    return answer;
  });
  if (demoOnly) job.warnings.push(DEMO_ONLY);
  if (r.dropped.length) console.log(`Dropped ${r.dropped.length} answers for "${page.title}": ${r.dropped.join('; ')}`);

  const keep = new Set(r.decisions.flatMap(d => d.findings.map(f => f.id)));
  const made = new Set(r.findings.map(f => f.id));
  const carried = (await store.findingsForScope(meetingScope(page.id))).filter(f => keep.has(f.id) && !made.has(f.id));
  await store.replaceFindings(meetingScope(page.id), [...carried, ...r.findings]);
  await store.saveForPage('decision', page.id, r.decisions);
  await store.saveForPage('line', page.id, r.lines);
  return r.touched;
}
