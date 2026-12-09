// The planner: a spec goes in, a staffed and scheduled plan comes out.
//   1. breakdown   spec text -> epics -> stories with skills, estimates and acceptance criteria
//   2. precedent   the closest past features, by shared vocabulary and components, with reasons
//   3. schedule    deterministic: pack stories into two-week sprints by capacity, leave and order
//   4. assign      score people on skill, load, availability and precedent experience; every pick has a reason
//   5. draft       a Confluence page in the precedent's structure
// Steps 1 and 5 are where a language model can raise quality (the Forge app may call one); this file is
// the dependable baseline that works on any spec with no model at all, so the plan never depends on luck.
import { addDays, personName } from './company.js';

const STOP = new Set('a an the and or of to in on for with by from as at is are be be will should must can we our user users it its this that these those into via per new add allow support make so all any each when then than also more less up out not no yes do does use using able need needs'.split(' '));
const words = s => s.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));

// which skills a piece of work needs, from the words used to describe it
const SKILL_WORDS = {
  react: 'ui ux frontend front-end page screen form button component react web dashboard modal layout widget',
  css: 'css styling responsive layout theme',
  design: 'design mockup figma wireframe copy visual',
  api: 'api endpoint rest graphql webhook backend service integration contract',
  node: 'backend server service node worker job queue',
  postgres: 'database db table migration schema sql postgres index query',
  payments: 'payment payments checkout card stripe refund invoice billing subscription wallet payout ledger',
  security: 'security auth authentication authorization permission encryption pci sso token secret fraud',
  devops: 'deploy deployment ci cd pipeline infrastructure terraform docker rollout',
  kubernetes: 'kubernetes k8s helm cluster container',
  observability: 'monitoring logging logs tracing alert alerts observability',
  ios: 'ios iphone ipad swift apple',
  android: 'android kotlin google',
  qa: 'test tests testing qa regression e2e quality',
  automation: 'automated automation e2e',
  accessibility: 'accessibility a11y screen reader wcag contrast voiceover',
  data: 'analytics data warehouse etl event events tracking metrics report reporting',
  ml: 'model ml recommendation ranking prediction scoring personalization',
  kafka: 'kafka stream streaming events queue consumer producer',
  experiments: 'experiment a/b ab test variant conversion',
  research: 'research interview survey usability',
};
const SKILL_INDEX = Object.entries(SKILL_WORDS).flatMap(([skill, ws]) => ws.split(' ').map(w => [w, skill]));

export function skillsFor(text) {
  const t = ` ${text.toLowerCase()} `;
  const hit = {};
  for (const [w, s] of SKILL_INDEX) if (t.includes(` ${w} `) || t.includes(` ${w}s `) || t.includes(` ${w},`) || t.includes(` ${w}.`)) hit[s] = (hit[s] ?? 0) + 1;
  const list = Object.entries(hit).sort((a, b) => b[1] - a[1]).map(([s]) => s);
  // the mobile platforms bring their own
  return list.length ? list.slice(0, 3) : ['node'];
}

function estimate(text, skills) {
  const n = words(text).length;
  let p = n < 6 ? 2 : n < 12 ? 3 : n < 20 ? 5 : 8;
  if (/migrat|integrat|security|sync|refactor|redesign|real-?time/i.test(text)) p = Math.min(8, p + 2);
  if (skills.includes('qa') || /copy|docs?|readme|text/i.test(text)) p = Math.max(1, p - 1);
  return [1, 2, 3, 5, 8].reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a));
}

const tidy = s => s.replace(/^[\s>*\-+•\d.)\]]+/, '').replace(/\s+/g, ' ').trim();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function storyTitle(line) {
  let s = tidy(line).replace(/[.;:]+$/, '');
  s = s.replace(/^(we|users?|the system|it)\s+(should|must|can|will|need to|needs to)\s+/i, '');
  s = s.replace(/^(should|must|need to|needs to)\s+/i, '').replace(/^(be able to|be allowed to)\s+/i, '');
  return cap(s.length > 90 ? s.slice(0, 87).replace(/\s+\S*$/, '') + '…' : s);
}
function acceptance(title, skills) {
  const out = [`${title.replace(/…$/, '')} works end to end in staging`];
  if (skills.some(s => ['react', 'ios', 'android', 'design', 'css'].includes(s))) out.push('Matches the design on desktop and mobile, with keyboard and screen-reader support');
  if (skills.some(s => ['api', 'node', 'postgres', 'payments', 'kafka'].includes(s))) out.push('Covered by unit and integration tests; errors are logged with a request id');
  if (skills.includes('security')) out.push('Reviewed against the security checklist');
  return out;
}

