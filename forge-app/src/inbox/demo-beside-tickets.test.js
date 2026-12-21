// "Load demo data" in a project that already has tickets, with no AI connected: what someone trying the app on a new
// site gets, because Jira puts sample tickets in the first project. Runs the app's real back end on a pretend site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeForge } from '../fake-forge.js';
import { liveDecision } from '../demo-data/scenario.js';

const KEYS = ['EMPTY', 'BUSY', 'SLOW'];
const forge = fakeForge({ projects: KEYS, spaces: KEYS });
const app = await import('../index.js');
const { keys, store } = await import('./shared.js');
const admin = { id: 'admin', admin: true, jira: KEYS, edit: KEYS, spaces: KEYS };
const inbox = (project, name, payload = {}) => forge.as(admin, () => app.inboxResolver[name]({ payload, context: { accountId: admin.id, extension: { project: { key: project } } } }));
const hush = async fn => { const { error, log } = console; console.error = console.log = () => {}; try { return await fn(); } finally { Object.assign(console, { error, log }); } };
const work = () => hush(async () => { while (forge.log.jobs.length) await app.driftWorker({ body: forge.log.jobs.shift() }); });

async function load(project) {
  const space = (await inbox(project, 'spaces')).spaces.find(s => s.key === project);
  assert.ok(!(await inbox(project, 'loadDemo', { spaceId: space.id })).error);
  await work();
}
const pageOf = async (project, kind) => (await inbox(project, 'overview')).pages.find(p => p.kind === kind);
/** The open gaps, by the demo ticket they are on, so two projects can be compared. */
async function gaps(project) {
  const { issues } = await store.getDemo(project);
  const refOf = Object.fromEntries(Object.entries(issues).map(([ref, key]) => [key, ref]));
  return (await store.findingsForProject(project)).filter(f => f.status === 'open').map(f => `${refOf[f.issueKey] ?? f.issueKey} ${f.type} ${f.evidence[0].quote}`).sort();
}
/** Adds a line at the end of the notes' Decisions, as a person would. `unseen` leaves out the event Confluence sends. */
async function decide(project, line, { unseen = false } = {}) {
  const page = await forge.site.confluence.page((await pageOf(project, 'meeting')).pageId);
  const at = page.adf.content.findIndex(b => b.type === 'heading' && b.content[0].text === 'Decisions') + 1;
  const bullets = page.adf.content[at].content;
  bullets.push(JSON.parse(JSON.stringify(bullets[0])));
  bullets.at(-1).content[0].content[0].text = line;
  await forge.site.confluence.updatePage({ id: page.id, version: page.version, adf: page.adf });
  if (unseen) return;
  await changed(page);
}
const changed = async page => { await app.onPageChange({ content: { id: page.id, space: { id: page.spaceId } } }); await work(); };
const checkNow = async project => { await inbox(project, 'checkPage', { pageId: (await pageOf(project, 'meeting')).pageId }); await work(); };

const NEW = [`export meeting_change ${liveDecision}`, `export-admin meeting_change ${liveDecision}`];
const { id: type } = (await forge.site.jira.createMeta()).find(t => t.level === 0);
await forge.site.jira.createIssues(['(Sample) Payment processing', '(Sample) Email verification'].map(summary => ({ project: { key: 'BUSY' }, issuetype: { id: type }, summary })));
await load('EMPTY');
await load('BUSY');
// Jira's search can take a while to list tickets that were just made: here it knows only 12 of the 15
const { search } = forge.site.jira;
forge.site.jira.search = async (...a) => (await search(...a)).slice(0, 12);
await load('SLOW');
forge.site.jira.search = search;

test('the demo gives the same gaps in a project that already has tickets', async () => {
  const alone = await gaps('EMPTY');
  assert.ok(alone.length >= 20 && alone.some(g => g.includes('meeting_change')));
  assert.deepEqual(await gaps('BUSY'), alone);
  assert.deepEqual(await gaps('SLOW'), alone, "and when Jira's search doesn't list every new ticket yet");
  for (const project of KEYS) for (const kind of ['spec', 'meeting']) assert.equal((await pageOf(project, kind)).state, 'done', `${kind} in ${project}`);
});

test("it says that the project's other tickets weren't checked, and only when there are some", async () => {
  assert.match((await pageOf('BUSY', 'meeting')).warning, /Only the demo's own tickets were checked/);
  assert.equal((await pageOf('BUSY', 'spec')).warning, undefined);
  for (const project of ['EMPTY', 'SLOW']) assert.equal((await pageOf(project, 'meeting')).warning, undefined);
});

test('the change to the meeting notes in the testing steps is noticed there too', async () => {
  const before = await gaps('BUSY');
  await decide('BUSY', liveDecision);
  const after = await gaps('BUSY');
  assert.deepEqual(after.filter(g => !before.includes(g) && g.includes('meeting_change')), NEW);
  const fine = async when => {
    const page = await pageOf('BUSY', 'meeting');
    assert.deepEqual([page.state, page.error], ['done', undefined], when);
    assert.match(page.warning, /Only the demo's own tickets/, when);
    assert.deepEqual(await gaps('BUSY'), after, when);
  };
  await fine('after the edit');
  const { pageId, spaceId } = await pageOf('BUSY', 'meeting');
  await changed({ id: pageId, spaceId });
  await fine('when Confluence sends the same change twice');
  await checkNow('BUSY');
  await fine('after Check now');
});

test('Check now finds that change too, for someone who does not wait for Confluence', async () => {
  const before = await gaps('SLOW');
  await decide('SLOW', liveDecision, { unseen: true });
  await checkNow('SLOW');
  assert.deepEqual((await gaps('SLOW')).filter(g => !before.includes(g) && g.includes('meeting_change')), NEW);
  const page = await pageOf('SLOW', 'meeting');
  assert.deepEqual([page.state, page.error, page.warning], ['done', undefined, undefined]);
});

test('once a demo ticket was changed, Check now says it needs an AI model instead of repeating old results', async () => {
  const issue = forge.site.issues.get((await store.getDemo('SLOW')).issues.reminders);
  issue.fields.summary += ' to every customer';
  await checkNow('SLOW');
  assert.match((await pageOf('SLOW', 'meeting')).error, /No AI model is connected/);
});

test("a line that isn't part of the demo still needs an AI model", async () => {
  await decide('BUSY', 'Refunds are paid within 5 days.');
  assert.equal((await pageOf('BUSY', 'meeting')).state, 'failed');
  await checkNow('BUSY');
  const page = await pageOf('BUSY', 'meeting');
  assert.equal(page.state, 'failed');
  assert.match(page.error, /No AI model is connected/);
});

test('with an AI model connected, every open ticket is checked and nothing is left out', async () => {
  const asked = [];
  const nothing = ({ messages, response_format: f }) => { asked.push(messages[1].content); return JSON.stringify(Object.fromEntries(f.json_schema.schema.required.map(k => [k, []]))); };
  await keys.save('groq', 'gsk-thisisnotarealkey0000');
  try {
    await forge.withAi(nothing, () => checkNow('BUSY'));
  } finally { await keys.remove('groq'); }
  assert.ok(asked[0].includes('<notes>') && asked[0].includes('(Sample) Payment processing') && asked[0].includes('Add export button to the invoices page'));
  const page = await pageOf('BUSY', 'meeting');
  assert.deepEqual([page.state, page.warning], ['done', undefined]);
});
