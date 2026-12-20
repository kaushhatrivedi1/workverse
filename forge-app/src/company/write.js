// What the Plan and People pages write when someone clicks: an approved plan becomes an epic, stories and a
// Confluence draft; onboarding, offboarding and leave change the project's team page and hand tickets over.
// Every call runs as the person who clicked, so Jira and Confluence check their own permissions, and every input
// from the screen is checked here too, because a screen call can be made with any payload.
import { PLAN_LABEL, areaLabel, leadLabel, ownerLabel, slug } from './seed.js';
import { LEAVE_HEAD, PEOPLE_HEAD, addRow, personRow, leaveRow, setCell } from './pages.js';
import { planDescription } from './text.js';
import { adfSections, doc, paragraph, bullets } from '../drift/adf.js';
import { sectionId } from '../drift/text.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (v, max, what) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!s) throw new Error(`${what} is empty.`);
  if (s.length > max) throw new Error(`${what} is longer than ${max} characters.`);
  return s;
};
const day = (v, what) => { if (!DAY.test(String(v)) || Number.isNaN(Date.parse(v))) throw new Error(`${what} isn't a date.`); return v; };

/** The epics and stories a plan becomes, checked against what the company has. Pure, so it can be tested. */
export function planIssues({ company, plan, items, teamKey }) {
  const team = company.teams.find(t => t.id === teamKey) ?? company.teams[0];
  if (!team) throw new Error('The company has no teams.');
  const people = new Set(company.people.filter(p => p.active).map(p => p.id));
  const title = text(plan?.title, 200, 'The plan title');
  const spec = String(plan?.spec ?? '').slice(0, 20000);
  if (!Array.isArray(items) || !items.length || items.length > 200) throw new Error('A plan needs between 1 and 200 stories.');
  const sprints = Array.isArray(plan.sprints) ? plan.sprints : [];
  const stories = items.map((i, n) => {
    const sprint = sprints[Number(i.sprint) || 0];
    return {
      title: text(i.title, 250, `Story ${n + 1}`),
      points: Math.max(0, Math.min(100, Math.round(Number(i.points) || 0))),
      owner: people.has(i.assignee) ? i.assignee : null,
      acceptance: (Array.isArray(i.acceptance) ? i.acceptance : []).slice(0, 10).map(a => String(a).slice(0, 300)),
      section: String(i.section ?? '').slice(0, 200),
      sprint: sprint && DAY.test(sprint.from) && DAY.test(sprint.to) ? { name: String(sprint.name ?? '').slice(0, 60), from: sprint.from, to: sprint.to } : null,
    };
  });
  const due = stories.map(s => s.sprint?.to).filter(Boolean).sort().at(-1) ?? null;
  const lead = stories.find(s => s.owner)?.owner ?? null;
  return { team, title, spec, stories, due, lead };
}