// spec text -> { title, summary, epics: [{ title, stories: [...] }] }
export function breakdown(spec) {
  const lines = spec.split(/\r?\n/).map(l => l.replace(/\t/g, ' ')).filter(l => l.trim());
  const title = tidy(lines[0] ?? 'New feature').replace(/^#+\s*/, '').replace(/^(spec|feature|prd)\s*[:\-]\s*/i, '') || 'New feature';
  const sections = [];
  let cur = null;
  const isHeading = l => /^#{1,6}\s/.test(l) || (/:$/.test(l.trim()) && l.trim().split(/\s+/).length <= 6) || (/^[A-Z][A-Za-z /&-]{2,40}$/.test(l.trim()) && !/[.!?]$/.test(l.trim()) && l.trim().split(/\s+/).length <= 5);
  const summary = [];
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    if (isHeading(l)) { cur = { title: cap(tidy(l.replace(/^#+\s*/, '').replace(/:$/, ''))), items: [] }; sections.push(cur); continue; }
    const bullet = /^\s*([-*+•]|\d+[.)])\s+/.test(raw);
    // prose paragraphs: each sentence with an action becomes a candidate item
    const parts = bullet ? [l] : l.split(/(?<=[.!?])\s+(?=[A-Z])/);
    for (const p of parts) {
      const w = words(p);
      if (w.length < 2) continue;
      if (!cur && !bullet && summary.length < 3) { summary.push(tidy(p)); if (!/\b(should|must|need|add|build|allow|support|let|create|show|send|store|track|migrate|integrate)\b/i.test(p)) continue; }
      if (/^(goal|goals|non-goals?|out of scope|background|context|why)\b/i.test(cur?.title ?? '')) { summary.push(tidy(p)); continue; }
      (cur ?? (cur = (sections.push({ title: 'Core', items: [] }), sections.at(-1)))).items.push(p);
    }
  }
  const usable = sections.filter(s => s.items.length);
  const groups = usable.length ? usable : [{ title: 'Core', items: [title] }];
  const epics = groups.map(g => ({
    title: g.title === 'Core' ? title : g.title,
    stories: g.items.slice(0, 12).map(item => {
      const t = storyTitle(item);
      const skills = skillsFor(`${item} ${g.title}`);
      return { title: t, skills, points: estimate(item, skills), acceptance: acceptance(t, skills) };
    }),
  }));
  // a plan nobody would ship without: tests and a staged rollout
  const all = epics.flatMap(e => e.stories);
  const mobile = all.some(s => s.skills.includes('ios') || s.skills.includes('android'));
  epics.push({
    title: 'Quality and rollout',
    stories: [
      { title: `End-to-end tests for ${title.toLowerCase()}`, skills: mobile ? ['qa', 'automation'] : ['qa', 'automation'], points: 3, acceptance: ['Happy path and the two riskiest failure paths are automated in CI'] },
      { title: 'Feature flag, staged rollout and dashboards', skills: ['devops', 'observability'], points: 2, acceptance: ['Rolled out to 5%, 50% and 100% with an alert on error rate'] },
    ],
  });
  return { title, summary: summary.slice(0, 2).join(' '), epics };
}

// past features most like this spec, best first
export function findPrecedents(company, spec, plan) {
  const mine = words(spec);
  const df = {};
  for (const e of company.epics) for (const w of new Set([...e.keywords, ...words(e.title)])) df[w] = (df[w] ?? 0) + 1;
  const N = company.epics.length;
  const skillsNeeded = new Set(plan.epics.flatMap(e => e.stories.flatMap(s => s.skills)));
  return company.epics.filter(e => e.outcome !== 'abandoned' || true).map(e => {
    const vocab = new Set([...e.keywords, ...words(e.title), ...e.components.flatMap(words)]);
    const shared = [...new Set(mine.filter(w => vocab.has(w) || vocab.has(w.replace(/s$/, ''))))];
    const score = shared.reduce((a, w) => a + Math.log(1 + N / (df[w] ?? df[w.replace(/s$/, '')] ?? 1)), 0)
      + (e.outcome === 'on-time' ? 0.4 : 0) + 0.15 * [...skillsNeeded].filter(s => e.keywords.includes(s)).length;
    return { epic: e, score, shared };
  }).filter(x => x.shared.length).sort((a, b) => b.score - a.score).slice(0, 3).map(({ epic, score, shared }) => ({
    id: epic.id, title: epic.title, score: +score.toFixed(2), shared: shared.slice(0, 6),
    why: `Shares ${shared.slice(0, 4).map(w => `“${w}”`).join(', ')}${epic.components.length ? ` and the ${epic.components[0]} component` : ''}`,
  }));
}

const overlaps = (a1, a2, b1, b2) => a1 <= b2 && b1 <= a2;
function daysOff(p, from, to) {
  let n = 0;
  for (const l of p.leave) {
    const s = l.from > from ? l.from : from, e = l.to < to ? l.to : to;
    if (s <= e) n += Math.round((Date.parse(e) - Date.parse(s)) / 864e5) + 1;
  }
  return Math.min(10, Math.round(n * 5 / 7)); // working days in a two-week sprint
}

// two-week sprints starting the next Monday
export function sprints(start, n = 4) {
  const d = new Date(start); const add = (8 - d.getUTCDay()) % 7 || 7;
  const first = addDays(start, add);
  return Array.from({ length: n }, (_, i) => ({ name: `Sprint ${i + 1}`, from: addDays(first, i * 14), to: addDays(first, i * 14 + 11) }));
}

export function scorePerson(p, story, ctx) {
  const skill = story.skills.reduce((a, s, i) => a + (p.skills[s] ?? 0) * (i === 0 ? 1.5 : 1), 0);
  const free = ctx.left(p) / Math.max(1, p.capacity);
  const precedent = ctx.precedentPeople.has(p.id) ? 1.5 : 0;
  const team = ctx.team && p.team === ctx.team ? 0.8 : 0;
  return skill * 2 + free * 3 + precedent + team - (/manager/i.test(p.role) ? 4 : 0);
}

export function plan(company, spec, opts = {}) {
  const b = breakdown(spec);
  const precedents = findPrecedents(company, spec, b);
  const top = company.epics.find(e => e.id === precedents[0]?.id);
  const people = company.people.filter(p => p.active);
  const sp = sprints(opts.start ?? company.now, 4);
  // load already committed this sprint from open tickets
  const openLoad = {};
  for (const t of company.open) openLoad[t.assignee] = (openLoad[t.assignee] ?? 0) + t.points;
  const used = sp.map(() => ({}));
  const capFor = (p, i) => Math.max(0, Math.round(p.capacity * (1 - daysOff(p, sp[i].from, sp[i].to) / 10)) - (i === 0 ? Math.round((openLoad[p.id] ?? 0) * 0.5) : 0));
  const precedentPeople = new Set(top?.members ?? []);
  const warnings = [];
  const items = [];
  let k = 0;
  for (const [ei, e] of b.epics.entries()) {
    for (const s of e.stories) {
      k++;
      let placed = null;
      for (let i = 0; i < sp.length && !placed; i++) {
        const ctx = { left: p => capFor(p, i) - (used[i][p.id] ?? 0), precedentPeople, team: top?.team };
        const ranked = people.map(p => ({ p, sc: scorePerson(p, s, ctx), left: ctx.left(p) })).sort((a, b) => b.sc - a.sc);
        const best = ranked[0];
        const fit = ranked.find(r => r.left >= s.points && (r.p.skills[s.skills[0]] ?? 0) >= 2) ?? ranked.find(r => r.left >= s.points);
        if (!fit) continue;
        // the strongest person for this skill was passed over: say why (leave first, then a full sprint)
        const expert = people.filter(p => (p.skills[s.skills[0]] ?? 0) >= 4 && !/manager/i.test(p.role))
          .sort((a, b) => (b.skills[s.skills[0]] ?? 0) - (a.skills[s.skills[0]] ?? 0) || (precedentPeople.has(b.id) ? 1 : 0) - (precedentPeople.has(a.id) ? 1 : 0))[0];
        let note = null;
        if (expert && expert.id !== fit.p.id) {
          const off = expert.leave.find(l => overlaps(l.from, l.to, sp[i].from, sp[i].to));
          const room = ctx.left(expert);
          if (off && room <= 0 && !used[i][expert.id]) note = `${expert.name} knows ${s.skills[0]} best but is on ${off.why.toLowerCase()} ${fmt(off.from)}–${fmt(off.to)}`;
          else if (off && room < s.points) note = `${expert.name} knows ${s.skills[0]} best but has no room left in ${sp[i].name} because of ${off.why.toLowerCase()} (${fmt(off.from)}–${fmt(off.to)})`;
          else if (room < s.points) note = `${expert.name} knows ${s.skills[0]} best but is fully booked in ${sp[i].name}`;
        }
        used[i][fit.p.id] = (used[i][fit.p.id] ?? 0) + s.points;
        const lvl = fit.p.skills[s.skills[0]] ?? 0;
        const loadPct = Math.round(100 * (used[i][fit.p.id] + (i === 0 ? (openLoad[fit.p.id] ?? 0) * 0.5 : 0)) / fit.p.capacity);
        const bits = [];
        if (lvl) bits.push(`${s.skills[0]} ${lvl}/5`);
        if (precedentPeople.has(fit.p.id) && top) bits.push(`worked on ${top.title}`);
        bits.push(`${Math.min(100, loadPct)}% booked in ${sp[i].name}`);
        placed = { sprint: i, assignee: fit.p.id, reason: bits.join(' · '), note };
        if (note) warnings.push({ story: s.title, text: `${note}, so this goes to ${fit.p.name}${i > 0 ? ` in ${sp[i].name}` : ''}.` });
      }
      items.push({ id: `S${k}`, epic: ei, ...s, ...(placed ?? { sprint: null, assignee: null, reason: 'No one has room in the next four sprints' }) });
    }
  }
  const poc = top ? company.people.find(p => p.id === top.poc) : null;
  return {
    title: b.title, summary: b.summary, spec,
    epics: b.epics.map((e, i) => ({ title: e.title, points: items.filter(x => x.epic === i).reduce((a, x) => a + x.points, 0) })),
    items, sprints: sp.map((s, i) => ({ ...s, points: items.filter(x => x.sprint === i).reduce((a, x) => a + x.points, 0) })).filter(s => s.points),
    precedents, poc: poc && { id: poc.id, name: poc.name, active: poc.active },
    warnings: dedupe(warnings),
    confluence: draftPage(company, b, top, items, sp),
  };
}

const fmt = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dedupe = ws => ws.filter((w, i) => ws.findIndex(x => x.text.split(',')[0] === w.text.split(',')[0]) === i);

// a Confluence page laid out like the precedent's spec, filled with this feature
export function draftPage(company, b, top, items, sp) {
  const headings = top?.confluence.headings ?? ['Overview', 'Scope', 'Team', 'Timeline', 'Risks'];
  const people = [...new Set(items.map(x => x.assignee).filter(Boolean))].map(id => personName(company, id));
  const fill = h => {
    const k = h.toLowerCase();
    if (/overview|hypothesis/.test(k)) return b.summary || `${b.title}.`;
    if (/goal/.test(k)) return b.epics.slice(0, -1).map(e => e.title).join('; ');
    if (/flow|screen|scope|ui|design|mechanic/.test(k)) return items.filter(x => ['react', 'css', 'design', 'ios', 'android'].some(t => x.skills.includes(t))).slice(0, 5).map(s => `• ${s.title}`).join('\n');
    if (/api|data model|engine|sync|architecture|model|integration/.test(k)) return items.filter(x => ['api', 'node', 'postgres', 'kafka', 'data'].includes(x.skills[0]) || (x.skills[0] === 'payments' && x.skills.includes('api'))).slice(0, 4).map(s => `• ${s.title}`).join('\n') || 'To be filled in by the tech lead.';
    if (/rollout|cutover|migration/.test(k)) return `Behind a feature flag. ${sp.filter((_, i) => items.some(x => x.sprint === i)).map(s => `${s.name} (${fmt(s.from)}–${fmt(s.to)})`).join(', ')}.`;
    if (/risk|open question/.test(k)) return `Carried over from ${top?.title ?? 'past work'}: watch the riskiest integration first and keep the rollback path tested.`;
    if (/team|ios|android|qa/.test(k)) return `${people.join(', ')}${top ? `. Point of contact from ${top.title}: ${personName(company, top.poc)}` : ''}.`;
    if (/security/.test(k)) return 'Security review booked before the 50% rollout.';
    return 'To be filled in.';
  };
  return {
    title: `${b.title}: technical spec`,
    basedOn: top ? { title: top.confluence.title, epic: top.id } : null,
    sections: headings.map(h => ({ heading: h, body: fill(h) })),
  };
}

// someone leaves: propose who takes each of their open tickets, using the same scorer
export function offboard(company, personId) {
  const leaving = company.people.find(p => p.id === personId);
  const rest = company.people.filter(p => p.active && p.id !== personId);
  const load = {};
  for (const t of company.open) load[t.assignee] = (load[t.assignee] ?? 0) + t.points;
  const epicsLed = company.epics.filter(e => e.poc === personId);
  return {
    person: leaving,
    tickets: company.open.filter(t => t.assignee === personId).map(t => {
      const e = company.epics.find(x => x.id === t.epic);
      const story = { skills: skillsFor(`${t.title} ${e?.keywords.join(' ') ?? ''}`), points: t.points };
      const ctx = { left: p => p.capacity - (load[p.id] ?? 0), precedentPeople: new Set(e?.members ?? []), team: e?.team };
      const best = rest.map(p => ({ p, sc: scorePerson(p, story, ctx) })).sort((a, b) => b.sc - a.sc)[0];
      load[best.p.id] = (load[best.p.id] ?? 0) + t.points;
      return { ...t, to: best.p.id, reason: `${story.skills[0]} ${best.p.skills[story.skills[0]] ?? 0}/5${e?.members.includes(best.p.id) ? ` · already on ${e.title}` : ''}` };
    }),
    pointOfContactFor: epicsLed.map(e => {
      const next = e.members.filter(m => m !== personId).map(id => rest.find(p => p.id === id)).filter(Boolean)[0];
      return { epic: e.id, title: e.title, to: next?.id ?? null };
    }),
  };
}

export function workload(company) {
  const load = {};
  for (const t of company.open) load[t.assignee] = (load[t.assignee] ?? 0) + t.points;
  return load;
}

// Who knows a skill, best first: used by the roster search. Matches skill names, roles and names.
export function searchPeople(company, query) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const words = q.split(/[\s,]+/).filter(Boolean);
  const scored = company.people.filter(p => p.active).map(p => {
    let score = 0;
    for (const w of words) {
      for (const [k, v] of Object.entries(p.skills)) if (k.includes(w)) score += v;
      if (p.role.toLowerCase().includes(w)) score += 1;
      if (p.name.toLowerCase().includes(w)) score += 6;
    }
    return { id: p.id, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  return new Map(scored.map((x, i) => [x.id, { rank: i + 1, score: x.score }]));
}

// How likely is this plan to slip? Plain rules, each with the reason shown to the person.
export function risk(company, plan, items = plan.items) {
  const reasons = [];
  let score = 0;
  const add = (pts, text) => { score += pts; reasons.push({ pts, text }); };
  const total = items.reduce((a, i) => a + i.points, 0) || 1;

  const prec = company.epics.find(e => e.id === plan.precedents?.[0]?.id);
  if (prec?.outcome === 'late') add(20, `The closest past feature, ${prec.key} ${prec.title}, shipped late.`);
  if (prec?.outcome === 'abandoned') add(30, `The closest past feature, ${prec.key} ${prec.title}, was abandoned.`);
  if (!prec) add(10, 'Nothing like this has been built here before.');

  const by = {};
  for (const i of items) if (i.assignee) by[i.assignee] = (by[i.assignee] ?? 0) + i.points;
  const [topId, topPts] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] ?? [];
  if (topPts / total > 0.4 && items.length > 3) {
    const who = company.people.find(p => p.id === topId)?.name ?? 'One person';
    add(15, `${who} carries ${Math.round((100 * topPts) / total)}% of the points.`);
  }

  const big = items.filter(i => i.points >= 8);
  if (big.length) add(8 * big.length, `${big.length} stor${big.length === 1 ? 'y is' : 'ies are'} 8 points or more; consider splitting.`);

  const unassigned = items.filter(i => !i.assignee).length;
  if (unassigned) add(10 * unassigned, `${unassigned} stor${unassigned === 1 ? 'y has' : 'ies have'} nobody free to take it.`);

  if (plan.warnings?.length) add(5 * plan.warnings.length, `${plan.warnings.length} availability warning${plan.warnings.length === 1 ? '' : 's'}.`);

  const holidays = (plan.sprints ?? []).some(s => s.from <= '2026-12-31' && s.to >= '2026-12-24');
  if (holidays) add(10, 'A sprint runs over the end-of-year holidays.');

  score = Math.min(100, score);
  const level = score >= 50 ? 'high' : score >= 25 ? 'medium' : 'low';
  return { score, level, reasons };
}
