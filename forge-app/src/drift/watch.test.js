import test from 'node:test';
import assert from 'node:assert/strict';
import { adfBlocks, bullets, doc, heading, paragraph } from './adf.js';
import { analyseTicket, linkTicket } from './analyse.js';
import { plainWords } from './labels.js';
import { lineId, matchLines } from './lines.js';
import { checkMeeting, isMeetingNotes } from './meeting.js';
import { memoryBackend } from './memory-backend.js';
import { createStore } from './store.js';
import { sameButForTypos } from './text.js';
import { checkUnknowns } from './unknowns.js';
import { firstCheck } from './first-check.js';
import { checkPages, checkStep, isWatched } from './watch.js';

// ---- telling harmless edits from real ones ----
test('a fixed typo, spacing or punctuation is harmless', () => {
  for (const [a, b] of [
    ['Customers recieve a PDF.', 'Customers receive a PDF.'],
    ['The invocie has a total', 'The invoice has a total.'],
    ['Only admin can export', 'only  admin can export!'],
    ['Each customer sees it', 'Each customers sees it'],
    ['Admins can dowload invoices', 'Admins can download invoices'],
  ]) assert.ok(sameButForTypos(a, b), `${a} -> ${b}`);
});

test('anything that could change the meaning is not', () => {
  for (const [a, b] of [
    ['Show 25 per page', 'Show 50 per page'],
    ['Keep logs for 7 years', 'Keep logs for 7.5 years'],
    ['Only admins can export', 'Admins can export'],
    ['The payer gets an email', 'The payee gets an email'],
    ['The employer signs', 'The employee signs'],
    ['Admins can export', "Admins can't export"],
    ['It is legal', 'It is illegal'],
    ['Allow it now', 'Allow it not'],
    ['Enable reminders', 'Disable reminders'],
    ['Costs $10', 'Costs $100'],
  ]) assert.ok(!sameButForTypos(a, b), `${a} -> ${b}`);
});

test('a line keeps its id through typo fixes, and only real changes are fresh', () => {
  const first = matchLines([], ['Customers recieve a PDF.', 'Show 25 per page.']);
  assert.equal(first.fresh.size, 2);
  const second = matchLines(first.lines, ['Show 50 per page.', 'Customers receive a PDF.', 'customers receive a PDF.']);
  assert.deepEqual([...second.fresh], [lineId('Show 50 per page.')]);
  assert.equal(second.lines.length, 2);
  assert.equal(second.idOf('Customers receive a PDF.'), lineId('Customers recieve a PDF.'));
  // and again, once the corrected text is what was saved
  assert.equal(matchLines(second.lines, ['Customers receive a PDF.']).idOf('Customers receive a PDF.'), lineId('Customers recieve a PDF.'));
});

test('labels become names people know', () => {
  const tickets = [{ key: 'P-1' }, { key: 'P-2' }];
  const o = { own: tickets[0], tickets, letter: 'N', name: 'the meeting' };
  assert.equal(plainWords('N4 says CSV, but T1.2 and ticket T2 do not. T9 fits.', o), 'The meeting says CSV, but this ticket and P-2 do not. T9 fits.');
});

// ---- which pages count ----
test('recognises meeting notes by title or headings', () => {
  const p = (title, ...content) => ({ title, adf: doc(...content) });
  for (const x of [p('Acme weekly call'), p('Sprint planning MEETING'), p('Acme, 9 Dec', heading('Decisions')), p('x', heading('Key decisions')), p('x', heading('Action items'))]) assert.ok(isMeetingNotes(x), x.title);
  for (const x of [p('Billing spec', heading('Overview')), p('Recall process'), p('Callback API'), p('x', paragraph('Decisions'))]) assert.ok(!isMeetingNotes(x), x.title);
});

test('only pages in a space with a linked spec are watched', () => {
  const links = [{ pageId: '10', spaceId: '7' }, { pageId: '11' }];
  assert.ok(isWatched(links, { pageId: '99', spaceId: 7 }));
  assert.ok(isWatched(links, { pageId: 11, spaceId: 8 }));
  assert.ok(!isWatched(links, { pageId: '99', spaceId: 8 }));
  assert.ok(!isWatched(links, { pageId: '99', spaceId: undefined }));
});