const wordsOf = t => new Set(String(t).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
/** The line of a spec section a story was made from: the one it shares most words with. */
function sourceLine(title, lines) {
  const mine = wordsOf(title);
  const scored = lines.map(line => ({ line, n: [...wordsOf(line)].filter(w => mine.has(w)).length })).sort((a, b) => b.n - a.n);
  return scored[0]?.n ? scored[0].line : null;
}

/**
 * Turns an approved plan into an epic and stories. A plan made from a spec page in Confluence keeps that page as its
 * spec, and each story is linked to the section it came from, so Drift tells the team when the spec changes later.
 * A pasted spec becomes a draft page instead.
 * @param {{ drift?: { store: object, startCheck: (records: object[]) => Promise<void> }, accountId?: string }} ctx
 */
export async function approvePlan({ jira, confluence, setup, company, plan, items, teamKey, precedentKey, drift, accountId }) {
  // reading the page as this person also proves they may see it
  const source = plan?.specPageId ? await confluence.page(String(plan.specPageId).replace(/\D/g, '')) : null;
  const home = source && Object.keys(setup.spaces).find(k => String(setup.spaces[k].id) === String(source.spaceId));
  if (source && !home) throw new Error("That page isn't in one of the projects' spaces.");
  if (source && company.epics.some(e => String(e.confluence.pageId) === String(source.id))) throw new Error('That spec already has an epic. Reload to see it.');
  const p = planIssues({ company, plan, items, teamKey: home ?? teamKey });
  const sections = source ? adfSections(source.adf, sectionId) : [];
  const sectionOf = story => sections.find(x => slug(x.heading) === slug(story.section));
  const precedent = precedentKey ? company.epics.find(e => e.key === precedentKey) ?? null : null;
  const meta = setup.fields?.[p.team.key] ?? {};
  const types = setup.meta?.[p.team.key];
  // only the fields this project's issue types accept; without the loader's notes, the usual names and fields
  const can = (type, field) => Boolean(field) && (!types || types[type].fields.includes(field));
  const typeOf = (type, name) => (types ? { id: types[type].id } : { name });
  const writes = [];

  let page = source;
  if (page) writes.push({ where: 'Confluence', what: `Spec "${page.title}", linked to the epic`, url: page.url });
  else {
    // the Confluence draft, under the team's spec pages, in the structure the plan proposes
    const parts = Array.isArray(plan.confluence?.sections) ? plan.confluence.sections.slice(0, 30) : [];
    const draftTitle = text(plan.confluence?.title ?? `${p.title}: technical spec`, 200, 'The page title');
    const html = `<p>Draft from Workverse. Epic and stories in ${esc(p.team.key)}.</p>${parts.map(x => `<h2>${esc(String(x.heading ?? '').slice(0, 120))}</h2><p>${esc(String(x.body ?? '').slice(0, 2000))}</p>`).join('')}`;
    for (let n = 1; !page && n <= 10; n++) {
      try { page = await confluence.createPage({ ...specPlace(setup, p.team.key), title: n === 1 ? draftTitle : `${draftTitle} (${n})`, html }); } catch (e) {
        if (!(e.status === 400 && /title/i.test(e.reason ?? '') && /exist/i.test(e.reason ?? '')) || n === 10) throw e;
      }
    }
    writes.push({ where: 'Confluence', what: `Draft page "${page.title}"`, url: page.url });
  }

  const changes = 1 + 1 + p.stories.length + (precedent ? 1 : 0) + 1;
  const keywords = [...new Set(p.spec.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 4))].slice(0, 8);
  const { created: [epicKey], errors } = await jira.createIssues([{
    project: { key: p.team.key }, issuetype: typeOf('epic', 'Epic'), summary: p.title,
    description: planDescription({ title: p.title, spec: p.spec, specPage: page, precedent, writes: changes }),
    labels: [PLAN_LABEL, ...(p.lead ? [leadLabel(p.lead)] : []), ...(precedent?.components ?? []).map(areaLabel), ...keywords],
    ...(p.due && can('epic', 'duedate') ? { duedate: p.due } : {}),
    ...(can('epic', meta.start) ? { [meta.start]: company.now } : {}),
  }]);
  if (!epicKey) throw new Error(`Jira didn't create the epic: ${errors.join('; ') || 'no reason given'}`);
  writes.push({ where: 'Jira', what: `Epic ${epicKey} ${p.title}`, url: setup.baseUrl ? `${setup.baseUrl}/browse/${epicKey}` : null });

  // a story from a spec page quotes the line it came from, so the ticket starts out saying what the spec says
  const fromSpec = story => {
    const at = sectionOf(story);
    const line = at && sourceLine(story.title, at.lines);
    return line ? [paragraph(line)] : [];
  };
  const made = [];
  for (let i = 0; i < p.stories.length; i += 50) {
    const chunk = p.stories.slice(i, i + 50);
    const { created, errors: errs } = await jira.createIssues(chunk.map(s => ({
      project: { key: p.team.key }, issuetype: typeOf('story', 'Story'), summary: s.title, parent: { key: epicKey },
      description: doc(...fromSpec(s), ...(s.sprint ? [paragraph(`${s.sprint.name}: ${s.sprint.from} to ${s.sprint.to}.`)] : []), ...(s.acceptance.length ? [paragraph('Acceptance criteria'), bullets(s.acceptance)] : [])),
      labels: s.owner ? [ownerLabel(s.owner)] : [],
      ...(s.sprint && can('story', 'duedate') ? { duedate: s.sprint.to } : {}),
      ...(can('story', meta.points) ? { [meta.points]: s.points } : {}),
    })));
    made.push(...created);
    if (created.some(k => !k)) throw new Error(`Jira created ${made.filter(Boolean).length} of ${p.stories.length} stories under ${epicKey}: ${errs.join('; ') || 'no reason given'}`);
  }
  writes.push({ where: 'Jira', what: `${made.length} stories under ${epicKey}, with points, owners and the sprint dates` });

  await jira.remoteLink(epicKey, page.url, `Spec: ${page.title}`);
  if (precedent) {
    await jira.link('Relates', precedent.key, epicKey);
    writes.push({ where: 'Jira', what: `"Relates to" link to ${precedent.key} ${precedent.title}` });
  }
  const linked = source && drift ? p.stories.map((x, i) => [made[i], sectionOf(x)]).filter(([, at]) => at) : [];
  if (linked.length) {
    for (const [issueKey, at] of linked) {
      await drift.store.saveLink({ issueKey, pageId: source.id, pageTitle: source.title, pageUrl: source.url, spaceId: source.spaceId, sectionId: at.id, heading: at.heading, ...(accountId ? { confirmedBy: accountId } : {}) });
    }
    await drift.startCheck([{ pageId: source.id, title: source.title, url: source.url, spaceId: source.spaceId, kind: 'spec' }]);
    writes.push({ where: 'Drift', what: `${linked.length} stories linked to their spec sections, so a later change to the spec is flagged on them` });
  }
  return { key: epicKey, writes };
}

