// What "Load the demo" writes to Jira and Confluence: our client Harbourline and its four projects (client.js), as
// things to create. Every project gets its own Jira project and Confluence space, its own people, leave and team page,
// a year of finished features, and the release under way with its spec, API file, meeting notes and tickets.
// After loading, Workverse and Drift read all of it back from Jira and Confluence (read.js), never from this file.
import { CLIENT, HISTORY, HISTORY_DEPS, LEAVE, NOW, PEOPLE, PROJECTS, RELEASES, RELEASE_DEPS, UPCOMING } from './client.js';

export const DEMO_LABEL = 'workverse-demo';
export const PLAN_LABEL = 'workverse-plan';
export const ABANDONED = 'abandoned';
export const WONT_DO = 'wont-do'; // a story of an abandoned feature, closed without being built

export const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// labels Jira accepts: no spaces, and kept short
export const ownerLabel = personId => `owner-${personId}`;
export const leadLabel = personId => `lead-${personId}`;
export const areaLabel = component => `area-${slug(component)}`;

// the pieces a finished feature was built in
const PARTS = ['API work', 'UI work', 'Tests', 'Migration step', 'Review fixes', 'Docs', 'Design review', 'Edge cases', 'Performance pass', 'Monitoring', 'Accessibility pass', 'Rollout'];
const partName = (title, k) => `${title}: ${PARTS[k % PARTS.length]}${k >= PARTS.length ? ` (${Math.floor(k / PARTS.length) + 1})` : ''}`;

// split a total into n whole numbers that add back up to it
const spread = (total, n) => Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));

const day = 864e5;
const iso = t => new Date(t).toISOString().slice(0, 10);
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** One sentence per spec heading, so each spec page reads like a real one. */
export function sectionText(heading, feature, team) {
  const kw = feature.keywords;
  const list = xs => xs.slice(0, -1).join(', ') + (xs.length > 1 ? ` and ${xs.at(-1)}` : xs[0] ?? '');
  const h = heading.toLowerCase();
  if (/overview/.test(h)) return `${feature.title} is the ${team.name} team's work on ${list(kw.slice(0, 3))}. This page is the agreed scope; the epic in Jira tracks delivery.`;
  if (/goal/.test(h)) return `Goal: ship ${feature.title.toLowerCase()} for every customer on ${list(feature.components)}. Not a goal: changes outside ${list(feature.components)}.`;
  if (/risk/.test(h)) return `The main risks are ${kw[0]} and ${kw[1] ?? kw[0]} changes landing late, and the hand-off to the teams that depend on this work.`;
  if (/open question/.test(h)) return `Which ${kw[2] ?? kw[0]} cases need sign-off before launch, and who gives it?`;
  if (/rollout|flag/.test(h)) return 'Behind a feature flag, rolled out to 5%, 50% and 100% of customers, with an alert on the error rate at each step.';
  if (/migration|wave/.test(h)) return 'Moved over in small waves, each with a tested way back, so no step is bigger than one afternoon to undo.';
  if (/security|control|evidence|pci/.test(h)) return `Reviewed against the security checklist, with particular care for ${list(kw.slice(0, 2))}.`;
  if (/api|endpoint|contract/.test(h)) return `New and changed endpoints for ${list(kw.slice(0, 2))}, versioned so existing clients keep working.`;
  if (/data|model|schema|signal|topic/.test(h)) return `What is stored and sent for ${list(kw.slice(0, 3))}, and who owns each field.`;
  if (/ui|flow|screen|design/.test(h)) return `The screens and steps a customer goes through, with the empty, loading and error states for each.`;
  if (/runbook|alert|dashboard|monitor/.test(h)) return `What on-call watches, what pages them and what they do first.`;
  return `${heading} for ${feature.title.toLowerCase()}: ${list(kw.slice(0, 3))}.`;
}


export const featureId = (project, title) => `${project}:${slug(title)}`;

