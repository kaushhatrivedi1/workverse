import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryBackend } from '../drift/memory-backend.js';
import { FINDING_TYPES } from '../drift/model.js';
import { createStore } from '../drift/store.js';
import { containsQuote } from '../drift/text.js';
import { contract } from './contract.js';
import { isComplete, loadDemo } from './load.js';
import { pageHtml, pageText, ticketDescription, ticketText } from './render.js';
import { expected, liveDecision, meetingPage, specPage, tickets } from './scenario.js';

test('every planted gap quotes text that is really in its source', () => {
  for (const e of expected) {
    const ticket = tickets.find(t => t.ref === e.ref);
    assert.ok(ticket, `no ticket "${e.ref}"`);
    assert.ok(FINDING_TYPES.includes(e.type), e.type);
    const source = { spec: pageText(specPage.blocks), meeting: pageText(meetingPage.blocks), live: liveDecision, contract: JSON.stringify(contract), ticket: ticketText(ticket) }[e.from];
    assert.ok(containsQuote(source, e.quote), `"${e.quote}" is not in the ${e.from}`);
  }
});

test('the story has enough in it: gaps, quiet tickets, and no giveaways in the page', () => {
  assert.equal(tickets.length, 15);
  assert.equal(new Set(tickets.map(t => t.ref)).size, 15);
  assert.ok(expected.filter(e => !e.live).length >= 15);
  const quiet = tickets.filter(t => !expected.some(e => e.ref === t.ref && !e.live)).map(t => t.ref);
  assert.deepEqual(quiet, ['export-admin', 'mfa', 'billing-email', 'abn']);
  assert.ok(!containsQuote(pageText(meetingPage.blocks), 'CSV'), 'CSV is added live during the demo');
});

test('each linked ticket points at a heading the spec has', () => {
  const headings = specPage.blocks.filter(b => b.h).map(b => b.h);
  for (const t of tickets.filter(x => x.section)) assert.ok(headings.includes(t.section), t.section);
});

test('page markup is escaped and ticket code spans become ADF code', () => {
  assert.equal(pageHtml([{ h: 'A & B' }, { ul: ['<x>'] }]), '<h2>A &amp; B</h2><ul><li><p>&lt;x&gt;</p></li></ul>');
  const adf = ticketDescription({ story: 'Call `GET /a` now', ac: ['One'] });
  assert.deepEqual(adf.content[0].content, [{ type: 'text', text: 'Call ' }, { type: 'text', text: 'GET /a', marks: [{ type: 'code' }] }, { type: 'text', text: ' now' }]);
});

// ---- the loader ----
function fakeSite({ failAt, takenTitles = [], rejectFirst = 0, fields = ['summary', 'description', 'labels'] } = {}) {
  const made = { pages: [], files: [], issues: [] };
  let broken = failAt;
  const step = name => { if (broken === name) { broken = null; throw new Error(`${name} broke`); } };
  let reject = rejectFirst;
  return {
    made,
    confluence: {
      async createPage({ spaceId, title }) {
        step(title.startsWith('Customer portal') ? 'spec' : 'meeting');
        if (takenTitles.includes(title)) throw Object.assign(new Error('taken'), { status: 400, reason: 'A page with this title already exists' });
        const page = { id: String(made.pages.length + 100), title, version: 1, url: `https://x/wiki/${title}`, spaceId };
        made.pages.push(page);
        return page;
      },
      async attachJson({ pageId, filename }) { step('attach'); made.files.push({ pageId, filename }); return { id: 'att1', filename }; },
    },
    jira: {
      async creatableType() { return { id: '1', name: 'Story', fields }; },
      async createIssues(sets) {
        step('issues');
        const created = sets.map(f => { if (reject-- > 0) return null; made.issues.push(f); return `PROJ-${made.issues.length}`; });
        return { created, errors: created.includes(null) ? ['summary: no'] : [] };
      },
    },
  };
}
const run = (site, store) => loadDemo({ ...site, store, projectKey: 'PROJ', spaceId: '7', accountId: 'me' });

test('loads two pages, the contract and fifteen linked tickets', async () => {
  const site = fakeSite(), store = createStore(memoryBackend());
  const demo = await run(site, store);
  assert.ok(isComplete(demo));
  assert.equal(site.made.pages.length, 2);
  assert.deepEqual(site.made.files, [{ pageId: demo.pages.spec.id, filename: 'billing-api.json' }]);
  assert.equal(site.made.issues.length, 15);
  assert.deepEqual(site.made.issues[0].labels, ['drift-demo']);
  assert.deepEqual(await store.linksForIssue(demo.issues.export), [{
    issueKey: demo.issues.export, pageId: demo.pages.spec.id, pageTitle: demo.pages.spec.title, pageUrl: demo.pages.spec.url,
    spaceId: '7', sectionId: 'invoice-export', heading: 'Invoice export', confirmedBy: 'me',
  }]);
  assert.equal((await store.linksForPage(demo.pages.spec.id)).length, 13);
});

for (const failAt of ['spec', 'attach', 'meeting', 'issues']) {
  test(`resumes after failing at "${failAt}" without creating anything twice`, async () => {
    const site = fakeSite({ failAt }), store = createStore(memoryBackend());
    await assert.rejects(run(site, store), /broke/);
    assert.ok(!isComplete(await store.getDemo('PROJ')));
    assert.ok(isComplete(await run(site, store)));
    assert.deepEqual([site.made.pages.length, site.made.files.length, site.made.issues.length], [2, 1, 15]);
  });
}

test('retries only the tickets Jira rejected', async () => {
  const site = fakeSite({ rejectFirst: 2 }), store = createStore(memoryBackend());
  await assert.rejects(run(site, store), /summary: no/);
  await run(site, store);
  assert.equal(site.made.issues.length, 15);
  assert.equal(new Set(site.made.issues.map(i => i.summary)).size, 15);
});

test('numbers the page when the title is taken, and runs once when asked twice', async () => {
  const site = fakeSite({ takenTitles: [specPage.title] }), store = createStore(memoryBackend());
  const demo = await run(site, store);
  assert.equal(demo.pages.spec.title, `${specPage.title} (2)`);
  await run(site, store);
  assert.equal(site.made.issues.length, 15);
});

test('leaves out labels when the project has no label field', async () => {
  const site = fakeSite({ fields: ['summary', 'description'] });
  await run(site, createStore(memoryBackend()));
  assert.ok(site.made.issues.every(i => !('labels' in i)));
});
