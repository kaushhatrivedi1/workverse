import test from 'node:test';
import assert from 'node:assert/strict';
import { plan as makePlan, offboard as proposeHandover } from '../brain/planner.js';
import { memoryBackend } from '../drift/memory-backend.js';
import { createStore } from '../drift/store.js';
import { checkPages } from '../drift/watch.js';
import { RELEASES, UPCOMING } from './client.js';
import { fakeSite } from './fake-site.js';
import { loadCompany, SETUP_KEY } from './load.js';
import { PEOPLE_HEAD, addRow, findTable, parseSkills, setCell, tablesOf } from './pages.js';
import { readCompany, specText, waitingSpecs } from './read.js';
import { seedCompany, slug } from './seed.js';
import { readEpicText } from './text.js';
import { addLeave, approvePlan, offboard, onboard, planIssues } from './write.js';

const TODAY = '2026-12-09';

async function loaded({ budgetMs = 60_000, site = fakeSite() } = {}) {
  const backend = memoryBackend();
  const store = createStore(memoryBackend());
  const started = [];
  const drift = { store, startCheck: async records => { started.push(records); } };
  let r, calls = 0;
  do { r = await loadCompany({ ...site, backend, drift, accountId: 'acc-1', budgetMs }); calls++; } while (!r.complete && calls < 800);
  const setup = await backend.get(SETUP_KEY);
  return { site, backend, setup, calls, last: r, store, started };
}
const read = ({ site, setup }) => readCompany({ ...site, setup, today: TODAY });
const isOpen = s => s.status !== 'done' && s.status !== 'wontdo';

test('the client has four projects, each with its own people, release, spec, API file or API it uses, and meeting', () => {
  const s = seedCompany();
  assert.deepEqual(s.teams.map(t => t.project), ['PAY', 'TXN', 'MOB', 'PLAT']);
  const seen = new Map();
  for (const p of s.people) { assert.ok(!seen.has(p.name), `${p.name} is on one project only`); seen.set(p.name, p.team); }
  for (const t of s.teams) {
    const mine = s.features.filter(f => f.team === t.project);
    const rel = mine.find(f => f.release);
    assert.ok(rel && mine.length > 5, `${t.name} has a release and a history`);
    assert.ok(rel.release.file || rel.stories.some(x => x.ticket?.also), `${t.name} has an API file, or uses another project's`);
    for (const f of mine) for (const x of f.stories) if (x.owner) assert.equal(seen.get(s.people.find(p => p.id === x.owner).name), t.project, `${x.title} belongs to ${t.name}'s people`);
    // every planted gap quotes text that is really there, so a person can check it
    const textOf = r => [...r.spec.blocks, ...r.meeting.blocks].flatMap(b => b.h ?? b.p ?? b.ul ?? b.tasks).join('\n') + JSON.stringify(r.file?.json ?? '');
    for (const g of RELEASES[t.project].expected.filter(x => x.from === 'spec' || (x.from === 'meeting' && x.type !== 'unknown'))) {
      assert.ok(textOf(RELEASES[g.project ?? t.project]).includes(g.quote), `${t.project} ${g.ref}: "${g.quote}"`);
      assert.ok(RELEASES[t.project].tickets.some(x => x.ref === g.ref), g.ref);
    }
  }
  const across = s.features.flatMap(f => f.dependsOn.map(d => [f, s.features.find(x => x.id === d)])).filter(([a, b]) => a.team !== b.team);
  assert.ok(across.length >= 6, 'work in one project waits for work in another');
});

