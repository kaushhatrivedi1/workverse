// "Load the demo": writes our client Harbourline and its four projects into Jira projects and Confluence spaces that
// already exist, one of each per project. It runs in short steps, so a single screen call never runs into Forge's time
// limit: each call does what it can in about 15 seconds, saves what it made, and says how far it got. The screen calls
// again until it is done. Nothing is made twice, so a run that stops halfway picks up where it left off.
// Last of all, the tickets of each current release are linked to their spec sections for Drift, and Drift checks them.
import { pageHtml, ticketDescription } from '../demo-data/render.js';
import { sectionId } from '../drift/text.js';
import { ABANDONED, DEMO_LABEL, WONT_DO, areaLabel, leadLabel, ownerLabel, seedCompany } from './seed.js';
import { specHtml, specsHtml, teamPageHtml } from './pages.js';
import { epicDescription, storyDescription } from './text.js';

export const BUDGET_MS = 15_000;
const POOL = 6; // Jira calls at once
const STATE_KEY = 'company:demo';
export const SETUP_KEY = 'company:setup';

const titleTaken = e => e.status === 400 && /title/i.test(e.reason ?? '') && /exist/i.test(e.reason ?? '');

async function createPage(confluence, page) {
  for (let n = 1; ; n++) {
    const title = n === 1 ? page.title : `${page.title} (${n})`;
    try { return await confluence.createPage({ ...page, title }); } catch (e) {
      if (!titleTaken(e) || n >= 10) throw e;
    }
  }
}

/** Runs fn over items, a few at a time, until the deadline. Returns false if it ran out of time. */
async function pool(items, deadline, fn) {
  for (let i = 0; i < items.length; i += POOL) {
    if (Date.now() > deadline) return false;
    await Promise.all(items.slice(i, i + POOL).map(fn));
  }
  return true;
}

const findField = (type, test) => type?.fields.find(f => test(f.name, f.id))?.id ?? null;

/** The issue types and fields a project offers, so the loader only sets what Jira will accept. */
function describeProject(key, types) {
  const pick = re => types.find(t => !t.subtask && re.test(t.name));
  const epic = types.find(t => t.level === 1) ?? pick(/^epic$/i);
  const story = pick(/^story$/i) ?? types.find(t => !t.subtask && t.level === 0);
  const task = pick(/^task$/i) ?? story;
  if (!epic || !story) throw new Error(`${key} has no Epic or Story issue type. Use a Jira software project (Scrum or Kanban).`);
  const fieldsOf = t => t.fields.map(f => f.id);
  return {
    epic: { id: epic.id, fields: fieldsOf(epic), start: findField(epic, n => /^start date$/i.test(n)) },
    story: { id: story.id, fields: fieldsOf(story), points: findField(story, n => /story point/i.test(n)) },
    task: { id: task.id, fields: fieldsOf(task), points: findField(task, n => /story point/i.test(n)) },
  };
}

/** The status a story or epic has to be moved to. New issues start in To Do, so those stay put. */
const target = status => (status === 'done' || status === 'wontdo' ? 'done' : status === 'doing' ? 'indeterminate' : null);
/** Every ticket-to-section link the current releases need: to their own spec, and to another project's where it depends on it. */
const driftLinks = seed => seed.features.filter(f => f.release).flatMap(f => f.stories.flatMap((s, i) => (s.ticket
  ? [...(s.ticket.section ? [{ project: f.team, section: s.ticket.section }] : []), ...(s.ticket.also ?? [])].map(to => ({ feature: f.id, index: i, ...to }))
  : [])));
const count = o => Object.keys(o ?? {}).length;

