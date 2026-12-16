// Builds the Spec City's demo data from the app's own code run on the demo project, before and after the meeting
// notes are edited, so the local web app can replay the moment new gaps light up. Saved answers only: free, offline.
import fs from 'node:fs';
import { cityData } from '../forge-app/src/drift/city.js';
import { savings } from '../forge-app/src/drift/cost.js';
import { alignment } from '../forge-app/src/drift/score.js';
import demoAnswers from '../forge-app/src/drift/llm/recordings.js';
import { recordedModel } from '../forge-app/src/drift/llm/recorded.js';
import { demoSite } from './demo-site.mjs';

const site = await demoSite({ model: recordedModel(demoAnswers), projectKey: 'ACME' });
await site.pressButtons();
await site.firstCheck();
await site.linkOverdue();

const snapshot = async () => {
  const [links, findings] = await Promise.all([site.store.linksForProject('ACME'), site.store.findingsForProject('ACME')]);
  const tickets = new Map([...site.issues.values()].map(i => [i.key, { summary: i.summary }]));
  return { ...cityData({ links, findings, tickets }), score: alignment({ links, findings }), savings: savings(findings.filter(f => f.status === 'open')) };
};

const before = await snapshot();
await site.editNotes();
const after = await snapshot();
const out = new URL('../web/public/drift-city.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify({ project: 'ACME', note: 'Demo project, checked by the Drift app with saved model answers.', before, after }, null, 1));
console.log(`Spec City demo: ${before.totals.gaps} gaps before the meeting edit, ${after.totals.gaps} after. Score ${before.score.score}% then ${after.score.score}%.`);