test('loads every project into its own Jira project and Confluence space, a step at a time, and reads it all back', async () => {
  const { site, setup, calls, last, started } = await loaded({ budgetMs: 0 });
  assert.ok(last.complete && setup, 'finished');
  assert.ok(calls > 3, 'a tiny time budget means many short calls, each carrying on');
  const before = seedCompany();
  const after = await read({ site, setup });

  assert.equal(after.name, 'Harbourline');
  assert.deepEqual(after.teams.map(t => [t.name, t.key, t.repo, t.color]), before.teams.map(t => [t.name, t.key, t.repo, t.color]));
  assert.equal(after.people.length, before.people.length);
  for (const p of before.people) {
    const q = after.people.find(x => x.name === p.name);
    assert.deepEqual([q.role, q.skills, q.capacity, q.tz, q.joined, q.active, q.team, q.leave], [p.role, p.skills, p.capacity, p.tz, p.joined, true, p.team, p.leave], p.name);
  }
  // each project's pages are in its own space
  for (const t of before.teams) {
    const space = setup.spaces[t.project].id;
    const titles = [...site.pages.values()].filter(x => x.spaceId === space).map(x => x.title);
    assert.ok(titles.includes(`${t.name} team`) && titles.includes(RELEASES[t.project].spec.title) && titles.includes(RELEASES[t.project].meeting.title), `${t.name}'s pages`);
  }

  assert.equal(after.epics.length, before.features.length);
  const keyOf = new Map();
  for (const f of before.features) {
    const x = after.epics.find(y => y.title === f.title && y.team === f.team);
    assert.ok(x, f.title);
    keyOf.set(f.id, x.key);
    assert.deepEqual([x.outcome, x.start, x.due, x.end, x.stories, x.done, x.points, x.prs, x.branch, x.poc, x.github.repo, x.github.issue, x.confluence.title],
      [f.outcome, f.start, f.due, f.end, f.stories.length, f.stories.filter(y => y.status === 'done').length, f.stories.reduce((a, y) => a + y.points, 0), f.github.prs, f.github.branch, f.lead, f.github.repo, f.github.issue, f.spec.title], f.title);
    assert.deepEqual([x.keywords.sort(), x.components.sort()], [[...f.keywords].sort(), [...f.components].sort()], `${f.title} labels`);
    assert.deepEqual(x.confluence.headings, f.spec.blocks ? f.spec.blocks.filter(b => b.h).map(b => b.h) : f.spec.sections.map(y => y.heading), `${f.title} spec headings`);
    assert.match(x.confluence.url, /\/pages\/\d+/);
  }
  for (const f of before.features) assert.deepEqual(after.epics.find(y => y.key === keyOf.get(f.id)).dependsOn.sort(), f.dependsOn.map(d => keyOf.get(d)).sort(), `${f.title} depends on`);
  const open = before.features.flatMap(f => f.stories.filter(isOpen));
  assert.equal(after.open.length, open.length);
  assert.equal(after.open.reduce((a, t) => a + t.points, 0), open.reduce((a, t) => a + t.points, 0));
  assert.deepEqual(Object.keys(after.source.teamPages), ['PAY', 'TXN', 'MOB', 'PLAT']);

  // Drift is told to check each project's meeting notes and spec, meeting first
  assert.deepEqual(started.map(rs => rs.map(r => r.kind)), [['meeting', 'spec'], ['meeting', 'spec'], ['meeting', 'spec'], ['meeting', 'spec']]);
});

test('a missing project or space is named before anything is written', async () => {
  const site = fakeSite({ projects: ['PAY', 'MOB', 'PLAT'], spaces: ['PAY', 'TXN', 'MOB'] });
  await assert.rejects(loaded({ site }), /Jira projects: Transactions \(TXN\)\. Confluence spaces: Harbourline Platform \(PLAT\)/);
  assert.equal(site.calls.created, 0);
  assert.equal(site.pages.size, 0);
});