// ---- meeting notes ----
const notesPage = (...lines) => ({ id: '20', title: 'Weekly call', url: 'https://x.atlassian.net/wiki/20', spaceId: '7', version: 1, adf: doc(heading('Key topics', 2), bullets(['Talked about export.']), heading('Decisions', 2), bullets(lines)) });
const ticket = (n, ...lines) => ({ key: `PROJ-${n}`, summary: `Ticket ${n}`, lines, url: `https://x.atlassian.net/browse/PROJ-${n}` });
const two = [ticket(1, 'Export as PDF.'), ticket(2, 'Only admins export.')];
const change = (line, t, over = {}) => ({ line, kind: 'decision', ticket: t, ticketQuote: '', summary: 'It changed', proposedEdit: 'Do this', question: '', confidence: 'high', ...over });
const saying = (...changes) => { const m = async r => { m.asked.push(r.user); return JSON.stringify({ changes }); }; m.asked = []; return m; };
const nothing = { lines: [], decisions: [] };
const meeting = (page, model, before = nothing, o = {}) => checkMeeting({ page, before, model, loadTickets: async () => two, ...o });

test('a decision becomes a finding on each ticket it affects, quoting both sides', async () => {
  const r = await meeting(notesPage('Also CSV, and anyone can export.'), saying(change('N2', 'T1'), change('N2', 'T2', { ticketQuote: 'Only admins export.' })));
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(r.findings.map(f => [f.type, f.issueKey, f.proposedEdit, f.evidence.map(e => `${e.from}: ${e.quote}`)]), [
    ['meeting_change', 'PROJ-1', 'Do this', ['meeting: Also CSV, and anyone can export.']],
    ['meeting_change', 'PROJ-2', 'Do this', ['meeting: Also CSV, and anyone can export.', 'ticket: Only admins export.']],
  ]);
  assert.deepEqual(r.decisions.map(d => d.findings.map(f => f.issueKey)), [['PROJ-1', 'PROJ-2']]);
  assert.deepEqual(r.touched, ['PROJ-1', 'PROJ-2']);
});

test('an open question becomes a question on the ticket', async () => {
  const r = await meeting(notesPage('Client to confirm the file format.'), saying(change('N2', 'T1', { kind: 'question', question: 'Which format?' })));
  assert.deepEqual([r.findings[0].type, r.findings[0].proposedQuestion, r.findings[0].proposedEdit], ['unknown', 'Which format?', undefined]);
});

test('meeting answers that do not hold up are dropped, and a point made twice is kept under Decisions', async () => {
  const r = await meeting(notesPage('Anyone can export.'), saying(
    change('N9', 'T1'), change('N2', 'T9'), change('N2', 'T1', { confidence: 'low' }), change('N2', 'T1', { ticketQuote: 'not there' }),
    change('N1', 'T2', { ticketQuote: 'Only admins export.' }), change('N2', 'T2', { ticketQuote: 'Only admins export.' }),
  ));
  assert.equal(r.dropped.length, 5);
  assert.deepEqual(r.findings.map(f => f.evidence[0].quote), ['Anyone can export.']);
});

test('only new lines are asked about, and a typo fix asks nothing', async () => {
  const first = await meeting(notesPage('Customers recieve a PDF.'), saying(change('N2', 'T1')));
  const never = async () => { throw new Error('asked'); };
  const typo = await meeting(notesPage('Customers receive a PDF.'), never, first);
  assert.deepEqual([typo.findings, typo.touched, typo.decisions.length], [[], [], 1]);

  const model = saying(change('N3', 'T2'), change('N2', 'T1'));
  const added = await meeting(notesPage('Customers receive a PDF.', 'Anyone can export.'), model, typo);
  assert.match(model.asked[0], /Only report on these lines, which are new: N3\n/);
  assert.deepEqual(added.dropped, ['N2 decision on T1: not a new line']);
  assert.deepEqual(added.touched, ['PROJ-2']);
  assert.equal(added.decisions.length, 2);

  const gone = await meeting(notesPage('Anyone can export.'), never, added);
  assert.deepEqual([gone.decisions.length, gone.touched], [1, ['PROJ-1']]);
});

test('asking for everything again ignores what was read before', async () => {
  const first = await meeting(notesPage('Anyone can export.'), saying(change('N2', 'T2')));
  const model = saying();
  const again = await meeting(notesPage('Anyone can export.'), model, first, { full: true });
  assert.ok(!model.asked[0].includes('which are new'));
  assert.deepEqual([again.decisions, again.touched], [[], ['PROJ-2']]);
});