// ---- the team pages ----

/** Where a project keeps its specs: its own space, under its specs page. */
const specPlace = (setup, key) => ({ spaceId: setup.spaces[key].id, parentId: setup.specPages?.[key] });
const teamPage = (setup, key) => {
  const id = setup.teamPages?.[key];
  if (!id) throw new Error(`The ${key} project has no team page.`);
  return id;
};

async function editPage(confluence, id, change, message) {
  const page = await confluence.page(id);
  await confluence.updatePage({ id, title: page.title, version: page.version, adf: change(page.adf), message });
}

export async function onboard({ jira, confluence, setup, company, person }) {
  const name = text(person?.name, 80, 'The name');
  if (company.people.some(p => p.id === slug(name))) throw new Error(`${name} is already on the roster.`);
  const team = company.teams.find(t => t.id === person.team);
  if (!team) throw new Error('Pick one of the teams on the roster.');
  const skills = {};
  for (const [k, v] of Object.entries(person.skills ?? {}).slice(0, 20)) {
    const n = Math.round(Number(v));
    if (/^[a-z0-9 .+#-]{1,30}$/i.test(k) && n >= 1 && n <= 5) skills[k.toLowerCase()] = n;
  }
  const p = { name, role: text(person.role || 'Engineer', 80, 'The role'), skills, capacity: Math.max(1, Math.min(60, Math.round(Number(person.capacity) || 12))), tz: String(person.tz || 'UTC').slice(0, 40), joined: company.now, active: true };
  await editPage(confluence, teamPage(setup, team.key), adf => addRow(adf, PEOPLE_HEAD, personRow(p, team.name)), `Workverse: ${name} joined ${team.name}`);
  const id = slug(name);
  const first = name.split(' ')[0];

  // a welcome page with the team's recent features and who to ask about each, under the team's specs
  const recent = company.epics.filter(e => e.team === team.id).sort((a, b) => a.start.localeCompare(b.start)).slice(-4);
  const who = pid => company.people.find(x => x.id === pid)?.name ?? 'the team lead';
  const html = `<p>Welcome to ${esc(team.name)}, ${esc(first)}. These are the team's most recent features, with the person to ask about each.</p>`
    + `<ul>${recent.map(e => `<li><p>${e.confluence.url ? `<a href="${esc(e.confluence.url)}">${esc(e.title)}</a>` : esc(e.title)} (${esc(e.key)}): ask ${esc(who(e.poc))}</p></li>`).join('')}</ul>`;
  let page = null;
  for (let n = 1; !page && n <= 10; n++) {
    const title = `Welcome to ${team.name}, ${name}${n === 1 ? '' : ` (${n})`}`;
    try { page = await confluence.createPage({ spaceId: setup.spaces[team.key].id, parentId: teamPage(setup, team.key), title, html }); } catch (e) {
      if (!(e.status === 400 && /title/i.test(e.reason ?? '') && /exist/i.test(e.reason ?? '')) || n === 10) throw e;
    }
  }

  // an onboarding checklist in the team's project, owned by the new person
  const types = setup.meta?.[team.key];
  const steps = ['Laptop, accounts and access to Jira, Confluence and the team repository', `Read the welcome page: ${page.title}`, ...recent.slice(-2).map(e => `Walk through ${e.title} with ${who(e.poc)}`), 'Pick up a first small ticket'];
  const { created: [task], errors } = await jira.createIssues([{
    project: { key: team.key }, issuetype: types ? { id: types.task.id } : { name: 'Task' }, summary: `Onboarding: ${name}`,
    description: doc(paragraph(`${first} joined ${team.name} on ${company.now}.`), bullets(steps)),
    labels: [ownerLabel(id)],
  }]);
  if (!task) throw new Error(`${name} is on the team page and has a welcome page, but Jira didn't create the onboarding task: ${errors.join('; ') || 'no reason given'}`);
  return { id, page: { title: page.title, url: page.url }, task };
}

export async function addLeave({ confluence, setup, company, leave }) {
  const p = company.people.find(x => x.id === leave?.person);
  if (!p) throw new Error("That person isn't on the roster.");
  const from = day(leave.from, 'From'), to = day(leave.to, 'To');
  if (to < from) throw new Error('The leave ends before it starts.');
  const why = String(leave.why ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Leave';
  await editPage(confluence, teamPage(setup, p.team), adf => addRow(adf, LEAVE_HEAD, leaveRow({ person: p.name, from, to, why })), `Workverse: leave for ${p.name}`);
  return { ok: true };
}

/**
 * Someone leaves: their open tickets and the features they led go to the people chosen, then the roster says they left.
 * @param {{ tickets: Record<string, string>, leads: Record<string, string> }} handover issue key -> person id
 */
export async function offboard({ jira, confluence, setup, company, personId, handover }) {
  const p = company.people.find(x => x.id === personId && x.active);
  if (!p) throw new Error("That person isn't on the roster, or has already left.");
  const stays = id => company.people.some(x => x.id === id && x.active && x.id !== personId);
  const theirs = new Set(company.open.filter(t => t.assignee === personId).map(t => t.id));
  const led = new Set(company.epics.filter(e => e.poc === personId).map(e => e.key));
  const moves = [
    ...Object.entries(handover?.tickets ?? {}).filter(([k, to]) => theirs.has(k) && stays(to)).map(([k, to]) => [k, ownerLabel(to), ownerLabel(personId)]),
    ...Object.entries(handover?.leads ?? {}).filter(([k, to]) => led.has(k) && stays(to)).map(([k, to]) => [k, leadLabel(to), leadLabel(personId)]),
  ];
  for (const [key, add, remove] of moves) await jira.setLabels(key, [add], [remove]);
  await editPage(confluence, teamPage(setup, p.team), adf => setCell(adf, PEOPLE_HEAD, p.name, 'Status', `Left ${company.now}`), `Workverse: ${p.name} left`);
  return { moved: moves.length };
}