test("Drift checks each project, and a decision or API in one project reaches another project's tickets", async () => {
  const { site, store, setup } = await loaded();
  // a stand-in model: it records what it is asked and finds nothing, so this shows what each check is given
  const asked = [];
  const model = async req => { asked.push(req.user); return JSON.stringify({ lines: [], questions: [], changes: [] }); };
  const pages = [...site.pages.values()].filter(p => Object.values(RELEASES).some(r => r.meeting.title === p.title || r.spec.title === p.title)).map(p => p.id);
  const drift = { jira: site.driftJira, confluence: site.confluence, store, model };
  assert.deepEqual((await checkPages({ pageIds: pages, full: true, ...drift })).map(e => e.message), [], 'every check ran');
  assert.ok(asked.length < 60, `a first check stays affordable: ${asked.length} AI calls`);

  // the check of a project's meeting notes is the question that quotes that meeting's decisions
  const meetingAsk = key => asked.find(u => RELEASES[key].meeting.blocks.find((b, i, all) => all[i - 1]?.h === 'Decisions').ul.every(d => u.includes(d)));
  for (const key of Object.keys(RELEASES)) assert.ok(meetingAsk(key), `${key}'s meeting notes were checked`);
  assert.match(meetingAsk('PAY'), /Create PayTo agreements with the bank/, "the Payments call is checked against Transactions' PayTo ticket");
  assert.match(meetingAsk('PAY'), /Push payment reminders/, "and against Mobile's push reminders");
  assert.match(meetingAsk('MOB'), /Refresh tokens for the mobile app/, "the Mobile call is checked against Platform's tokens ticket");
  assert.doesNotMatch(meetingAsk('PLAT'), /Add export button/, 'a project nothing links to stays out');

  // API checks need no model: Mobile's ticket is checked against the Transactions API file
  const keyOf = (project, ref) => { const t = RELEASES[project].tickets.find(x => x.ref === ref); return [...site.issues.values()].find(i => i.fields.project.key === project && i.fields.summary === t.summary).key; };
  const mobile = (await store.findingsForProject('MOB')).filter(f => f.issueKey === keyOf('MOB', 'pay-in-app'));
  assert.ok(mobile.some(f => f.type === 'contract_mismatch' && JSON.stringify(f).includes('Idempotency-Key')), "Mobile's payment call is missing the Transactions API's header");
  const audit = (await store.findingsForProject('PLAT')).filter(f => f.issueKey === keyOf('PLAT', 'audit-events'));
  assert.ok(audit.some(f => f.type === 'contract_mismatch'), 'the audit ticket is checked against the Audit API');
  assert.deepEqual([...new Set((await store.allLinks()).map(l => l.spaceId))].sort(), Object.values(setup.spaces).map(x => x.id).sort());
});

test('the planner works on the company read from Jira and only picks people on the right project', async () => {
  const { site, setup } = await loaded();
  const company = await read({ site, setup });
  const spec = 'Refund reasons\nLet support pick a reason for each refund and show it on the settlement report.\nAPI\nAdd a reason to the refunds endpoint and the ledger entry.';
  const p = makePlan(company, spec);
  assert.ok(p.precedents.length && p.items.length > 2, 'finds past features and breaks the work down');
  const top = company.epics.find(e => e.id === p.precedents[0].id);
  assert.equal(top.team, 'TXN', 'a refund plan lands in Transactions');
  for (const i of p.items) if (i.assignee) assert.ok(company.people.find(x => x.id === i.assignee).active, 'nobody who has left');
});

test('approving a plan writes an epic, its stories and a Confluence draft, and reads back as a plan', async () => {
  const { site, setup } = await loaded();
  const company = await read({ site, setup });
  const spec = 'Saved cards\nLet customers save a card at checkout.\nStore the token with Stripe.';
  const p = makePlan(company, spec);
  const top = company.epics.find(e => e.id === p.precedents[0]?.id);
  const r = await approvePlan({ ...site, setup, company, plan: { ...p, spec }, items: p.items, teamKey: top.team, precedentKey: top.key });
  assert.match(r.key, /^[A-Z]+-\d+$/);
  const epic = site.issues.get(r.key);
  assert.ok(epic.fields.labels.includes('workverse-plan'));
  const kids = [...site.issues.values()].filter(i => i.fields.parent?.key === r.key);
  assert.equal(kids.length, p.items.length);
  assert.ok(kids.every(k => k.fields.labels.every(l => l.startsWith('owner-'))));
  assert.ok(epic.fields.issuelinks.some(l => l.type.name === 'Relates'));
  const again = await read({ site, setup });
  const plan = again.plans.find(x => x.key === r.key);
  assert.ok(plan, 'shows under your approved plans');
  assert.match(plan.spec, /save a card at checkout/);
  assert.equal(again.epics.find(e => e.key === r.key).outcome, 'in-progress');
});