// ---- questions nobody has answered ----
const ask = (line, over = {}) => ({ line, about: 'failure', question: 'What happens?', summary: 'Not known', confidence: 'high', ...over });
const unknowns = (...questions) => checkUnknowns({ page: { id: '10' }, section: { id: 's' }, spec: [{ heading: 'Export' }, { line: 'PDF only.' }], tickets: two, model: async () => JSON.stringify({ questions }) });

test('a question quotes the ticket line that raises it', async () => {
  const { findings } = await unknowns(ask('T1.2', { question: 'What does T1 show?' }));
  assert.deepEqual(findings[0].evidence, [{ quote: 'Export as PDF.', sourceUrl: 'https://x.atlassian.net/browse/PROJ-1', from: 'ticket' }]);
  assert.equal(findings[0].proposedQuestion, 'What does this ticket show?');
  const [again] = (await unknowns(ask('T1.2', { question: 'Worded differently' }))).findings;
  assert.equal(again.id, findings[0].id);
});

test('weak, repeated, misplaced and surplus questions are dropped', async () => {
  const r = await unknowns(ask('T9.1'), ask('T1.9'), ask('T1.1', { confidence: 'low' }), ask('T1.1'), ask('T1.1'), ask('T1.2'), ask('T1.2', { about: 'format' }), ask('T2.1'));
  assert.deepEqual(r.findings.map(f => f.issueKey), ['PROJ-1', 'PROJ-1', 'PROJ-2']);
  assert.equal(r.dropped.length, 5);
});

// ---- the watcher, end to end ----
const isSpec = r => 'lines' in r.schema.properties;
const isUnknown = r => 'questions' in r.schema.properties;
function site() {
  const spec = (exportLines = ['Export as PDF.', 'Admins only.']) => ({ id: '10', title: 'Spec', url: 'https://x.atlassian.net/wiki/10', spaceId: '7', version: 1, adf: doc(heading('Export', 2), bullets(exportLines), heading('Sign-in', 2), bullets(['Use codes.'])) });
  const pages = new Map([['10', spec()], ['20', notesPage('Anyone can export.')], ['30', { ...notesPage('x'), id: '30', title: 'Lunch menu', adf: doc(paragraph('Soup.')) }], ['40', { ...notesPage('x'), id: '40', spaceId: '8' }]]);
  const issues = { 'PROJ-1': 'Export as PDF.', 'PROJ-2': 'Only admins export.', 'PROJ-10': 'Use codes.' };
  const s = {
    store: createStore(memoryBackend()), pages, spec, asked: [],
    confluence: { jsonFiles: async () => [], page: async id => { if (!pages.has(id)) throw Object.assign(new Error('Reading the Confluence page failed (404)'), { status: 404 }); return pages.get(id); } },
    jira: { issues: async () => [], issue: async key => ({ key, summary: key, adf: doc(paragraph(issues[key])) }), openIssues: async p => Object.keys(issues).filter(k => k.startsWith(`${p}-`)).reverse().map(key => ({ key, summary: key, adf: doc(paragraph(issues[key])) })) },
    answers: { lines: [], questions: [], changes: [] },
    async model(r) { s.asked.push(r); return JSON.stringify(s.answers); },
  };
  s.link = async () => { for (const [n, sec] of [[1, 'export'], [2, 'export'], [10, 'sign-in']]) await linkTicket({ issueKey: `PROJ-${n}`, pageId: '10', section: sec, accountId: 'me', ...s }); };
  s.check = async (...pageIds) => { s.asked.length = 0; return checkPages({ pageIds, ...s }); };
  return s;
}
const gap = { line: 'R2', verdict: 'different', ticket: 'T2', ticketQuote: 'Only admins export.', summary: 'Gap', proposedEdit: 'Fix', confidence: 'high' };

test('a spec edit checks only the sections that changed', async () => {
  const s = site(); await s.link();
  await s.check('10');
  assert.equal(s.asked.length, 4); // two sections, two checks each
  await s.check('10');
  assert.equal(s.asked.length, 0);
  s.pages.set('10', s.spec(['Export as PDF!', 'Admins  only.']));
  await s.check('10');
  assert.equal(s.asked.length, 0, 'harmless');
  s.pages.set('10', s.spec(['Export as CSV.', 'Admins only.']));
  await s.check('10');
  assert.deepEqual(s.asked.filter(isSpec).map(r => /section="(.*?)"/.exec(r.user)[1]), ['Export']);
  s.pages.set('10', s.spec(['Export as CSV.']));
  await s.check('10');
  assert.equal(s.asked.filter(isSpec).length, 1, 'a removed line counts');
  assert.deepEqual((await s.store.getPage('10')).state, 'done');
});