/** The finished features of the past year, spread over it so the City grows district by district. */
function history(people, teams) {
  const r = rng(2026);
  const now = Date.parse(NOW);
  const from = now - 365 * day;
  let issue = 210;
  return HISTORY.map(([project, title, components, keywords, headings], i) => {
    const team = teams.find(t => t.project === project);
    const crew = people.filter(x => x.team === project);
    const engineers = crew.filter(x => !/manager|designer/i.test(x.role));
    const start = from + ((i * 11 + Math.floor(r() * 18)) % 290) * day;
    const due = start + (3 + Math.floor(r() * 9)) * 7 * day;
    const abandoned = r() < 0.07;
    const slip = r() < 0.27 ? (7 + Math.floor(r() * 21)) * day : -Math.floor(r() * 5) * day;
    const end = Math.min(due + slip, now - (3 + Math.floor(r() * 10)) * day); // everything here is finished
    const count = 6 + Math.floor(r() * 12);
    const done = abandoned ? Math.max(2, Math.floor(count * 0.4)) : count;
    const lead = engineers[Math.floor(r() * engineers.length)];
    const crewOn = [lead, ...crew.filter(x => x !== lead && r() < 0.65)];
    const points = spread(count * (2 + Math.floor(r() * 3)), count);
    issue += 3 + Math.floor(r() * 40);
    const kw = keywords.split(' ');
    const feature = {
      id: featureId(project, title), title, team: project, components, keywords: kw, lead: lead.id,
      start: iso(start), due: iso(due), end: iso(end), outcome: abandoned ? 'abandoned' : end > due ? 'late' : 'on-time',
      github: { repo: team.repo, issue, prs: 3 + Math.floor(r() * 12), branch: `release/${slug(title)}` },
      dependsOn: HISTORY_DEPS.filter(([waited]) => waited === title).map(([, on]) => featureId(HISTORY.find(x => x[1] === on)[0], on)),
      stories: Array.from({ length: count }, (_, k) => ({ title: partName(title, k), owner: crewOn[k % crewOn.length].id, points: points[k], status: k < done ? 'done' : 'wontdo' })),
      release: null,
    };
    feature.spec = { title: `${title}: technical spec`, sections: headings.map(h => ({ heading: h, text: sectionText(h, feature, team) })) };
    return feature;
  });
}

/** The release each project is working on now: the part Drift checks. */
function releases(teams) {
  let issue = 1400;
  return teams.map(team => {
    const rel = RELEASES[team.project];
    issue += 17;
    return {
      id: releaseId(team.project), title: rel.title, team: team.project, components: rel.components, keywords: rel.keywords, lead: slug(rel.lead),
      start: rel.start, due: rel.due, end: null, outcome: 'in-progress',
      github: { repo: team.repo, issue, prs: rel.setup.length, branch: `release/${slug(rel.title)}` },
      spec: { title: rel.spec.title, blocks: rel.spec.blocks },
      dependsOn: RELEASE_DEPS.filter(([waits]) => waits === team.project).map(([, on]) => releaseId(on)),
      stories: [
        ...rel.setup.map(([title, owner, points]) => ({ title, owner: slug(owner), points, status: 'done' })),
        ...rel.tickets.map(t => ({ title: t.summary, owner: slug(t.owner), points: t.points, status: t.status, ticket: t })),
      ],
      release: { file: rel.file, meeting: rel.meeting, expected: rel.expected },
    };
  });
}

const releaseId = project => `${project}:release`;

/**
 * The demo as things to create.
 * @returns {{ name: string, now: string, teams: object[], people: object[], features: object[], upcoming: object }} upcoming: a spec per project that has no epic yet
 */
export function seedCompany() {
  const teams = PROJECTS.map(x => ({ id: x.key, project: x.key, key: x.key, name: x.name, space: x.space, repo: x.repo, color: x.color, about: x.about }));
  const people = PEOPLE.map(([name, role, team, skills, capacity, tz, joined]) => ({
    id: slug(name), name, role, team, skills, capacity, tz, joined, active: true,
    leave: (LEAVE[name] ?? []).map(([from, to, why]) => ({ from, to, why })),
  }));
  return { name: CLIENT, now: NOW, teams, people, features: [...history(people, teams), ...releases(teams)], upcoming: UPCOMING };
}