export function progressOf(state, seed) {
  const releases = seed.features.filter(f => f.release);
  const stories = seed.features.reduce((a, f) => a + f.stories.length, 0);
  const moves = seed.features.length + seed.features.reduce((a, f) => a + f.stories.filter(s => target(s.status)).length, 0);
  const deps = seed.features.reduce((a, f) => a + f.dependsOn.length, 0);
  const files = releases.filter(f => f.release.file).length;
  const total = seed.teams.length * 3 + seed.features.length * 3 + files + releases.length + stories + moves + deps + driftLinks(seed).length;
  const s = state ?? {};
  const made = count(s.pages?.teams) + count(s.pages?.specsHome) + count(s.pages?.specs) + count(s.files) + count(s.pages?.meetings) + count(s.pages?.upcoming)
    + count(s.epics) + count(s.remote) + Object.values(s.stories ?? {}).reduce((a, l) => a + l.filter(Boolean).length, 0)
    + count(s.moved) + count(s.linked) + count(s.drift);
  return { made: Math.min(made, total), total, step: s.step ?? 'Starting', complete: Boolean(s.complete) };
}

/**
 * One step of loading. Call again until `complete`.
 * @param {{ jira: object, confluence: object, backend: object, drift: { store: object, startCheck: (records: object[]) => Promise<void> },
 *   accountId?: string, budgetMs?: number }} ctx
 */