test('a spec page waiting in Confluence is planned, and Drift watches its tickets from then on', async () => {
  const { site, setup, store } = await loaded();
  const company = await read({ site, setup });
  const waiting = await waitingSpecs({ ...site, setup, company });
  assert.deepEqual(waiting.map(w => [w.team, w.title]).sort(), Object.entries(UPCOMING).map(([k, u]) => [k, u.title]).sort(), 'one per project, and no spec that already has an epic');
  const chosen = waiting.find(w => w.team === 'TXN');
  const spec = specText(await site.confluence.page(chosen.id));
  assert.match(spec, /^Instant refunds\n/);
  const p = makePlan(company, spec);
  const items = p.items.map(i => ({ ...i, section: p.epics[i.epic].title }));
  const checks = [];
  const pagesBefore = site.pages.size;
  const r = await approvePlan({ ...site, setup, company, plan: { ...p, specPageId: chosen.id }, items, teamKey: 'PAY', drift: { store, startCheck: async x => checks.push(...x) } });
  assert.match(r.key, /^TXN-/, "goes to the project whose space holds the spec, whatever the screen said");
  assert.equal(site.pages.size, pagesBefore, 'the spec itself is used, not a new draft');
  const links = (await store.allLinks()).filter(l => l.pageId === chosen.id);
  assert.deepEqual([...new Set(links.map(l => l.heading))].sort(), ['Ledger', 'Refund rules']);
  assert.equal(links.length, 5, 'one story per line of the spec');
  assert.deepEqual(checks.map(c => c.pageId), [chosen.id]);
  const story = site.issues.get(links.find(l => l.heading === 'Ledger').issueKey);
  assert.match(JSON.stringify(story.fields.description), /ledger entries for every instant refund|daily settlement report/, 'the ticket quotes its line of the spec');
  const again = await read({ site, setup });
  assert.ok(!(await waitingSpecs({ ...site, setup, company: again })).some(w => w.id === chosen.id), 'no longer waiting');
  await assert.rejects(approvePlan({ ...site, setup, company: again, plan: { ...p, specPageId: chosen.id }, items }), /already has an epic/);
});

