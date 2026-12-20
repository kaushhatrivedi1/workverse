// Who gets to see and change what. Runs the app's real back end on a pretend site: an admin loads the demo, Drift
// checks it in the background, and then people with less access call everything the app offers. Nothing from a project,
// ticket or page they can't open may come back, and nothing they may not change may change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeForge } from './fake-forge.js';

const PROJECTS = ['PAY', 'TXN', 'MOB', 'PLAT', 'DESK'], SPACES = ['PAY', 'TXN', 'MOB', 'PLAT'];
const forge = fakeForge({ projects: PROJECTS, spaces: SPACES });
const app = await import('./index.js');
const { kvsBackend } = await import('./drift/kvs-backend.js');
const { createStore } = await import('./drift/store.js');
const { makeFinding } = await import('./drift/model.js');
const { adfLines } = await import('./drift/adf.js');
const { pagesOf } = await import('./drift/access.js');
const store = createStore(kvsBackend);

const admin = { id: 'admin', admin: true, jira: PROJECTS, edit: PROJECTS, spaces: SPACES };
const mobile = { id: 'mobile-dev', jira: ['MOB'], edit: ['MOB'], spaces: ['MOB'] };
const reader = { id: 'pay-reader', jira: ['PAY'], edit: [], spaces: ['PAY'] }; // may look, not change
const mixed = { id: 'mobile-dev-with-pay-docs', jira: ['MOB'], edit: ['MOB'], spaces: ['MOB', 'PAY'] }; // docs open, tickets not

const call = (defs, who, name, payload, extension) => forge.as(who, async () => {
  const before = forge.log.asApp;
  try { return await defs[name]({ payload, context: { accountId: who.id, extension } }); } catch (e) { return { error: e.message }; } finally {
    assert.equal(forge.log.asApp, before, `${name} must ask as the person, never as the app`);
  }
});
const main = (who, name, payload) => call(app.resolver, who, name, payload, {});
const inbox = (who, project, name, payload) => call(app.inboxResolver, who, name, payload, { project: { key: project } });
const panel = (who, issue, name, payload) => call(app.panelResolver, who, name, payload, { project: { key: issue.split('-')[0] }, issue: { key: issue } });
const ask = (who, name, input) => forge.as(who, () => app[name](input, { principal: { accountId: who.id } }));
const finish = async name => { let r; do { r = await main(admin, name); assert.ok(!r.error, r.error); } while (!r.complete); };

// ---- the site, with the demo loaded and checked ----
await finish('loadCompany');
await finish('loadSampleSite');
const log = console.error, say = console.log;
console.error = console.log = () => {};
for (const body of forge.log.jobs.splice(0)) await app.driftWorker({ body });
console.error = log; console.log = say;
// there is no AI here, so most pages couldn't be read: from here on the site is as it is once they have been
const readAll = async () => { for (const { error, left, ...p } of await store.allPages()) await store.savePage({ ...p, state: 'done', checked: true }); };
await readAll();

const links = await store.allLinks();
const spaceKey = { 500: 'PAY', 501: 'TXN', 502: 'MOB', 503: 'PLAT' };
const crossing = links.filter(l => l.issueKey.startsWith('MOB-') && spaceKey[l.spaceId] !== 'MOB'); // Mobile tickets checked against other projects' specs
const meetingOf = async project => (await store.allPages()).find(p => p.kind === 'meeting' && spaceKey[p.spaceId] === project);
const plant = async (issueKey, scope, over = {}) => {
  const { finding } = makeFinding({ type: 'unknown', issueKey, subject: `${scope}${issueKey}`, scope, confidence: 'high', summary: `SECRET gap on ${issueKey}`, proposedQuestion: `SECRET question on ${issueKey}`, evidence: [{ quote: `SECRET quote for ${issueKey}`, sourceUrl: 'https://harbourline.invalid/x', from: 'spec' }] });
  return store.upsertFinding({ ...finding, ...over });
};
const home = links.find(l => l.issueKey.startsWith('MOB-') && spaceKey[l.spaceId] === 'MOB');
const payLink = links.find(l => l.issueKey.startsWith('PAY-') && l.sectionId);
// one of each way a gap on a ticket you can open could repeat something you can't
await plant(crossing[0].issueKey, `unknown:${crossing[0].pageId}:x`); // found on another project's spec
await plant(home.issueKey, `unknown:${home.pageId}:x`, { basis: [(await meetingOf('PAY')).pageId] }); // worded with another project's meeting in mind
const payGap = await plant(payLink.issueKey, `unknown:${payLink.pageId}:${payLink.sectionId}`);
const mobGap = await plant(home.issueKey, `unknown:${home.pageId}:y`, { summary: 'An open question anyone on Mobile may see', proposedQuestion: 'Which one?', evidence: [{ quote: 'fine', sourceUrl: 'https://harbourline.invalid/y', from: 'spec' }] });

