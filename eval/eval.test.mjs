import test from 'node:test';
import assert from 'node:assert/strict';
import { adfLines } from '../forge-app/src/drift/adf.js';
import { pageSections } from '../forge-app/src/drift/analyse.js';
import { requestKey } from '../forge-app/src/drift/llm/recorded.js';
import { suggestSection } from '../forge-app/src/drift/suggest.js';
import { pageAdf, ticketDescription } from '../forge-app/src/demo-data/render.js';
import { expected, specPage, tickets } from '../forge-app/src/demo-data/scenario.js';
import { demoSite } from './demo-site.mjs';
import { harmless } from './harmless.mjs';
import { score } from './score.mjs';

test('every site asks the same questions, so one set of saved answers fits them all', async () => {
  const walk = async options => {
    const asked = new Set();
    // pretend the model finds one decision that affects the sixth ticket, so later prompts include it
    const decision = { line: 'N5', kind: 'decision', ticket: 'T6', ticketQuote: '', summary: 'x', proposedEdit: 'y', question: '', confidence: 'high' };
    const site = await demoSite({ ...options, model: async r => { asked.add(requestKey(r)); return JSON.stringify({ lines: [], questions: [], changes: [decision] }); } });
    await site.pressButtons();
    await site.firstCheck();
    await site.linkOverdue();
    await site.editNotes();
    return asked;
  };
  const here = await walk({});
  assert.ok(here.size >= 16);
  assert.deepEqual(await walk({ projectKey: 'ACME', firstNumber: 97, site: 'https://acme.atlassian.net' }), here);
});

test('every demo ticket gets the right suggestion', () => {
  const sections = pageSections({ adf: pageAdf(specPage.blocks) });
  const suggest = t => suggestSection([t.summary, ...adfLines(ticketDescription(t))].join('\n'), sections)?.heading;
  for (const t of tickets.filter(x => x.section)) assert.equal(suggest(t), t.section, t.ref);
  assert.equal(suggest(tickets.find(t => t.ref === 'overdue')), 'Invoice list');
  assert.equal(suggest(tickets.find(t => t.ref === 'statement')), undefined);
});

test('the score counts catches, misses and false alarms', () => {
  const finding = (ref, quote) => ({ ref, type: 'spec_mismatch', evidence: [{ quote }] });
  const [pdf, gst] = expected.filter(e => e.ref === 'export' && e.type === 'spec_mismatch');
  const r = score([pdf, gst], [finding('export', pdf.quote), finding('mfa', gst.quote)]);
  assert.deepEqual([r.caught, r.missed, r.falseAlarms.map(f => f.ref)], [[pdf], [gst], ['mfa']]);
});

test('every harmless edit applies to the demo, and formatting ones never reach the model', async () => {
  let calls = 0;
  const free = [];
  for (const { page, what, edit } of harmless) {
    const site = await demoSite({ model: async () => { calls++; return JSON.stringify({ lines: [], questions: [], changes: [] }); } });
    await site.firstCheck();
    edit(site.pages.get(site[page]).adf);
    calls = 0;
    await site.recheck(site[page]);
    if (!calls) free.push(what);
  }
  assert.equal(harmless.length, 15);
  assert.deepEqual(free, harmless.slice(0, 9).map(h => h.what));
});