export async function loadCompany({ jira, confluence, backend, drift, accountId, budgetMs = BUDGET_MS }) {
  const deadline = Date.now() + budgetMs;
  const seed = seedCompany();
  const state = (await backend.get(STATE_KEY)) ?? { pages: { teams: {}, specsHome: {}, specs: {}, meetings: {}, upcoming: {} }, files: {}, epics: {}, remote: {}, stories: {}, moved: {}, linked: {}, drift: {} };
  const save = step => { if (step) state.step = step; return backend.set(STATE_KEY, state); };
  const out = () => ({ ...progressOf(state, seed), setup: state.complete ? state.setup : null });
  const late = () => Date.now() > deadline;
  const teamOf = key => seed.teams.find(t => t.project === key);
  const releases = seed.features.filter(f => f.release);

  // 1. every project needs its Jira project and its Confluence space; we learn which fields each project lets us set
  if (!state.projects) {
    await save('Checking the Jira projects and Confluence spaces');
    const [spaces, found] = await Promise.all([confluence.spaces(), Promise.all(seed.teams.map(t => jira.project(t.project)))]);
    const spaceOf = t => spaces.find(s => s.key?.toUpperCase() === t.project);
    const noProject = seed.teams.filter((t, i) => !found[i]);
    const noSpace = seed.teams.filter(t => !spaceOf(t));
    if (noProject.length || noSpace.length) {
      const say = (list, what) => (list.length ? `${what}: ${list.map(t => `${what === 'Jira projects' ? t.name : t.space} (${t.project})`).join(', ')}` : '');
      throw new Error(`Create these first, then load again. ${[say(noProject, 'Jira projects'), say(noSpace, 'Confluence spaces')].filter(Boolean).join('. ')}.`);
    }
    const projects = {};
    for (const [i, t] of seed.teams.entries()) projects[t.project] = { name: found[i].name, ...describeProject(t.project, await jira.createMeta(t.project)) };
    state.spaces = Object.fromEntries(seed.teams.map(t => { const s = spaceOf(t); return [t.project, { id: s.id, key: s.key, name: s.name }]; }));
    state.projects = projects;
    state.baseUrl = await jira.baseUrl();
    await save();
  }
  const spaceId = key => state.spaces[key].id;

  // 2. Confluence, per project: the team page, then a spec per feature, the release's API file and its meeting notes
  await save('Writing the Confluence pages');
  const pages = state.pages;
  for (const t of seed.teams) {
    if (!pages.teams[t.project]) {
      if (late()) return out();
      pages.teams[t.project] = await createPage(confluence, { spaceId: spaceId(t.project), title: `${t.name} team`, html: teamPageHtml(t, seed.people.filter(p => p.team === t.project), seed.name) });
      await save();
    }
    if (!pages.specsHome[t.project]) {
      if (late()) return out();
      pages.specsHome[t.project] = await createPage(confluence, { spaceId: spaceId(t.project), title: `${t.name} specs`, html: specsHtml(t, seed.name) });
      await save();
    }
  }
  for (const f of seed.features) {
    if (pages.specs[f.id]) continue;
    if (late()) return out();
    const html = f.spec.blocks ? pageHtml(f.spec.blocks) : specHtml(f, teamOf(f.team));
    pages.specs[f.id] = await createPage(confluence, { spaceId: spaceId(f.team), parentId: pages.specsHome[f.team].id, title: f.spec.title, html });
    await save();
  }
  for (const f of releases) {
    if (f.release.file && !state.files[f.id]) {
      if (late()) return out();
      await confluence.attachJson({ pageId: pages.specs[f.id].id, filename: f.release.file.name, json: f.release.file.json });
      state.files[f.id] = f.release.file.name;
      await save();
    }
    if (!pages.meetings[f.team]) {
      if (late()) return out();
      pages.meetings[f.team] = await createPage(confluence, { spaceId: spaceId(f.team), title: f.release.meeting.title, html: pageHtml(f.release.meeting.blocks) });
      await save();
    }
  }

  for (const [key, spec] of Object.entries(seed.upcoming)) {
    if (pages.upcoming[key]) continue;
    if (late()) return out();
    pages.upcoming[key] = await createPage(confluence, { spaceId: spaceId(key), parentId: pages.specsHome[key].id, title: spec.title, html: pageHtml(spec.blocks) });
    await save();
  }

  // 3. an epic per feature, linked to its spec
  await save('Creating the epics');
  for (const t of seed.teams) {
    const todo = seed.features.filter(f => f.team === t.project && !state.epics[f.id]);
    if (!todo.length) continue;
    if (late()) return out();
    const meta = state.projects[t.project].epic;
    const can = id => id && meta.fields.includes(id);
    const { created, errors } = await jira.createIssues(todo.map(f => ({
      project: { key: t.project }, issuetype: { id: meta.id }, summary: f.title,
      ...(can('description') ? { description: epicDescription(f, t, pages.specs[f.id]) } : {}),
      ...(can('labels') ? { labels: [DEMO_LABEL, leadLabel(f.lead), ...f.components.map(areaLabel), ...f.keywords, ...(f.outcome === 'abandoned' ? [ABANDONED] : [])] } : {}),
      ...(can('duedate') ? { duedate: f.due } : {}),
      ...(can(meta.start) ? { [meta.start]: f.start } : {}),
    })));
    todo.forEach((f, i) => { if (created[i]) state.epics[f.id] = created[i]; });
    await save();
    if (created.some(k => !k)) throw new Error(`Jira didn't accept every epic in ${t.project}: ${errors.join('; ') || 'no reason given'}`);
  }
  const remote = seed.features.filter(f => !state.remote[f.id]);
  const remoteDone = await pool(remote, deadline, async f => {
    await jira.remoteLink(state.epics[f.id], pages.specs[f.id].url, `Spec: ${pages.specs[f.id].title}`);
    state.remote[f.id] = true;
  });
  await save();
  if (!remoteDone) return out();

  // 4. the stories under each epic. A release's tickets are written exactly as Drift's own demo writes them.
  await save('Creating the stories');
  for (const f of seed.features) {
    const have = state.stories[f.id] ?? [];
    if (have.length === f.stories.length && have.every(Boolean)) continue;
    const meta = state.projects[f.team].story;
    const can = id => id && meta.fields.includes(id);
    const todo = f.stories.map((s, i) => [s, i]).filter(([, i]) => !have[i]);
    for (let i = 0; i < todo.length; i += 50) {
      if (late()) return out();
      const chunk = todo.slice(i, i + 50);
      const { created, errors } = await jira.createIssues(chunk.map(([s]) => ({
        project: { key: f.team }, issuetype: { id: meta.id }, summary: s.title, parent: { key: state.epics[f.id] },
        ...(can('description') ? { description: s.ticket ? ticketDescription(s.ticket) : storyDescription(f) } : {}),
        ...(can('labels') ? { labels: [DEMO_LABEL, ...(s.owner ? [ownerLabel(s.owner)] : []), ...(s.status === 'wontdo' ? [WONT_DO] : [])] } : {}),
        ...(can(meta.points) ? { [meta.points]: s.points } : {}),
      })));
      chunk.forEach(([, idx], k) => { have[idx] = created[k]; });
      state.stories[f.id] = have;
      await save();
      if (created.some(k => !k)) throw new Error(`Jira didn't accept every story for ${f.title}: ${errors.join('; ') || 'no reason given'}`);
    }
  }

  // 5. statuses: finished work to done, work under way to in progress
  await save('Setting statuses');
  const moves = [
    ...seed.features.map(f => [state.epics[f.id], f.end ? 'done' : 'indeterminate', `${f.team}:epic`]),
    ...seed.features.flatMap(f => f.stories.map((s, i) => [state.stories[f.id][i], target(s.status), `${f.team}:story`]).filter(([, to]) => to)),
  ].filter(([key]) => !state.moved[key]);
  const moved = await pool(moves, deadline, async ([key, to, cacheKey]) => {
    await jira.moveTo(key, to, cacheKey);
    state.moved[key] = true;
  });
  await save();
  if (!moved) return out();

  // 6. which feature waited for which, across projects too
  await save('Linking work that depends on other work');
  const deps = seed.features.flatMap(f => f.dependsOn.map(d => [d, f.id])).filter(([d, f]) => !state.linked[`${d}>${f}`]);
  const linked = await pool(deps, deadline, async ([blocker, blocked]) => {
    await jira.link('Blocks', state.epics[blocker], state.epics[blocked]);
    state.linked[`${blocker}>${blocked}`] = true;
  });
  await save();
  if (!linked) return out();

  // 7. Drift: each release ticket linked to the spec section it implements, then a first check of every spec and meeting
  await save('Linking tickets to their specs for Drift');
  for (const l of driftLinks(seed)) {
    const key = `${l.feature}:${l.index}:${l.project}`;
    if (state.drift[key]) continue;
    const spec = pages.specs[`${l.project}:release`];
    await drift.store.saveLink({
      issueKey: state.stories[l.feature][l.index], pageId: spec.id, pageTitle: spec.title, pageUrl: spec.url, spaceId: spaceId(l.project),
      sectionId: sectionId(l.section), heading: l.section, ...(accountId ? { confirmedBy: accountId } : {}),
    });
    state.drift[key] = true;
  }
  await save();
  if (!state.checking) {
    const record = (page, team, kind) => ({ pageId: page.id, title: page.title, url: page.url, spaceId: spaceId(team), kind });
    // meeting notes first, so a decision counts when the spec is checked
    for (const f of releases) await drift.startCheck([record(pages.meetings[f.team], f.team, 'meeting'), record(pages.specs[f.id], f.team, 'spec')]);
    state.checking = true;
    await save();
  }

  // done: remember where everything lives, which is all Workverse needs to read it back
  state.complete = true;
  const ids = o => Object.fromEntries(Object.entries(o).map(([k, p]) => [k, p.id]));
  state.setup = {
    name: seed.name, baseUrl: state.baseUrl, projects: seed.teams.map(t => t.project), spaces: state.spaces,
    teamPages: ids(pages.teams), specPages: ids(pages.specsHome),
    fields: Object.fromEntries(Object.entries(state.projects).map(([k, p]) => [k, { start: p.epic.start, points: p.story.points ?? p.task.points }])),
    meta: state.projects, // issue type ids and the fields each accepts, for writing approved plans
    loadedBy: accountId ?? null, at: new Date().toISOString(),
  };
  await backend.set(SETUP_KEY, state.setup);
  await save('Done');
  return out();
}

export const loadState = backend => backend.get(STATE_KEY);
export const forgetLoad = backend => backend.delete(STATE_KEY);
