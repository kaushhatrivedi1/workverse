import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../brain/agent.js';
import { memoryBackend } from '../drift/memory-backend.js';
import { adfText, withSeedTimes } from '../jira-text.js';
import { fakeSite } from './fake-site.js';
import { seedCompany } from './seed.js';
import { DESK, loadSampleSite } from './site.js';

const building = JSON.parse(fs.readFileSync(new URL('../../../data/sites/dime.json', import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-18T09:00:00.000Z');

async function load({ site = fakeSite({ projects: [DESK.key] }), budgetMs = 60_000, backend = memoryBackend(), jira = site.jira } = {}) {
  const stored = [], desks = [];
  const step = () => loadSampleSite({ jira, backend, building, storeBuilding: async b => { stored.push(b); }, useDesk: async (...a) => { desks.push(a); }, now: NOW, budgetMs });
  let r, steps = 0;
  do { r = await step(); steps++; } while (!r.complete && steps < 200);
  return { site, stored, desks, last: r, steps, step, backend };
}
// the way Site reads tickets back (index.js)
const readBack = site => [...site.issues.values()].map(i => withSeedTimes({ key: i.key, summary: i.fields.summary, description: adfText(i.fields.description), created: i.fields.created, resolved: i.fields.resolutiondate }));

test('loads the building and its tickets in steps, and Site finds the live incidents in what Jira holds', async () => {
  const { site, stored, desks, last, steps } = await load({ budgetMs: -1 });
  assert.ok(steps > 2, 'a tiny time budget means several short calls');
  assert.equal(last.made, last.total);
  assert.equal(stored.length, 1, 'the building is stored once');
  const first = name => name.split(' ')[0];
  const onProjects = new Set(seedCompany().people.map(p => first(p.name)));
  assert.deepEqual(stored[0].technicians.filter(t => onProjects.has(first(t.name))), [], 'the help desk has its own people');
  assert.deepEqual(desks, [['dime', 'DESK']], 'Site reads this project from now on');
  assert.equal(site.issues.size, 72);
  const tickets = readBack(site);
  assert.ok(tickets.every(t => !t.description.includes('[seeded')), 'dates are read from the footer, which is not shown');
  const { incidents } = analyze(tickets, building, { now: NOW });
  const open = incidents.filter(i => i.status === 'open' && i.tickets.length > 2);
  assert.ok(open.length >= 3, `the failing switch, the cooling and the leak are found (${open.map(i => i.title).join('; ')})`);
});

test('a workflow that needs a form to close a ticket does not stop the load; the ticket still reads as fixed', async () => {
  const site = fakeSite({ projects: [DESK.key] });
  const jira = { ...site.jira, moveTo: async () => { throw Object.assign(new Error('Resolution is required'), { status: 400 }); } };
  const { last } = await load({ site, jira });
  assert.ok(last.complete);
  assert.equal(last.leftOpen, 44);
  assert.equal(readBack(site).filter(t => t.resolved).length, 44);
});

test('when Jira is busy it stops, and the next step carries on without writing anything twice', async () => {
  const site = fakeSite({ projects: [DESK.key] });
  let busy = true;
  const jira = { ...site.jira, moveTo: async (...a) => { if (busy) throw Object.assign(new Error('Too many requests'), { status: 429 }); return site.jira.moveTo(...a); } };
  const backend = memoryBackend();
  await assert.rejects(load({ site, jira, backend }), /Too many requests/);
  busy = false;
  const { last } = await load({ site, jira, backend });
  assert.ok(last.complete && last.leftOpen === 0);
  assert.equal(site.issues.size, 72);
});

test('says which project to create when it is missing', async () => {
  await assert.rejects(load({ site: fakeSite() }), /Harbourline Service Desk, key DESK/);
});
