// Seed your JSM project with the Dime Building ticket history, then optionally play the live stories in real time.
//   node scripts/seed-jsm.mjs            # history + live tickets at once
//   node scripts/seed-jsm.mjs --live 6   # history now, then the live incidents unfold over 6 minutes (good for a demo video)
// Needs JSM_SITE, JSM_EMAIL, JSM_TOKEN, JSM_PROJECT in .env.
import fs from 'node:fs';
import path from 'node:path';
import { demoTickets } from '../brain/demo.js';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
for (const line of fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n') : []) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const { jsmConfigured, createIssue, resolveIssue } = await import('../server/jsm.js');
if (!jsmConfigured()) { console.error('Fill JSM_SITE, JSM_EMAIL, JSM_TOKEN and JSM_PROJECT in .env first (see SETUP.md).'); process.exit(1); }

const liveIdx = process.argv.indexOf('--live');
const liveMinutes = liveIdx > 0 ? Number(process.argv[liveIdx + 1] ?? 6) : 0;
const site = JSON.parse(fs.readFileSync(path.join(root, 'data/sites/dime.json'), 'utf8'));
const now = Date.now();
const tickets = demoTickets(site, now);
const LIVE_WINDOW = 30 * 3600e3; // tickets from the last 30 h are "live" stories
const history = tickets.filter(t => now - Date.parse(t.created) > LIVE_WINDOW || t.resolved);
const live = tickets.filter(t => !history.includes(t));

async function send(t, createdIso) {
  const footer = `[seeded: reported ${createdIso}${t.resolved ? ` resolved ${t.resolved}` : ''}]`;
  const r = await createIssue({ summary: t.summary, description: t.description, footer });
  if (t.resolved) await resolveIssue(r.key).catch(() => {});
  console.log(`${r.key}  ${t.summary}`);
}

console.log(`Creating ${history.length} historical tickets…`);
for (const t of history) await send(t, t.created);

if (!liveMinutes) {
  console.log(`Creating ${live.length} live tickets…`);
  for (const t of live) await send(t, t.created);
} else {
  // compress the last 30 h into the chosen number of minutes, in order
  const t0 = Math.min(...live.map(t => Date.parse(t.created)));
  const span = now - t0;
  const start = Date.now();
  console.log(`Playing ${live.length} live tickets over ${liveMinutes} min…`);
  for (const t of live.sort((a, b) => Date.parse(a.created) - Date.parse(b.created))) {
    const at = start + ((Date.parse(t.created) - t0) / span) * liveMinutes * 60e3;
    await new Promise(r => setTimeout(r, Math.max(0, at - Date.now())));
    await send(t, new Date().toISOString());
  }
}
console.log('Done. Open Workverse to see them pinned and grouped.');