test('people changes write to the roster and leave pages and Jira, and read back', async () => {
  const { site, setup } = await loaded();
  let c = await read({ site, setup });
  const welcome = await onboard({ ...site, setup, company: c, person: { name: 'Noor Aziz', role: 'Backend engineer', team: 'PAY', skills: { payments: 4, api: 3, 'bad skill <x>': 9 }, capacity: 14 } });
  assert.match(welcome.page.title, /Welcome to Payments, Noor Aziz/);
  assert.deepEqual(site.issues.get(welcome.task).fields.labels, ['owner-noor-aziz'], 'an onboarding task, owned by Noor');
  await assert.rejects(onboard({ ...site, setup, company: await read({ site, setup }), person: { name: 'Noor Aziz', team: 'PAY' } }), /already on the roster/);
  c = await read({ site, setup });
  const noor = c.people.find(p => p.name === 'Noor Aziz');
  assert.deepEqual([noor.team, noor.skills, noor.capacity, noor.active], ['PAY', { payments: 4, api: 3 }, 14, true]);

  await addLeave({ ...site, setup, company: c, leave: { person: noor.id, from: '2027-01-05', to: '2027-01-09', why: 'Wedding' } });
  await assert.rejects(addLeave({ ...site, setup, company: c, leave: { person: noor.id, from: '2027-01-09', to: '2027-01-05' } }), /ends before it starts/);
  await assert.rejects(addLeave({ ...site, setup, company: c, leave: { person: noor.id, from: 'next week', to: '2027-01-05' } }), /isn't a date/);
  c = await read({ site, setup });
  assert.deepEqual(c.people.find(p => p.id === noor.id).leave, [{ from: '2027-01-05', to: '2027-01-09', why: 'Wedding' }]);

  // someone with open work leaves: the planner proposes, the screen sends the choice, Jira and the roster change
  const leaver = c.people.find(p => c.open.some(t => t.assignee === p.id) && c.epics.some(e => e.poc === p.id));
  const o = proposeHandover(c, leaver.id);
  const tickets = Object.fromEntries(o.tickets.map(t => [t.id, t.to]));
  const leads = Object.fromEntries(o.pointOfContactFor.filter(h => h.to).map(h => [h.epic, h.to]));
  const notTheirs = c.open.find(t => t.assignee !== leaver.id);
  const r = await offboard({ ...site, setup, company: c, personId: leaver.id, handover: { tickets: { ...tickets, [notTheirs.id]: leaver.id, 'EVIL-1': 'x' }, leads } });
  assert.equal(r.moved, Object.keys(tickets).length + Object.keys(leads).length, 'only their own tickets and features move');
  const after = await read({ site, setup });
  assert.equal(after.people.find(p => p.id === leaver.id).active, false);
  assert.equal(after.open.filter(t => t.assignee === leaver.id).length, 0);
  assert.equal(after.open.find(t => t.id === notTheirs.id).assignee, notTheirs.assignee, "someone else's ticket is left alone");
  for (const [epic, to] of Object.entries(leads)) assert.equal(after.epics.find(e => e.key === epic).poc, to);
});

test('plan input from the screen is checked', () => {
  const company = { teams: [{ id: 'PAY', key: 'PAY' }], people: [{ id: 'ana', active: true }], now: TODAY };
  assert.throws(() => planIssues({ company, plan: { title: '' }, items: [{}] }), /title is empty/);
  assert.throws(() => planIssues({ company, plan: { title: 'X' }, items: [] }), /between 1 and 200/);
  const p = planIssues({ company, plan: { title: 'X', sprints: [{ name: 'Sprint 1', from: '2026-12-10', to: '2026-12-23' }] }, items: [{ title: 'A', points: 1e9, assignee: 'ana' }, { title: 'B', points: 'x', assignee: 'mallory', sprint: 0 }] });
  assert.deepEqual(p.stories.map(s => [s.points, s.owner]), [[100, 'ana'], [0, null]]);
  assert.equal(p.due, '2026-12-23');
});

test('roster tables: read by their headers, and changed in place', () => {
  const adf = { type: 'doc', content: [{ type: 'table', content: [
    { type: 'tableRow', content: PEOPLE_HEAD.map(h => ({ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: h }] }] })) },
    { type: 'tableRow', content: ['Ana Souza', 'Engineer', 'Payments', 'api 5, node 4', '18', 'UTC', '2022-01-10', 'Active', ''].map(t => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })) },
  ] }] };
  assert.equal(tablesOf(adf).length, 1);
  assert.equal(findTable(adf, PEOPLE_HEAD)[0].Name, 'Ana Souza');
  assert.deepEqual(parseSkills('api 5, node 4; Design 3, nonsense'), { api: 5, node: 4, design: 3 });
  const left = setCell(adf, PEOPLE_HEAD, 'ana souza', 'Status', 'Left 2026-12-18');
  assert.equal(findTable(left, PEOPLE_HEAD)[0].Status, 'Left 2026-12-18');
  assert.equal(findTable(adf, PEOPLE_HEAD)[0].Status, 'Active', 'the original is not changed');
  const more = addRow(adf, PEOPLE_HEAD, ['Tom', 'QA', 'Payments', 'qa 4', '10', 'UTC', '2026-12-18', 'Active', '']);
  assert.equal(findTable(more, PEOPLE_HEAD).length, 2);
  assert.throws(() => setCell(adf, PEOPLE_HEAD, 'Nobody', 'Status', 'x'), /No row for Nobody/);
});

test('epic text: facts Jira has no field for are read back from plain sentences', () => {
  const t = readEpicText({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Spec: ' }, { type: 'text', text: 'Checkout', marks: [{ type: 'link', attrs: { href: 'https://x.atlassian.net/wiki/spaces/NWL/pages/12345/Checkout' } }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Release branch release/pay-1-x in northwind/pay · GitHub issue #12 · 7 pull requests' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '[seeded: reported 2026-01-02 ' }, { type: 'text', text: 'resolved 2026-02-03]', marks: [{ type: 'strong' }] }] },
  ] });
  assert.deepEqual([t.specPageId, t.branch, t.repo, t.issue, t.prs, t.start, t.end], ['12345', 'release/pay-1-x', 'northwind/pay', 12, 7, '2026-01-02', '2026-02-03']);
});