test('a dismissed finding stays dismissed when its spec line gets a typo fixed', async () => {
  const s = site(); await s.link();
  s.pages.set('10', s.spec(['Export as PDF.', 'Admins only, alwyas.']));
  s.answers.lines = [gap];
  await s.check('10');
  const [f] = await s.store.findingsForIssue('PROJ-2');
  await s.store.decideFinding('PROJ-2', f.id, 'dismissed');
  s.pages.set('10', s.spec(['Export as PDF, really.', 'Admins only, always.']));
  await s.check('10');
  await analyseTicket({ ...s, issueKey: 'PROJ-2' });
  assert.deepEqual((await s.store.findingsForIssue('PROJ-2')).map(x => x.status), ['dismissed']);
});

test('a decision flags tickets, and the spec check is told about it', async () => {
  const s = site(); await s.link();
  await s.check('10');
  s.answers.changes = [change('N2', 'T2', { ticketQuote: 'Only admins export.' })];
  await s.check('20');
  assert.deepEqual((await s.store.findingsForIssue('PROJ-2')).map(f => f.type), ['meeting_change']);
  const spec = s.asked.filter(isSpec);
  assert.equal(spec.length, 1);
  assert.match(spec[0].user, /<decisions>[^]*- Anyone can export\.\n<\/decisions>$/);
  assert.match(s.asked.find(isUnknown).user, /<decisions>\n- Anyone can export\./);
  assert.match(s.asked[0].user, /<ticket id="T3">\nSummary: PROJ-10/, 'tickets go in number order');
  assert.deepEqual([(await s.store.getPage('20')).kind, (await s.store.getPage('20')).state], ['meeting', 'done']);

  // the PM says the decision doesn't apply, so it no longer counts against the spec
  const [f] = await s.store.findingsForIssue('PROJ-2');
  await s.store.decideFinding('PROJ-2', f.id, 'dismissed');
  s.asked.length = 0;
  await analyseTicket({ ...s, issueKey: 'PROJ-2' });
  assert.ok(s.asked.every(r => !r.user.includes('<decisions>')));
});

test('adding a decision keeps earlier findings, and deleting one clears its findings', async () => {
  const s = site(); await s.link();
  s.answers.changes = [change('N2', 'T2')];
  await s.check('20');
  s.pages.set('20', notesPage('Anyone can export.', 'Codes are out.'));
  s.answers.changes = [change('N3', 'T3')];
  await s.check('20');
  assert.deepEqual((await s.store.findingsForProject('PROJ')).map(f => f.issueKey).sort(), ['PROJ-10', 'PROJ-2']);
  s.pages.set('20', notesPage('Codes are out.'));
  await s.check('20');
  assert.deepEqual((await s.store.findingsForProject('PROJ')).map(f => f.issueKey), ['PROJ-10']);
});

test('pages that are neither specs nor meeting notes, or are in another space, are ignored', async () => {
  const s = site(); await s.link();
  await s.check('30', '40', '999');
  assert.equal(s.asked.length, 0);
  assert.deepEqual(await s.store.allPages(), []);
});

