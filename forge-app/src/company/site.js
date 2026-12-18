// "Load the sample building": the client's office and its help desk, for the Site page. The building goes into the
// app's storage, and 90 days of service tickets go into a Jira project as real issues, written by the admin who clicks.
// Runs in short steps like load.js. This replaces seeding from a laptop with an API token (scripts/seed-jsm.mjs).
import { demoTickets } from '../brain/demo.js';
import { DEMO_LABEL } from './seed.js';
import { seedFooter } from './text.js';
import { doc, paragraph } from '../drift/adf.js';
import { adfText } from '../jira-text.js';

export const DESK = { key: 'DESK', name: 'Harbourline Service Desk' };
// the building's technicians, renamed so nobody at the help desk shares a name with someone on a project
const CREW = ['Nadia Brandt', 'Luis Ferreira', 'Grace Obi', 'Peter Lindholm', 'Yusuf Demir', 'Carla Moretti'];
export const withCrew = building => ({ ...structuredClone(building), technicians: building.technicians.map((t, i) => ({ ...t, name: CREW[i] ?? t.name })) });

const STATE_KEY = 'company:site';
const POOL = 6;
const BATCH = 20; // tickets written at once: a service project takes its time over each one

/** The issue type help desk tickets use: an incident if the project has one, otherwise the plainest it offers. */
function deskType(types) {
  const usable = types.filter(t => !t.subtask && t.level === 0);
  const type = [/incident/i, /service request/i, /^task$/i].map(re => usable.find(t => re.test(t.name))).find(Boolean) ?? usable[0];
  if (!type) throw new Error(`${DESK.key} has no issue type to create tickets with.`);
  return { id: type.id, fields: type.fields.map(f => f.id) };
}

/** Closes a ticket. False when the project's workflow needs several steps or a form for that: its footer still says when it was fixed. */
async function close(jira, key) {
  try { return await jira.moveTo(key, 'done', DESK.key); } catch (e) {
    if (e.status >= 400 && e.status < 500 && e.status !== 429) return false;
    throw e; // Jira is busy or down: stop here, the next step carries on
  }
}

/** Notes the keys of tickets Jira already holds, so they aren't written again. A ticket is known by its title and its footer's times. */
async function adopt(jira, tickets) {
  const found = await jira.search(`project = "${DESK.key}" ORDER BY created ASC`, ['summary', 'description']);
  const known = new Set(tickets.map(t => t.key).filter(Boolean));
  const free = found.filter(i => !known.has(i.key)).map(i => ({ key: i.key, summary: i.fields.summary, text: adfText(i.fields.description) }));
  for (const t of tickets.filter(t => !t.key)) {
    const at = free.findIndex(i => i.summary === t.summary && i.text.includes(seedFooter(t.created, t.resolved)));
    if (at >= 0) t.key = free.splice(at, 1)[0].key;
  }
}

export const siteState = backend => backend.get(STATE_KEY);
export function siteProgress(state) {
  const total = 1 + (state?.tickets?.length ?? 72) + (state?.tickets?.filter(t => t.resolved).length ?? 44);
  const made = state ? Number(Boolean(state.stored)) + (state.tickets ?? []).filter(t => t.key).length + (state.tickets ?? []).filter(t => t.closed).length : 0;
  return { made, total, step: state?.step ?? 'Starting', complete: Boolean(state?.complete), leftOpen: (state?.tickets ?? []).filter(t => t.leftOpen).length };
}

/**
 * One step of loading. Call again until `complete`. Forge cuts a step off after 25 seconds, so each does little, and
 * one that was cut off first looks for what it had already written.
 * @param {{ jira: object, backend: object, building: object, storeBuilding: (site: object) => Promise<unknown>,
 *   useDesk: (siteId: string, projectKey: string) => Promise<unknown>, now?: number, budgetMs?: number }} ctx
 */
export async function loadSampleSite({ jira, backend, building, storeBuilding, useDesk, now = Date.now(), budgetMs = 9_000 }) {
  const deadline = Date.now() + budgetMs;
  const state = (await backend.get(STATE_KEY)) ?? {};
  const save = step => { if (step) state.step = step; return backend.set(STATE_KEY, state); };
  if (!state.type) {
    if (!(await jira.project(DESK.key))) throw new Error(`Create the Jira project first: ${DESK.name}, key ${DESK.key}. A service management project is best; any project works.`);
    state.type = deskType(await jira.createMeta(DESK.key));
    // the tickets are fixed on the first step, so a run that continues later writes the same ones
    state.tickets = demoTickets(building, now).map(({ summary, description, created, resolved, priority }) => ({ summary, description, created, resolved, priority }));
    await save('Storing the building');
  }
  if (!state.stored) { await storeBuilding(withCrew(building)); state.stored = true; await save('Writing the service tickets'); }
  if (!state.linked) { await useDesk(building.id, DESK.key); state.linked = true; await save(); if (Date.now() > deadline) return siteProgress(state); }

  const can = field => state.type.fields.includes(field);
  const fields = (t, withPriority) => ({
    project: { key: DESK.key }, issuetype: { id: state.type.id }, summary: t.summary,
    ...(can('description') ? { description: doc(paragraph(t.description), paragraph(seedFooter(t.created, t.resolved))) } : {}),
    ...(can('labels') ? { labels: [DEMO_LABEL] } : {}),
    ...(withPriority && can('priority') && t.priority ? { priority: { name: t.priority } } : {}),
  });
  // the time is checked after each batch, so every call gets something done
  const late = () => Date.now() > deadline;
  if (state.writing !== false) { // the last batch may have been cut off: Jira can hold tickets that were never noted here
    if (state.tickets.some(t => !t.key)) await adopt(jira, state.tickets);
    state.writing = false;
    await save();
  }
  const missing = state.tickets.filter(t => !t.key);
  for (let i = 0; i < missing.length; i += BATCH) {
    const chunk = missing.slice(i, i + BATCH);
    state.writing = true;
    await save();
    let { created, errors } = await jira.createIssues(chunk.map(t => fields(t, true)));
    chunk.forEach((t, i) => { if (created[i]) t.key = created[i]; });
    const refused = chunk.filter(t => !t.key);
    if (refused.length) { // a site can name its priorities differently; the ticket matters more
      ({ created, errors } = await jira.createIssues(refused.map(t => fields(t, false))));
      refused.forEach((t, i) => { if (created[i]) t.key = created[i]; });
    }
    state.writing = false;
    await save();
    if (chunk.some(t => !t.key)) throw new Error(`Jira didn't accept every ticket in ${DESK.key}: ${errors.join('; ') || 'no reason given'}`);
    if (late()) return siteProgress(state);
  }

  await save('Closing the ones already fixed');
  const fixed = state.tickets.filter(t => t.resolved && !t.closed);
  for (let i = 0; i < fixed.length; i += POOL) {
    await Promise.all(fixed.slice(i, i + POOL).map(async t => {
      t.leftOpen = !(await close(jira, t.key));
      t.closed = true;
    }));
    await save();
    if (late()) return siteProgress(state);
  }
  state.complete = true;
  await save('Done');
  return siteProgress(state);
}
