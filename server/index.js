// Workverse local API. No dependencies: node server/index.js
// Tickets come from your JSM site when .env has JSM_* set; otherwise from the built-in demo generator.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../brain/agent.js';
import { demoTickets } from '../brain/demo.js';
import { fetchJsmTickets, jsmConfigured, applyIncident } from './jsm.js';
import { labelRooms, visionConfigured } from './vision.js';
import { fileName as safe, refuse, scanPatch } from './guard.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(path.join(root, '.env'));
const PORT = Number(process.env.PORT ?? 8790);
const sitesDir = path.join(root, 'data', 'sites');
fs.mkdirSync(sitesDir, { recursive: true });
// demo clock: the story's "now" is when the server started, so live incidents are always live
const DEMO_NOW = Date.now();

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(body)); };
const MAX_BODY = 40e6; // a building with its floor plans
const readBody = req => new Promise((ok, fail) => { let b = ''; req.on('error', fail); req.on('data', c => { b += c; if (b.length > MAX_BODY) { fail(Object.assign(new Error('That is too big.'), { status: 413 })); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { fail(e); } }); });
const siteFile = id => path.join(sitesDir, `${safe(id).replace(/\./g, '')}.json`);
const loadSite = id => {
  if (!fs.existsSync(siteFile(id))) throw Object.assign(new Error('No building with that id.'), { status: 404 });
  return JSON.parse(fs.readFileSync(siteFile(id), 'utf8'));
};

async function tickets(site) {
  if (jsmConfigured()) return { source: 'jsm', now: Date.now(), tickets: await fetchJsmTickets() };
  return { source: 'demo', now: DEMO_NOW, tickets: demoTickets(site, DEMO_NOW) };
}

const routes = {
  'GET /api/health': async () => ({ ok: true, jsm: jsmConfigured(), vision: visionConfigured() }),
  'GET /api/sites': async () => fs.readdirSync(sitesDir).filter(f => f.endsWith('.json')).map(f => {
    const s = JSON.parse(fs.readFileSync(path.join(sitesDir, f), 'utf8'));
    return { id: s.id, name: s.name, address: s.address, floors: s.floors.length, rooms: s.floors.reduce((n, f) => n + f.rooms.length, 0), assets: s.assets.length };
  }),
  'GET /api/site': async q => loadSite(q.get('id')),
  'PUT /api/site': async (q, body) => {
    // uploaded plan images are stored as files next to the site, not inside its JSON
    if (body.planImages) {
      const dir = path.join(sitesDir, `${safe(body.id)}-plans`);
      fs.mkdirSync(dir, { recursive: true });
      for (const [k, url] of Object.entries(body.planImages)) {
        const [, ext, b64] = url.match(/^data:image\/(png|jpeg);base64,(.*)$/) ?? [];
        if (!b64) continue;
        fs.writeFileSync(path.join(dir, `${safe(k)}.${ext === 'jpeg' ? 'jpg' : 'png'}`), Buffer.from(b64, 'base64'));
        for (const f of body.floors) if (f.planUrl === `plan:${k}`) f.planUrl = `/api/plan?site=${safe(body.id)}&p=${safe(k)}.${ext === 'jpeg' ? 'jpg' : 'png'}`;
      }
      delete body.planImages;
    }
    fs.writeFileSync(siteFile(body.id), JSON.stringify(body));
    return { saved: body.id };
  },
  'GET /api/analysis': async q => {
    const site = loadSite(q.get('id'));
    const t = await tickets(site);
    const a = analyze(t.tickets, site, { now: t.now });
    return { source: t.source, now: t.now, ...a };
  },
  'POST /api/vision/label': async (q, body) => labelRooms(body),
  'POST /api/jsm/apply': async (q, body) => applyIncident(body),
};

// what a page gets to know about an error: our own messages, not file paths or stack traces
const failed = (res, e) => { console.error(e); json(res, e.status ?? 500, { error: e.status ? e.message : 'Something went wrong. The server log says what.' }); };

async function handle(req, res) {
  const no = refuse(req);
  if (no) return json(res, 403, { error: no });
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/api/plan') {
    const file = path.join(sitesDir, `${safe(url.searchParams.get('site'))}-plans`, safe(url.searchParams.get('p')));
    if (!fs.existsSync(file)) return json(res, 404, { error: 'no plan' });
    res.writeHead(200, { 'content-type': file.endsWith('.jpg') ? 'image/jpeg' : 'image/png', 'cache-control': 'max-age=3600' });
    return fs.createReadStream(file).pipe(res);
  }
  // phone room scans: raw file upload, stored next to the site, placement kept in site.scans
  const SCAN_TYPES = { glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'text/plain', usdz: 'model/vnd.usdz+zip', ply: 'application/octet-stream' };
  if (url.pathname === '/api/scan') {
    const site = safe(url.searchParams.get('site'));
    const dir = path.join(sitesDir, `${site}-scans`);
    try {
      if (req.method === 'GET') {
        const file = path.join(dir, safe(url.searchParams.get('file')));
        if (!fs.existsSync(file)) return json(res, 404, { error: 'no scan' });
        res.writeHead(200, { 'content-type': SCAN_TYPES[file.split('.').pop()] ?? 'application/octet-stream' });
        return fs.createReadStream(file).pipe(res);
      }
      const room = safe(url.searchParams.get('room'));
      const s = loadSite(site);
      s.scans = Object.assign(Object.create(null), s.scans); // a room can't be named after something built in
      if (req.method === 'POST') {
        const ext = safe(url.searchParams.get('ext')).toLowerCase();
        if (!SCAN_TYPES[ext]) return json(res, 400, { error: `Unsupported scan type .${ext}. Use USDZ, GLB, glTF, OBJ or PLY.` });
        const chunks = [];
        let size = 0;
        for await (const c of req) { size += c.length; if (size > 150e6) return json(res, 413, { error: 'Scan is over 150 MB' }); chunks.push(c); }
        fs.mkdirSync(dir, { recursive: true });
        const file = `${room}.${ext}`;
        fs.writeFileSync(path.join(dir, file), Buffer.concat(chunks));
        s.scans[room] = { file, format: ext, url: `/api/scan?site=${site}&file=${file}`, rotationY: 0, scale: null, offset: [0, 0], name: safe(url.searchParams.get('name') ?? file), added: new Date().toISOString() };
      } else if (req.method === 'PATCH') {
        const body = await readBody(req);
        if (!s.scans[room]) return json(res, 404, { error: 'no scan' });
        if (body.remove) { fs.rmSync(path.join(dir, safe(s.scans[room].file)), { force: true }); delete s.scans[room]; } else Object.assign(s.scans[room], scanPatch(body));
      }
      fs.writeFileSync(siteFile(site), JSON.stringify(s));
      return json(res, 200, { scans: s.scans });
    } catch (e) { return failed(res, e); }
  }
  const handler = routes[`${req.method} ${url.pathname}`];
  if (!handler) return json(res, 404, { error: 'not found' });
  try {
    const body = req.method === 'GET' ? {} : await readBody(req);
    json(res, 200, await handler(url.searchParams, body));
  } catch (e) { failed(res, e); }
}

// 127.0.0.1: only this computer, not everyone on the same Wi-Fi
http.createServer((req, res) => handle(req, res).catch(e => failed(res, e))).listen(PORT, '127.0.0.1', () => console.log(`workverse api on http://localhost:${PORT} · tickets from ${jsmConfigured() ? 'JSM' : 'demo generator'} · vision ${visionConfigured() ? 'on' : 'off (local extraction only)'}`));

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
