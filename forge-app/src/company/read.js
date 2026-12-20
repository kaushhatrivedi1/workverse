// Reads the company back from Jira and Confluence, in the shape the Plan, People and City pages already use
// (the same shape as the local demo's brain/company.js). Nothing here comes from the seed: people and leave come from
// each project's team page in Confluence, and the features, stories and open work from the Jira project that page
// names. Calls run as the person viewing: an admin sees every project of the client, others only the ones they may open.
import { ABANDONED, DEMO_LABEL, PLAN_LABEL, WONT_DO, slug } from './seed.js';
import { LEAVE_HEAD, PEOPLE_HEAD, TEAM_HEAD, findTable, headingsOf, parseSkills } from './pages.js';
import { adfBlocks } from '../drift/adf.js';
import { readEpicText } from './text.js';

const SPECIAL = /^(owner|lead|area)-/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const day = 864e5;
const isoDay = t => new Date(t).toISOString().slice(0, 10);
// a link typed into a description opens from our pages only if it stays on this site
const onSite = (url, base) => (base && url?.startsWith(`${base}/`) ? url : null);
const quote = k => `"${String(k).replace(/["\\]/g, '')}"`;

/**
 * The team pages, one per project, to teams and people. A person may have a Jira account, given by account id or
 * display name. A page whose tables were removed is an error; a page the viewer can't open isn't passed in at all.
 */