test('a failed check is recorded, and tried again on the next edit', async () => {
  const s = site(); await s.link();
  const model = s.model;
  s.model = async () => { throw Object.assign(new Error('busy'), { status: 503 }); };
  const errors = await s.check('20', '10');
  assert.ok(errors.length && errors.every(e => e.status === 503));
  for (const id of ['10', '20']) assert.match((await s.store.getPage(id)).error, /The AI check didn't finish\. busy/);
  s.model = model;
  await s.check('20', '10');
  assert.equal(s.asked.length, 5);
  assert.deepEqual((await s.store.allPages()).map(p => [p.state, p.error]), [['done', undefined], ['done', undefined]]);
});

test('one check failing does not lose the other', async () => {
  const s = site(); await s.link();
  s.model = async r => { if (isUnknown(r)) throw new Error('offline'); return JSON.stringify({ lines: [gap] }); };
  const r = await analyseTicket({ ...s, issueKey: 'PROJ-2' });
  assert.equal(r.findings.length, 1);
  assert.deepEqual(r.problems, ["The AI check didn't finish. offline"]);
});

test('a watched page that was deleted says so', async () => {
  const s = site(); await s.link();
  await s.check('20');
  s.pages.delete('20');
  await s.check('20');
  assert.match((await s.store.getPage('20')).error, /deleted/);
});

test('blocks keep headings and lines in order', () => {
  assert.deepEqual(adfBlocks(doc(heading('A'), paragraph('One. Two.'))), [{ heading: 'A' }, { line: 'One.' }, { line: 'Two.' }]);
});

// ---- long checks, done in steps ----
// Runs steps that are out of time from the start, so each does the least it can, until nothing is left
async function inSteps(s, input, between = () => {}) {
  const seen = [];
  for (let next = input; next;) {
    const asked = s.asked.length;
    const step = await checkStep({ ...JSON.parse(JSON.stringify(next)), ...s, until: 0 }); // a job's body travels as JSON
    seen.push({ asked: s.asked.length - asked, wait: step.wait, pages: await s.store.allPages() });
    next = step.next;
    await between(seen.length);
    assert.ok(seen.length < 20, 'it comes to an end');
  }
  return seen;
}

test('a check done in steps finds the same as one done in one go, and says what is left on the way', async () => {
  const run = async how => { const s = site(); await s.link(); s.answers.lines = [gap]; const steps = await how(s); return { s, steps, ids: (await s.store.findingsForProject('PROJ')).map(f => f.id).sort() }; };
  const whole = await run(s => s.check('20', '10'));
  const { s, steps, ids } = await run(s => inSteps(s, { pageIds: ['20', '10'] }));
  assert.ok(ids.length && steps.length >= 3);
  assert.deepEqual(ids, whole.ids);
  assert.ok(steps.every(x => x.asked <= 2), 'one section, or the meeting notes, in each step');
  assert.equal(firstCheck(steps[0].pages)?.state, 'running', 'not finished yet, so no score');
  assert.equal(steps[0].pages.find(p => p.pageId === '10').left, 2);
  const last = await s.store.allPages();
  assert.ok(last.every(p => p.state === 'done' && p.checked && !p.left) && !firstCheck(last));
  await s.check('10');
  assert.equal(s.asked.length, 0, 'what was read is remembered');
});

test('only the section a busy service missed is asked again, twice at most, and then the page says so', async () => {
  const s = site(); await s.link();
  const answer = s.model;
  const signIn = r => !JSON.stringify(r).includes('Only admins export.'); // asked about the other section
  let busy = 1;
  s.model = async r => { if (signIn(r) && busy-- > 0) { s.asked.push(r); throw Object.assign(new Error('Too many requests'), { status: 429 }); } return answer(r); };
  const once = await inSteps(s, { pageIds: ['10'] });
  assert.ok(once.at(-2).wait, 'it waits a minute first');
  assert.equal((await s.store.getPage('10')).state, 'done');
  busy = 1000; s.asked.length = 0;
  await inSteps(s, { pageIds: ['10'], full: true });
  assert.equal(s.asked.filter(signIn).length, 6, 'two checks, three times');
  assert.equal(s.asked.length, 8, 'the other section was asked once');
  const page = await s.store.getPage('10');
  assert.equal(page.state, 'failed');
  assert.match(page.error, /Too many requests/);
  assert.ok(page.checked, 'it was checked before, so its score still stands');
});

test("a used-up day is said at once, without trying again", async () => {
  const s = site(); await s.link();
  s.model = async r => { s.asked.push(r); throw Object.assign(new Error("Today's calls are used up"), { status: 429, dayUsedUp: true }); };
  const steps = await inSteps(s, { pageIds: ['10'], full: true });
  assert.ok(!steps.some(x => x?.wait));
  assert.equal(s.asked.length, 4, 'two questions for each of the two sections, once');
  const page = await s.store.getPage('10');
  assert.equal(page.state, 'failed');
  assert.match(page.error, /used up/);
});

test('a page edited between two steps is still checked for that edit', async () => {
  const s = site(); await s.link();
  await inSteps(s, { pageIds: ['10'] }, n => { if (n === 1) s.pages.set('10', { ...s.spec(['Export as CSV.', 'Admins only.']), version: 2 }); });
  await s.check('10');
  assert.ok(s.asked.length > 0);
});