// everything the closed projects say that the open one doesn't: page titles and lines, tickets, people
const { seedCompany } = await import('./company/seed.js');
async function secretsFor(who) {
  const pages = [...forge.site.pages.values()], issues = [...forge.site.issues.values()];
  const words = p => [p.title, ...adfLines(p.adf)];
  const openPage = p => who.spaces.includes(spaceKey[p.spaceId]), openIssue = i => who.jira.includes(i.fields.project.key);
  const said = i => [i.fields.summary, ...adfLines(i.fields.description)];
  const open = [...pages.filter(openPage).flatMap(words), ...issues.filter(openIssue).flatMap(said)].join('\n');
  const closed = [...pages.filter(p => !openPage(p)).flatMap(words), ...issues.filter(i => !openIssue(i)).flatMap(said)];
  const people = seedCompany().people.filter(p => !who.jira.includes(p.team)).map(p => p.name);
  return ['SECRET', ...people, ...new Set(closed.filter(x => x.length > 24 && !open.includes(x)))].filter(x => !open.includes(x));
}
function clean(result, secrets, who, what) {
  const text = JSON.stringify(result ?? null).replace(/\\"/g, '"');
  for (const s of secrets) assert.ok(!text.includes(s), `${what} gave away: ${s}`);
  const other = PROJECTS.filter(p => !who.jira.includes(p)).join('|');
  assert.ok(!new RegExp(`\\b(${other})-\\d+`).test(text), `${what} named a ticket in a closed project: ${text.match(new RegExp(`.{30}\\b(${other})-\\d+`))?.[0]}`);
}

test('the demo has what this test is about', async () => {
  assert.ok(crossing.length >= 2, 'tickets checked against another project’s spec');
  const real = (await store.findingsForProject('MOB')).filter(f => f.scope.startsWith('contract:') && crossing.some(l => l.pageId === pagesOf(f)[0]));
  assert.ok(real.length, 'a real check quoted another project’s API file');
  assert.ok((await secretsFor(mobile)).length > 200);
});

test('a developer on one project gets nothing from the others, whatever they call', async () => {
  const secrets = await secretsFor(mobile);
  const page = crossing[0].pageId, issue = crossing[0].issueKey;
  const calls = {
    health: [], sites: [], site: [{ id: 'dime' }], saveSite: [{ id: 'x' }], planImage: [{ site: 'dime', key: 'a' }], analysis: [{ id: 'dime' }], apply: [{ incident: { primary: 'DESK-1', duplicates: ['DESK-2'], tickets: [] } }],
    settings: [], saveSettings: [{ projectKey: 'PAY' }], driftCity: [{}, { projectKey: 'MOB' }, { projectKey: 'TXN' }, { projectKey: 'NOPE' }],
    company: [], companyChoices: [], loadCompany: [], siteChoices: [], loadSampleSite: [], forgetCompany: [], specs: [], specText: [{ pageId: page }],
    approvePlan: [{ plan: { title: 'x', spec: '', specPageId: page }, items: [{ title: 'x' }], teamKey: 'TXN' }], onboard: [{ person: { name: 'New Person', team: 'TXN' } }], addLeave: [{ leave: { person: 'raj-mehta', from: '2026-12-20', to: '2026-12-21' } }], offboard: [{ personId: 'raj-mehta' }],
  };
  assert.deepEqual(Object.keys(app.resolver).sort(), Object.keys(calls).sort(), 'a new call needs a line here');
  const before = JSON.stringify([...forge.kv].filter(([k]) => !k.startsWith('drift:score')));
  for (const [name, payloads] of Object.entries(calls)) for (const p of payloads.length ? payloads : [undefined]) clean(await main(mobile, name, p), secrets, mobile, name);
  assert.equal(JSON.stringify([...forge.kv].filter(([k]) => !k.startsWith('drift:score'))), before, 'and nothing the app keeps has changed');

  const onInbox = { overview: {}, checkPage: { pageId: page }, readAnswers: {}, spaces: {}, finding: { issueKey: payGap.issueKey, id: payGap.id }, approve: { issueKey: payGap.issueKey, id: payGap.id, how: 'comment' }, dismiss: { issueKey: payGap.issueKey, id: payGap.id }, reopen: { issueKey: payGap.issueKey, id: payGap.id }, sendQuestions: {}, loadDemo: { spaceId: '500', fresh: true } };
  assert.deepEqual(Object.keys(app.inboxResolver).sort(), Object.keys(onInbox).sort());
  for (const [name, p] of Object.entries(onInbox)) clean(await inbox(mobile, 'MOB', name, p), secrets, mobile, `inbox ${name}`);

  const onPanel = { panel: {}, suggest: {}, pages: {}, sections: { pageId: page }, link: { pageId: page }, analyse: {}, finding: { issueKey: issue, id: 'x' }, approve: { issueKey: issue, id: 'x', how: 'comment' }, dismiss: { issueKey: issue, id: 'x' }, reopen: { issueKey: issue, id: 'x' }, unlink: { pageId: page, section: crossing[0].sectionId } };
  assert.deepEqual(Object.keys(app.panelResolver).sort(), Object.keys(onPanel).sort());
  for (const [name, p] of Object.entries(onPanel)) clean(await panel(mobile, issue, name, p), secrets, mobile, `panel ${name}`);

  assert.ok((await store.linksForIssue(issue)).some(l => l.pageId === page), 'a link to a page they can’t open is not theirs to remove');

  for (const project of ['MOB', 'TXN', 'PAY', undefined]) for (const name of ['driftListGaps', 'driftWhatsNew']) clean(await ask(mobile, name, { projectKey: project }), secrets, mobile, name);
  for (const ticketKey of [issue, home.issueKey, payGap.issueKey]) clean({ ...(await ask(mobile, 'driftExplainTicket', { ticketKey })) }, secrets, mobile, 'driftExplainTicket');
  for (const name of ['driftApproveGap', 'driftDismissGap']) assert.ok((await ask(mobile, name, { ticketKey: payGap.issueKey, gapId: payGap.id })).error);
  for (const name of ['locateTickets', 'findRootCauses', 'repeatFailures']) await assert.rejects(ask(mobile, name, {}), /access/, name);
  for (const name of ['routeIncident', 'linkDuplicates']) await assert.rejects(ask(mobile, name, { incidentId: 'INC-001' }), /access/, name);
  assert.equal((await store.getFinding(payGap.issueKey, payGap.id)).status, 'open');
});

test('the questions page a person sends holds only questions they can see', async () => {
  const pages = [...forge.site.pages.values()].filter(p => /^Questions for the client: MOB/.test(p.title));
  assert.equal(pages.length, 1);
  assert.equal(spaceKey[pages[0].spaceId], 'MOB', 'in their own project’s space');
  const text = JSON.stringify(pages[0].adf);
  assert.ok(text.includes('Which one?') && !text.includes('SECRET'));
});

test('they still see their own project whole', async () => {
  const { company } = await main(mobile, 'company');
  assert.deepEqual(company.teams.map(t => t.key), ['MOB']);
  assert.ok(company.epics.length >= 8 && company.people.length === 4);
  const city = await main(mobile, 'driftCity', {});
  assert.equal(city.project, 'MOB');
  assert.deepEqual(city.projects.map(p => p.key), ['MOB']);
  const all = city.after.sections.flatMap(s => s.tickets);
  assert.ok(all.some(t => t.gaps.some(g => g.id === mobGap.id)));
  assert.ok(all.length + city.hidden === new Set(links.filter(l => l.issueKey.startsWith('MOB-')).map(l => l.issueKey)).size, 'a ticket left out is counted');
  assert.ok(crossing.some(l => all.find(t => t.key === l.issueKey)?.partly), 'a ticket checked against a closed page says so');
  const r = await inbox(mobile, 'MOB', 'overview');
  assert.ok(r.hidden > 0 && r.open.some(f => f.id === mobGap.id));
  assert.ok((await panel(mobile, crossing[0].issueKey, 'panel')).hiddenLinks === 1);
});

test('an admin sees every project', async () => {
  const { company } = await main(admin, 'company');
  assert.equal(company.teams.length, 4);
  const city = await main(admin, 'driftCity', { projectKey: 'TXN' });
  assert.equal(city.projects.length, 4);
  assert.ok(city.hidden === 0 && !city.after.sections.some(s => s.tickets.some(t => t.partly)));
  assert.equal((await inbox(admin, 'MOB', 'overview')).hidden, 0);
  assert.ok((await main(admin, 'analysis', { id: 'dime' })).incidents.length);
  assert.ok((await ask(admin, 'findRootCauses', {})).openTickets > 0);
});

test('docs open but tickets closed: the other project is left out instead of breaking the page', async () => {
  const { company, error } = await main(mixed, 'company');
  assert.equal(error, undefined);
  assert.deepEqual(company.teams.map(t => t.key), ['MOB']);
  clean(await ask(mixed, 'driftWhatsNew', { projectKey: 'PAY' }), ['SECRET'], mixed, "what's new");
});

test('someone who may only look can not decide, link or unlink for the team', async () => {
  const key = { issueKey: payGap.issueKey, id: payGap.id };
  assert.ok((await inbox(reader, 'PAY', 'finding', key)).finding, 'they can read it');
  for (const name of ['dismiss', 'reopen']) assert.match((await inbox(reader, 'PAY', name, key)).error, /permission to edit/);
  assert.match((await ask(reader, 'driftDismissGap', { ticketKey: key.issueKey, gapId: key.id })).error, /permission to edit/);
  assert.match((await inbox(reader, 'PAY', 'approve', { ...key, how: 'comment' })).error, /permission/);
  for (const name of ['link', 'unlink']) assert.match((await panel(reader, payLink.issueKey, name, { pageId: payLink.pageId, section: payLink.sectionId })).error, /permission to edit/);
  assert.equal((await store.getFinding(key.issueKey, key.id)).status, 'open');
  assert.ok((await store.linksForIssue(payLink.issueKey)).length);
});

test('a check run by someone who can not open a neighbouring ticket keeps that ticket’s gaps', async () => {
  await store.saveLink({ ...payLink, issueKey: home.issueKey }); // a Mobile ticket in the same Payments section
  await store.upsertFinding({ ...payGap, scope: `unknown:${payLink.pageId}:${payLink.sectionId}` });
  const { analyseTicket } = await import('./drift/analyse.js');
  const { jira, confluence } = await import('./inbox/shared.js');
  await forge.as(mixed, () => analyseTicket({ issueKey: home.issueKey, jira: jira(), confluence: confluence(), store, model: async ({ schema }) => JSON.stringify(Object.fromEntries(schema.required.map(k => [k, []]))) }));
  assert.ok(await store.getFinding(payGap.issueKey, payGap.id), 'it was not this person’s to clear');
});

// The trigger leaves out Drift's own edits, so after Update ticket nothing but the app itself can ask for a new check.
const fixable = async (issueKey, name, over = {}) => {
  const { finding } = makeFinding({ type: 'meeting_change', issueKey, subject: name, scope: `meeting:${(await meetingOf('PAY')).pageId}`, confidence: 'high', summary: `${name} changed`, proposedEdit: `${name} as agreed in the meeting.`, evidence: [{ quote: name, sourceUrl: 'https://harbourline.invalid/m', from: 'meeting' }] });
  return store.upsertFinding({ ...finding, ...over });
};

test('Update ticket has the ticket checked again, from the inbox, the issue panel and Rovo', async () => {
  const issueKey = payLink.issueKey;
  const routes = {
    inbox: f => inbox(admin, 'PAY', 'approve', { issueKey, id: f.id, how: 'edit' }),
    panel: f => panel(admin, issueKey, 'approve', { issueKey, id: f.id, how: 'edit' }),
    rovo: f => ask(admin, 'driftApproveGap', { ticketKey: issueKey, gapId: f.id }),
  };
  for (const [name, press] of Object.entries(routes)) {
    const finding = await fixable(issueKey, `Wording from ${name}`);
    forge.log.jobs.length = 0;
    const result = await press(finding);
    assert.ok(result.ok || result.done, `${name}: ${result.error}`);
    assert.ok(adfLines(forge.site.issues.get(issueKey).fields.description).includes(finding.proposedEdit), name);
    assert.deepEqual(forge.log.jobs.splice(0), [{ issueKey }], name);
  }
});

test('nothing is checked again when the wording stayed the same or there is no spec to compare with', async () => {
  const issueKey = payLink.issueKey;
  const unlinked = [...forge.site.issues.keys()].find(k => k.startsWith('PAY-') && !links.some(l => l.issueKey === k));
  forge.log.jobs.length = 0;
  const comment = await fixable(issueKey, 'Only a comment');
  assert.ok((await inbox(admin, 'PAY', 'approve', { issueKey, id: comment.id, how: 'comment' })).ok);
  const byRovo = await fixable(issueKey, 'Only a comment from Rovo');
  assert.ok((await ask(admin, 'driftApproveGap', { ticketKey: issueKey, gapId: byRovo.id, how: 'comment' })).done);
  const refused = await fixable(issueKey, 'Not theirs to change');
  assert.ok((await inbox(reader, 'PAY', 'approve', { issueKey, id: refused.id, how: 'edit' })).error);
  const loose = await fixable(unlinked, 'No spec linked');
  assert.ok((await inbox(admin, 'PAY', 'approve', { issueKey: unlinked, id: loose.id, how: 'edit' })).ok);
  assert.deepEqual(forge.log.jobs, []);
  delete forge.site.issues.get(issueKey).comments;
});

test('a ticket that was updated counts as updated even if the new check can not be queued', async () => {
  const finding = await fixable(payLink.issueKey, 'Queue is down');
  const log = console.error, said = [];
  console.error = m => said.push(m);
  forge.log.jobs.push = () => { throw new Error('queue down'); };
  try { assert.deepEqual(await inbox(admin, 'PAY', 'approve', { issueKey: finding.issueKey, id: finding.id, how: 'edit' }), { ok: true }); } finally { delete forge.log.jobs.push; console.error = log; }
  assert.equal((await store.getFinding(finding.issueKey, finding.id)).status, 'approved');
  assert.deepEqual(said, [`Checking ${finding.issueKey} again: queue down`]);
});

test('updating the reminder ticket from 7 days to 3 also clears the open question about the 7 days', async () => {
  const says = k => adfLines(forge.site.issues.get(k).fields.description);
  const reminder = links.find(l => l.issueKey.startsWith('PAY-') && l.sectionId && says(l.issueKey).some(t => /7 days before/.test(t)));
  const { issueKey, pageId, sectionId } = reminder;
  const old = says(issueKey).find(t => /7 days before/.test(t));
  for (const f of await store.findingsForIssue(issueKey)) forge.kv.delete([...forge.kv.keys()].find(k => k.startsWith('drift:finding:') && k.includes(issueKey) && k.endsWith(f.id)));
  const change = await fixable(issueKey, 'Reminders', { proposedEdit: 'Send one email 3 days before the due date.', evidence: [{ quote: 'Reminders go out 3 days before', sourceUrl: 'https://harbourline.invalid/m', from: 'meeting' }, { quote: old, sourceUrl: 'https://harbourline.invalid/t', from: 'ticket' }] });
  await plant(issueKey, `unknown:${pageId}:${sectionId}`, { summary: 'The timing of the first email reminder conflicts with the latest decision.', proposedQuestion: '3 days or 7 days?' });
  const openOn = async () => (await inbox(admin, 'PAY', 'overview')).open.filter(f => f.issueKey === issueKey).map(f => f.type).sort();
  assert.deepEqual(await openOn(), ['meeting_change', 'unknown']);

  forge.log.jobs.length = 0;
  assert.ok((await inbox(admin, 'PAY', 'approve', { issueKey, id: change.id, how: 'edit' })).ok);
  assert.ok(says(issueKey).includes('Send one email 3 days before the due date.') && !says(issueKey).includes(old));
  assert.deepEqual(await openOn(), ['unknown'], 'until the new check has run');

  const { keys } = await import('./inbox/shared.js');
  await store.setConfig({ ai: { provider: 'groq' } });
  await keys.save('groq', 'gsk-thisisnotarealkey0000');
  const asked = [];
  // a pretend AI with nothing to add, that is shown the ticket as it reads now
  const nothing = ({ messages, response_format: f }) => { asked.push(messages[1].content); return JSON.stringify(Object.fromEntries(f.json_schema.schema.required.map(k => [k, []]))); };
  try { await forge.withAi(nothing, async () => { for (const body of forge.log.jobs.splice(0)) await app.driftWorker({ body }); }); } finally { await keys.remove('groq'); await store.setConfig({}); }
  assert.equal(asked.length, 2, 'one re-check is two AI calls for one linked section');
  assert.ok(asked.every(t => t.includes('3 days before the due date') && !t.includes(old)));
  assert.deepEqual(await openOn(), []);
  assert.equal((await store.getFinding(issueKey, change.id)).status, 'approved', 'what was decided stays decided');
  assert.deepEqual(forge.log.jobs, [], 'a check never starts another one');
});

test('only a Jira admin can use the settings page, change the building or load demo data', async () => {
  await store.saveDemo({ projectKey: 'MOB', spaceId: '502', pages: {}, issues: {} });
  assert.match((await inbox(mobile, 'MOB', 'loadDemo', { spaceId: '502', fresh: true })).error, /admin/);
  assert.ok(await store.getDemo('MOB'), 'and the demo they asked to start over is still there');
  for (const name of Object.keys(app.settingsResolver)) assert.match((await call(app.settingsResolver, mobile, name, {}, {})).error ?? '', /admin/i, name);
  for (const name of ['saveSite', 'saveSettings', 'settings', 'loadCompany', 'loadSampleSite', 'forgetCompany']) assert.match((await main(mobile, name, {})).error ?? '', /admin/i, name);
  assert.ok((await call(app.settingsResolver, admin, 'settings', {}, {})).config);
});

test('a saved building is checked, and an incident is worked out again instead of believed', async () => {
  assert.match((await main(admin, 'saveSite', { id: '../x', floors: [], assets: [], technicians: [] })).error, /building id/);
  assert.match((await main(admin, 'saveSite', { id: 'x', floors: [{ rooms: [] }], assets: [], technicians: [], planImages: { a: 'https://evil.example/x.png' } })).error, /images/);
  assert.match((await main(admin, 'saveSettings', { projectKey: 'X" OR project = "PAY' })).error, /project key/);
  assert.match((await main(admin, 'apply', { incident: { primary: payGap.issueKey, duplicates: ['PAY-1'], tickets: [], title: 'Invented', why: 'x' } })).error, /changed/);
  assert.equal(forge.site.issues.get(payGap.issueKey).comments, undefined);
  const { incidents } = await main(admin, 'analysis', { id: 'dime' });
  const inc = incidents.find(i => i.status === 'open' && i.duplicates.length);
  const r = await main(admin, 'apply', { incident: { ...inc, title: 'Invented' } });
  assert.equal(r.commentedOn, inc.primary);
  const said = JSON.stringify(forge.site.issues.get(inc.primary).comments);
  assert.ok(said.includes(inc.title) && !said.includes('Invented'));
});

test('nothing about one site stays in memory for the next one', async () => {
  const { config } = await import('./inbox/shared.js');
  const read = () => config().then(c => c.ai.provider);
  await store.setConfig({ ai: { provider: 'gemini' } });
  assert.equal(await read(), 'gemini');
  await store.setConfig({ ai: { provider: 'none' } }); // as if the same copy of the app now answers another site
  assert.equal(await read(), 'none');
  const { globSync, readFileSync } = await import('node:fs');
  const files = globSync('**/*.js', { cwd: import.meta.dirname }).filter(f => !/\.test\.js$|^brain\/|fake-/.test(f));
  assert.ok(files.length > 40);
  const kept = files.flatMap(f => readFileSync(`${import.meta.dirname}/${f}`, 'utf8').split('\n').filter(l => /^(export )?(let|var) |^(export )?const \w+ = (new Map\(\)|new Set\(\)|\{\}|\[\]);/.test(l)).map(l => `${f}: ${l}`));
  assert.deepEqual(kept, ['inbox/shared.js: let forgeChat;'], 'module-level variables outlive a call; this one only holds Atlassian’s own function');
});

test('a sample building that is half loaded says so instead of showing an empty one', async () => {
  const state = await kvsBackend.get('company:site');
  await kvsBackend.set('company:site', { ...state, complete: false });
  assert.match((await main(admin, 'site', { id: 'dime' })).error, /hasn't finished loading/);
  await kvsBackend.set('company:site', state);
  assert.equal((await main(admin, 'site', { id: 'dime' })).id, 'dime');
});

test('checking a ticket from its panel runs in the background, and shows each person only their share', async () => {
  const key = crossing[0].issueKey;
  forge.log.jobs.length = 0;
  const before = await panel(mobile, key, 'analyse');
  assert.ok(before.checking && !before.error);
  const jobs = forge.log.jobs.splice(0).filter(j => j.issueKey === key);
  assert.equal(jobs.length, 1);
  console.error = console.log = () => {};
  for (const body of jobs) await app.driftWorker({ body });
  console.error = log; console.log = say;
  const after = await panel(mobile, key, 'panel');
  assert.ok(!after.checking && after.checkedAt);
  clean(after, await secretsFor(mobile), mobile, 'panel after a check');
  assert.ok((await panel(admin, key, 'panel')).findings.length > after.findings.length, 'an admin sees the gaps on the other project’s API');
});

test('until every page of a project has been read, no score, total, hours or cost leaves the back end', async () => {
  const summed = /"(score|savings|totals|totalGaps|counts|newGaps|notListed|reworkAvoided|hours|dollars|hoursSavedIfSettledNow|cost)":(?!null)/;
  await readAll();
  const { checked, ...page } = (await store.allPages()).find(p => p.kind === 'spec' && spaceKey[p.spaceId] === 'PLAT');
  const gap = await plant(links.find(l => l.pageId === page.pageId).issueKey, `unknown:${page.pageId}:z`);
  const look = async () => ({
    city: await main(admin, 'driftCity', { projectKey: 'PLAT' }), inbox: await inbox(admin, 'PLAT', 'overview'),
    list: await ask(admin, 'driftListGaps', { projectKey: 'PLAT' }), recent: await ask(admin, 'driftWhatsNew', { projectKey: 'PLAT' }), ticket: await ask(admin, 'driftExplainTicket', { ticketKey: gap.issueKey }),
  });
  const whole = await look();
  assert.ok(whole.city.pending === null && whole.inbox.pending === null);
  for (const [name, r] of Object.entries(whole)) assert.match(JSON.stringify(r), summed, `${name} adds up once everything is read`);

  for (const [state, says] of [['checking', 'running'], ['failed', 'stopped']]) {
    await store.savePage({ ...page, state, at: new Date().toISOString() });
    const part = await look();
    assert.equal(part.city.pending.state, says);
    assert.deepEqual(part.inbox.pending, part.city.pending, 'the inbox and Spec City agree');
    assert.deepEqual([part.inbox.trend, part.inbox.client.toAsk], [[], 0]);
    for (const [name, { sinceHours, ...r }] of Object.entries(part)) {
      assert.ok(!summed.test(JSON.stringify(r)), `${name} gave ${JSON.stringify(r).match(summed)?.[0]} from an unfinished check`);
      assert.ok(JSON.stringify(r).includes(gap.summary), `${name} still shows a gap already found`);
    }
    assert.match((await inbox(admin, 'PLAT', 'sendQuestions')).error, /hasn't read all/);
    const { company } = await main(admin, 'company');
    assert.deepEqual(company.teams.filter(t => t.checking).map(t => t.key), ['PLAT']);
    assert.ok(!company.open.some(t => t.gaps && t.id.startsWith('PLAT-')) && company.open.some(t => t.gaps));
  }
  await readAll();
});

test('linking a page Drift has never read starts its check', async () => {
  const link = links.find(l => l.issueKey.startsWith('PLAT-') && spaceKey[l.spaceId] === 'PLAT');
  const at = `drift:page:${link.pageId}`;
  assert.ok(forge.kv.has(at));
  forge.kv.delete(at);
  assert.deepEqual((await main(admin, 'driftCity', { projectKey: 'PLAT' })).pending, { state: 'new' });
  forge.log.jobs.length = 0;
  const linked = await panel(admin, link.issueKey, 'link', { pageId: link.pageId, section: link.sectionId });
  assert.ok(!linked.error, linked.error);
  assert.deepEqual(forge.log.jobs.splice(0), [{ pageIds: [link.pageId], full: true }]);
  assert.equal((await main(admin, 'driftCity', { projectKey: 'PLAT' })).pending.state, 'running');
  await readAll();
});

test('a linked AI key is never sent back to a page, and is forgotten the moment it is removed', async () => {
  const { keys, modelStatus } = await import('./inbox/shared.js');
  await store.setConfig({ ai: { provider: 'openrouter' } });
  await keys.save('openrouter', 'sk-or-v1-thisisnotarealkey0000');
  const page = await call(app.settingsResolver, admin, 'settings', {}, {});
  assert.equal(page.providers.find(p => p.id === 'openrouter').key.last4, '0000');
  for (const name of ['settings', 'saveSettings', 'freeModels']) assert.ok(!JSON.stringify(await call(app.settingsResolver, admin, name, { ai: { provider: 'openrouter' } }, {})).includes('thisisnotarealkey'), name);
  assert.ok((await modelStatus()).live);
  await keys.remove('openrouter'); // as if the same copy of the app now answers a site without a key
  assert.ok(!(await modelStatus()).live);
});

test('saving an AI key switches Drift to that provider, and leaves the other settings alone', async () => {
  const settings = (name, payload) => call(app.settingsResolver, admin, name, payload, {});
  await settings('saveSettings', { ai: { provider: 'groq', model: 'openai/gpt-oss-120b' }, cost: { hourlyRate: 150 } });
  const page = await settings('saveKey', { provider: 'openrouter', model: 'some/model:free', key: 'sk-or-v1-thisisnotarealkey0000' });
  assert.match(page.message, /Key saved.*Drift now uses OpenRouter\.$/);
  assert.deepEqual([page.config.ai.provider, page.config.ai.model, page.config.cost.hourlyRate, page.live], ['openrouter', 'some/model:free', 150, true]);
  const refused = await settings('saveKey', { provider: 'gemini', key: 'no' });
  assert.ok(refused.error, 'a key that is not saved changes nothing');
  assert.equal((await settings('settings')).config.ai.provider, 'openrouter');
  const rolling = await settings('saveKey', { provider: 'groq', key: 'gsk-thisisnotarealkey0000', rolling: true });
  assert.deepEqual([rolling.config.ai.provider, rolling.config.cost.hourlyRate, rolling.live], ['rolling', 150, true]);
  assert.deepEqual(rolling.providers.filter(p => p.keySet).map(p => p.id).sort(), ['groq', 'openrouter']);
  for (const provider of ['openrouter', 'groq']) await settings('removeKey', { provider });
  await settings('resetSettings');
});
