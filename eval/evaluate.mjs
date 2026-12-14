// The evaluation: does the app find the planted gaps, and does it stay quiet when an edit changes nothing?
//   npm run evaluate            score the saved answers. Free, and gives the same result every time
//   npm run evaluate -- --ask   ask Gemini for anything without a saved answer (needs GEMINI_API_KEY in .env)
// `npm run dryrun` comes first: it makes the saved answers for the demo itself. This adds those for the harmless edits.
import fs from 'node:fs';
import demoAnswers from '../forge-app/src/drift/llm/recordings.js';
import { NoRecording, recordedModel } from '../forge-app/src/drift/llm/recorded.js';
import { expected } from '../forge-app/src/demo-data/scenario.js';
import { geminiKey, savingModel } from './answers.mjs';
import { demoSite } from './demo-site.mjs';
import { geminiModel, geminiName } from './gemini.mjs';
import { harmless } from './harmless.mjs';
import { split } from './score.mjs';

// kept apart from the demo's answers so they aren't shipped inside the app
const file = new URL('harmless-answers.json', import.meta.url);
const extra = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
const saved = { ...demoAnswers, ...extra };
const asking = process.argv.includes('--ask');
const run = savingModel({ saved, ask: asking ? geminiModel(geminiKey()) : recordedModel(saved) });

async function loaded() {
  const site = await demoSite({ model: run.model });
  await site.pressButtons();
  await site.firstCheck();
  await site.linkOverdue();
  if (run.stopped) throw run.stopped;
  return site;
}
const pad = (text, n) => String(text).padEnd(n);

try {
  const site = await loaded();
  const start = await site.findings();
  const before = new Set(start.map(f => f.id));
  await site.editNotes();
  const parts = [
    ['Demo as loaded', split(expected.filter(e => !e.live), start, expected)],
    ['After the notes are edited', split(expected.filter(e => e.live), (await site.findings()).filter(f => !before.has(f.id)), expected)],
  ];

  console.log('Harmless edits');
  let noisy = 0;
  for (const { page, what, edit } of harmless) {
    const s = await loaded();
    const had = new Set((await s.findings()).map(f => f.id));
    const asked = Object.keys(run.answers).length;
    edit(s.pages.get(s[page]).adf);
    await s.recheck(s[page]);
    const raised = (await s.findings()).filter(f => !had.has(f.id));
    if (raised.length) noisy++;
    const needed = Object.keys(run.answers).length - asked;
    console.log(`  ${pad(raised.length ? 'ALARM' : 'quiet', 6)} ${pad(what, 44)} ${needed ? `${needed} AI calls` : 'no AI call'}`);
    for (const f of raised) console.log(`         ${f.ref} (${f.type}): ${f.summary}`);
  }

  const sum = (key, of = parts) => of.reduce((n, [, r]) => n + r[key].length, 0);
  console.log('\nPlanted gaps');
  for (const [title, r] of parts) {
    console.log(`  ${pad(title, 28)} caught ${r.caught.length} of ${r.caught.length + r.missed.length}, ${r.wrong.length} false alarms, ${r.opinions.length} other questions`);
    for (const e of r.missed) console.log(`    missed: ${e.ref} (${e.type}): ${e.gap}`);
    for (const f of r.wrong) console.log(`    false alarm: ${f.ref} (${f.type}): ${f.summary}`);
  }
  console.log('\nBy type');
  for (const type of new Set(expected.map(e => e.type))) {
    const of = key => parts.flatMap(([, r]) => r[key]).filter(x => x.type === type).length;
    console.log(`  ${pad(type, 20)} caught ${of('caught')} of ${of('caught') + of('missed')}, ${of('wrong')} false alarms`);
  }
  console.log(`\nResult: caught ${sum('caught')} of ${sum('caught') + sum('missed')} planted gaps, ${sum('wrong')} false alarms on correct tickets.`);
  console.log(`        ${harmless.length - noisy} of ${harmless.length} harmless edits stayed quiet.`);
  console.log(asking ? `        ${run.calls} new calls to ${geminiName}.` : '        Scored from saved answers.');
} catch (e) {
  console.error(e instanceof NoRecording ? 'Some answers are missing. Run `npm run dryrun`, then `npm run evaluate -- --ask`.' : `\nStopped: ${e.message}`);
  process.exitCode = 1;
}
if (asking) { // keep what we got even if it stopped half way: calls are limited
  const mine = { ...(run.stopped ? extra : {}), ...Object.fromEntries(Object.entries(run.answers).filter(([k]) => !(k in demoAnswers))) };
  fs.writeFileSync(file, `${JSON.stringify(mine, null, 2)}\n`);
}
