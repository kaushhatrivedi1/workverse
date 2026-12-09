import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPlan } from './extract.js';
import { buildSite } from './site.js';
import { classify, pin, analyze, indexSite } from './agent.js';
import { seedAssets, seedTechnicians, demoTickets } from './demo.js';

// A drawn plan: a 200x120 box split into 6 rooms (3x2) with door gaps.
function drawPlan() {
  const w = 240, h = 160, gray = new Uint8Array(w * h).fill(255);
  const ink = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) gray[y * w + x] = 0; };
  ink(20, 20, 220, 23); ink(20, 137, 220, 140); ink(20, 20, 23, 140); ink(217, 20, 220, 140);
  ink(86, 20, 88, 74); ink(86, 78, 88, 140); ink(152, 20, 154, 74); ink(152, 78, 154, 140);
  ink(20, 79, 60, 81); ink(63, 79, 140, 81); ink(143, 79, 220, 81);
  return { width: w, height: h, gray };
}

test('extracts rooms and footprint from a drawn plan', () => {
  const ex = extractPlan(drawPlan(), { gap: 3, minStroke: 10 });
  assert.equal(ex.rooms.length, 6);
  assert.ok(ex.footBBox[2] > 190 && ex.footBBox[2] < 210);
});

test('classifies tickets', () => {
  assert.equal(classify('Wi-Fi keeps dropping'), 'network');
  assert.equal(classify('Water dripping from the ceiling'), 'plumbing');
  assert.equal(classify('Way too hot in here'), 'hvac');
});

function smallSite() {
  const ex = extractPlan(drawPlan(), { gap: 3, minStroke: 10 });
  const floors = [1, 2, 3].map(level => ({ level, extraction: ex, planUrl: 'p.png', widthM: 40 }));
  const site = buildSite({ name: 'Test', widthM: 40, floors });
  site.assets = seedAssets(site);
  site.technicians = seedTechnicians(site);
  return site;
}

test('pins by room number, asset key and floor', () => {
  const site = smallSite();
  const idx = indexSite(site);
  const room = site.floors[1].rooms.find(r => r.number);
  assert.equal(pin({ summary: `Leak in ${room.number}` }, site, idx).roomId, room.id);
  const a = site.assets[0];
  assert.equal(pin({ summary: `${a.key} is down` }, site, idx).assetId, a.id);
  assert.equal(pin({ summary: 'something on the 3rd floor' }, site, idx).level, 3);
  assert.equal(pin({ summary: 'nothing useful' }, site, idx).roomId, null);
});

test('clusters tickets served by one switch into one incident and routes it', () => {
  const site = smallSite();
  const rooms = site.floors[0].rooms.filter(r => r.number && r.wing === 'W');
  const now = Date.parse('2026-12-08T12:00:00Z');
  const tickets = rooms.map((r, i) => ({ key: `T-${i}`, summary: `No internet in ${r.number}`, created: new Date(now - i * 600e3).toISOString() }));
  const a = analyze(tickets, site, { now });
  const inc = a.incidents.find(i => i.category === 'network');
  assert.ok(inc, 'incident found');
  assert.equal(inc.tickets.length, rooms.length);
  assert.equal(inc.duplicates.length, rooms.length - 1);
  assert.ok(inc.routing.techId);
});

test('demo stories produce the expected incidents', () => {
  const now = Date.parse('2026-12-08T20:00:00Z');
  const site = smallSite();
  const a = analyze(demoTickets(site, now), site, { now });
  assert.ok(a.incidents.length >= 1);
});

import { demoCompany } from './company.js';
import { plan, offboard, breakdown } from './planner.js';

test('planner: any spec becomes epics, stories, a precedent and a staffed sprint', () => {
  const c = demoCompany();
  const p = plan(c, 'Apple Pay in web checkout\n## Checkout UI\n- Show wallet buttons above the card form\n## Payments API\n- Add a wallet token endpoint with idempotency keys');
  assert.ok(p.items.length >= 4);
  assert.equal(p.precedents[0].title, 'Checkout redesign');
  assert.ok(p.items.every(i => i.assignee && i.reason));
  assert.ok(p.confluence.sections.length >= 4);
  // a one-line spec with no structure still plans
  assert.ok(breakdown('Let users export reports as CSV').epics[0].stories.length >= 1);
});

test('planner: never assigns work to someone on leave for the whole sprint', () => {
  const c = demoCompany();
  const ana = c.people.find(p => p.name === 'Ana Souza');
  ana.leave = [{ from: '2026-12-01', to: '2027-03-01', why: 'Sabbatical' }];
  const p = plan(c, 'Payments API\n- Add refund webhooks to the payments API\n- New ledger table migration');
  assert.ok(p.items.every(i => i.assignee !== ana.id));
});

test('offboarding hands every open ticket to someone still here', () => {
  const c = demoCompany();
  const o = offboard(c, 'p3');
  assert.ok(o.tickets.length > 0 && o.tickets.every(t => t.to && t.to !== 'p3'));
});

test('plan export: Jira CSV has an epic row per epic and a story row per story', async () => {
  const { demoCompany } = await import('./company.js');
  const { plan } = await import('./planner.js');
  const { toJiraCsv, toMarkdown } = await import('./export.js');
  const c = demoCompany();
  const p = plan(c, '# Saved cards\n\n## Checkout\n- Save a card, with "quotes", for next time\n- Remove a saved card');
  const csv = toJiraCsv(p, p.items, c.people).trim().split('\n');
  assert.equal(csv[0].split(',')[0], 'Issue Type');
  const epics = csv.filter(r => r.startsWith('Epic,')).length;
  assert.equal(epics, p.epics.length);
  assert.ok(csv.some(r => r.includes('""quotes""')), 'quotes are escaped');
  const md = toMarkdown(p, p.items, c.people);
  assert.ok(md.startsWith('# Saved cards'));
  assert.equal((md.match(/^## /gm) ?? []).length >= p.epics.length, true);
});

test('searchPeople ranks the strongest match first', async () => {
  const { demoCompany } = await import('./company.js');
  const { searchPeople } = await import('./planner.js');
  const c = demoCompany();
  const r = searchPeople(c, 'kubernetes');
  const first = [...r.entries()].find(([, v]) => v.rank === 1)[0];
  assert.equal(c.people.find(p => p.id === first).skills.kubernetes, 5);
  assert.equal(searchPeople(c, '  '), null);
  assert.equal(searchPeople(c, 'zzzz').size, 0);
});

test('risk explains every point it adds', async () => {
  const { demoCompany } = await import('./company.js');
  const { plan, risk } = await import('./planner.js');
  const c = demoCompany();
  const p = plan(c, '# Apple Pay in checkout\n\n## Checkout UI\n- Show wallet buttons\n- Handle failures\n\n## Payments API\n- Wallet token endpoint');
  const r = risk(c, p);
  assert.ok(['low', 'medium', 'high'].includes(r.level));
  assert.equal(r.reasons.reduce((a, x) => a + x.pts, 0) >= r.score, true);
  const none = risk(c, p, p.items.map(i => ({ ...i, assignee: null })));
  assert.ok(none.score > r.score, 'unassigned work raises risk');
});