export function readRoster(teamPages) {
  const read = teamPages.map(adf => ({ teams: findTable(adf, TEAM_HEAD), people: findTable(adf, PEOPLE_HEAD), leave: findTable(adf, LEAVE_HEAD) ?? [] }));
  if (read.some(x => !x.teams || !x.people)) throw new Error('A team page needs its Project and People tables. Was it edited?');
  const teams = read.flatMap(x => x.teams).filter(r => r['Jira project']).map(r => ({ id: r['Jira project'].toUpperCase(), name: r.Team, key: r['Jira project'].toUpperCase(), repo: r['GitHub repository'] || null, color: /^#[0-9a-f]{3,8}$/i.test(r.Colour) ? r.Colour : '#8fd3ff' }));
  const teamId = name => teams.find(t => t.name.toLowerCase() === name.toLowerCase() || t.key === name.toUpperCase())?.id ?? null;
  const leaveRows = read.flatMap(x => x.leave);
  const people = read.flatMap(x => x.people).filter(r => r.Name).map(r => {
    const left = /^left/i.test(r.Status);
    return {
      id: slug(r.Name), name: r.Name, role: r.Role || 'Team member', team: teamId(r.Team), skills: parseSkills(r.Skills),
      capacity: Number(r['Capacity (points per sprint)']) || 12, tz: r['Time zone'] || 'UTC', joined: r.Joined || null,
      active: !left, ...(left ? { left: r.Status.replace(/^left\s*/i, '') || null } : {}),
      jiraUser: r['Jira user'] || null,
      leave: leaveRows.filter(l => l.Person.toLowerCase() === r.Name.toLowerCase() && DATE.test(l.From) && DATE.test(l.To)).map(l => ({ from: l.From, to: l.To, why: l.Reason })),
    };
  });
  return { teams, people };
}

const outcomeOf = ({ done, abandoned, end, due }) => {
  if (abandoned) return 'abandoned';
  if (!done) return 'in-progress';
  return due && end && end > due ? 'late' : 'on-time';
};

/**
 * @param {{ jira: object, confluence: object, setup: object, today?: string }} ctx
 */
export async function readCompany({ jira, confluence, setup, today = isoDay(Date.now()) }) {
  const teamPages = Object.values(setup.teamPages ?? {});
  const opened = await confluence.pages(teamPages);
  if (!opened.length) throw new Error("Can't open any of the team pages. They may have been deleted, or you may not have access to them.");
  const roster = readRoster(opened.map(p => p.adf));
  if (!roster.teams.length) throw new Error('The team pages name no Jira project.');
  // a project counts only for someone who can open it in Jira as well: Jira refuses a whole search that names one they can't
  const inJira = await Promise.all(roster.teams.map(t => jira.project(t.key)));
  const teams = roster.teams.filter((_, i) => inJira[i]);
  if (!teams.length) throw new Error("You don't have access to any of this client's Jira projects. Ask a Jira admin to add you to one.");
  const projects = teams.map(t => t.key);
  const people = roster.people.filter(p => teams.some(t => t.id === p.team));

  // who a ticket belongs to: the assignee when the roster knows them, otherwise the owner label the demo uses
  const byAccount = new Map(people.filter(p => p.jiraUser).map(p => [p.jiraUser.toLowerCase(), p.id]));
  const known = new Set(people.map(p => p.id));
  const personOf = (labels, prefix, assignee) => {
    const a = assignee && (byAccount.get(assignee.accountId?.toLowerCase()) ?? byAccount.get(assignee.displayName?.toLowerCase()));
    if (a) return a;
    const l = labels.find(x => x.startsWith(`${prefix}-`) && known.has(x.slice(prefix.length + 1)));
    return l ? l.slice(prefix.length + 1) : null;
  };

  const fieldIds = Object.values(setup.fields ?? {}).flatMap(f => [f.start, f.points]).filter(Boolean);
  const issues = await jira.search(`project in (${projects.map(quote).join(', ')}) ORDER BY key ASC`,
    ['summary', 'description', 'labels', 'status', 'duedate', 'resolutiondate', 'created', 'issuelinks', 'issuetype', 'parent', 'project', 'assignee', ...new Set(fieldIds)]);
  const fieldsFor = key => setup.fields?.[key] ?? {};
  const pointsOf = i => Number(i.fields[fieldsFor(i.fields.project.key).points]) || 0;
  const isDone = i => i.fields.status?.statusCategory?.key === 'done';
  const wasBuilt = i => isDone(i) && !i.fields.labels.includes(WONT_DO); // closed without being built
  const isEpic = i => (i.fields.issuetype?.hierarchyLevel ?? 0) === 1 || /^epic$/i.test(i.fields.issuetype?.name ?? '');
  const epicsRaw = issues.filter(isEpic);
  const children = new Map();
  for (const i of issues) if (!isEpic(i) && i.fields.parent?.key) (children.get(i.fields.parent.key) ?? children.set(i.fields.parent.key, []).get(i.fields.parent.key)).push(i);

  // each epic's spec page, read in one go for its headings
  const texts = new Map(epicsRaw.map(e => [e.key, readEpicText(e.fields.description)]));
  const pageIds = [...new Set([...texts.values()].map(t => t.specPageId).filter(Boolean))];
  const specPages = new Map((pageIds.length ? await confluence.pages(pageIds) : []).map(p => [p.id, p]));

  const epics = epicsRaw.map(e => {
    const f = e.fields;
    const t = texts.get(e.key);
    const kids = children.get(e.key) ?? [];
    const done = isDone(e);
    const start = f[fieldsFor(f.project.key).start] ?? t.start ?? isoDay(f.created);
    const end = done ? t.end ?? (f.resolutiondate ? isoDay(f.resolutiondate) : today) : null;
    const due = f.duedate ?? isoDay(Date.parse(start) + 42 * day);
    const lead = personOf(f.labels, 'lead', f.assignee);
    const owners = kids.map(k => personOf(k.fields.labels, 'owner', k.fields.assignee)).filter(Boolean);
    const members = [...new Set([lead, ...owners].filter(Boolean))];
    const team = teams.find(x => x.key === f.project.key);
    const page = t.specPageId ? specPages.get(String(t.specPageId)) : null;
    return {
      id: e.key, key: e.key, title: f.summary, team: team?.id ?? f.project.key,
      components: f.labels.filter(l => l.startsWith('area-')).map(l => l.slice(5)),
      keywords: f.labels.filter(l => !SPECIAL.test(l) && ![DEMO_LABEL, PLAN_LABEL, ABANDONED].includes(l)).map(l => l.toLowerCase()),
      poc: lead ?? members[0] ?? null, members,
      start, due, end, outcome: outcomeOf({ done, abandoned: f.labels.includes(ABANDONED), end, due }),
      stories: kids.length, done: kids.filter(wasBuilt).length, points: kids.reduce((a, k) => a + pointsOf(k), 0),
      github: { repo: t.repo ?? team?.repo ?? null, issue: t.issue, title: `Release branch for ${e.key} ${f.summary}`, url: null },
      branch: t.branch ?? `release/${e.key.toLowerCase()}`, prs: t.prs ?? 0,
      confluence: { pageId: t.specPageId, space: setup.spaces?.[f.project.key]?.key ?? '', title: page?.title ?? null, headings: page?.adf ? headingsOf(page.adf) : [], url: page?.url ?? onSite(t.specUrl, setup.baseUrl) },
      dependsOn: (f.issuelinks ?? []).filter(l => l.type?.name === 'Blocks' && l.inwardIssue).map(l => l.inwardIssue.key),
      url: setup.baseUrl ? `${setup.baseUrl}/browse/${e.key}` : null,
      planned: f.labels.includes(PLAN_LABEL),
      spec: t.specText,
    };
  });
  // a dependency outside these projects has no building to point at
  const keys = new Set(epics.map(e => e.key));
  for (const e of epics) e.dependsOn = e.dependsOn.filter(k => keys.has(k));

  // open work with an owner: what the planner counts as load, and what someone leaving hands over
  const open = issues.filter(i => !isEpic(i) && !isDone(i)).map(i => ({
    id: i.key, epic: i.fields.parent?.key ?? null, title: i.fields.summary, assignee: personOf(i.fields.labels, 'owner', i.fields.assignee), points: pointsOf(i),
  })).filter(t => t.assignee);

  const plans = epics.filter(e => e.planned).map(e => {
    const raw = epicsRaw.find(x => x.key === e.key);
    return { key: e.key, title: e.title, at: raw.fields.created, writes: texts.get(e.key).writes ?? 0, spec: e.spec ?? '', points: e.points, people: e.members.length };
  });

  return {
    name: setup.name, now: today, teams, people, epics, open, plans,
    source: {
      kind: 'jira', baseUrl: setup.baseUrl ?? null,
      teamPages: Object.fromEntries(Object.entries(setup.teamPages ?? {}).map(([k, id]) => [k, opened.find(p => p.id === String(id))?.url ?? null]).filter(([, url]) => url)),
    },
  };
}

/**
 * Adds Drift's open gaps to the open tickets, so the City and People can show which work has drifted. Only tickets this
 * person can already see are marked, so nothing about other projects leaks through a count. `unfinished` lists the
 * projects Drift is still checking for the first time: their counts would be too low, so they say that instead.
 */
export function withGaps(company, findings, unfinished = []) {
  const count = new Map();
  const early = new Set(unfinished);
  for (const f of findings) if (!early.has(f.issueKey.slice(0, f.issueKey.lastIndexOf('-')))) count.set(f.issueKey, (count.get(f.issueKey) ?? 0) + 1);
  return { ...company, teams: company.teams.map(t => (early.has(t.key) ? { ...t, checking: true } : t)), open: company.open.map(t => (count.has(t.id) ? { ...t, gaps: count.get(t.id) } : t)) };
}

/** Spec pages under a project's specs page that no epic links to yet: agreed work nobody has planned. */
export async function waitingSpecs({ confluence, setup, company }) {
  const keys = company.teams.map(t => t.key).filter(k => setup.spaces?.[k] && setup.specPages?.[k]);
  if (!keys.length) return [];
  const planned = new Set(company.epics.map(e => String(e.confluence.pageId)));
  const pages = await confluence.pagesIn(keys.map(k => setup.spaces[k].id));
  return pages.flatMap(p => {
    const team = keys.find(k => String(setup.specPages[k]) === String(p.parentId));
    return team && !planned.has(String(p.id)) ? [{ id: p.id, title: p.title, url: p.url, team }] : [];
  });
}

/** A spec page as the plain text the planner reads: the title, what comes first as prose, then headings and their points. */
export function specText(page) {
  let inSection = false;
  const lines = adfBlocks(page.adf).map(b => {
    if ('heading' in b) { inSection = true; return `\n## ${b.heading}`; }
    return inSection ? `- ${b.line}` : b.line;
  });
  return [page.title.replace(/\s*:\s*(technical )?spec(ification)?( \(\d+\))?$/i, ''), '', ...lines].join('\n');
}
