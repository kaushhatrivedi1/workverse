// Push the building into JSM Assets: an object schema "Workverse" with Building, Floor, Room and Equipment types,
// one object per floor, room and asset. Re-running updates nothing that already exists (matched by Name).
//   node scripts/sync-assets.mjs [siteId]      (default: dime)
// Needs JSM_SITE, JSM_EMAIL, JSM_TOKEN in .env and Assets enabled on the site.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
for (const line of fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n') : []) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const { JSM_SITE, JSM_EMAIL, JSM_TOKEN } = process.env;
if (!JSM_SITE || !JSM_EMAIL || !JSM_TOKEN) { console.error('Fill JSM_SITE, JSM_EMAIL and JSM_TOKEN in .env first.'); process.exit(1); }
const auth = 'Basic ' + Buffer.from(`${JSM_EMAIL}:${JSM_TOKEN}`).toString('base64');
const siteHost = JSM_SITE.replace(/^https?:\/\//, '').replace(/\/$/, '');

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { authorization: auth, accept: 'application/json', 'content-type': 'application/json', ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${url} → ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

const site = JSON.parse(fs.readFileSync(path.join(root, 'data/sites', `${process.argv[2] ?? 'dime'}.json`), 'utf8'));
const ws = await call(`https://${siteHost}/rest/servicedeskapi/assets/workspace`);
const wid = ws.values?.[0]?.workspaceId;
if (!wid) { console.error('No Assets workspace on this site. Turn on Assets in Jira Service Management first.'); process.exit(1); }
const A = `https://api.atlassian.com/jsm/assets/workspace/${wid}/v1`;

// schema
const schemas = await call(`${A}/objectschema/list`);
let schema = schemas.values.find(s => s.objectSchemaKey === 'SITE');
schema ??= await call(`${A}/objectschema/create`, { method: 'POST', body: JSON.stringify({ name: 'Workverse', objectSchemaKey: 'SITE', description: 'Buildings, floors, rooms and equipment from Workverse' }) });
const icons = await call(`${A}/icon/global`);
const icon = name => (icons.find(i => i.name.toLowerCase().includes(name)) ?? icons[0]).id;

// object types with their extra text attributes
const types = await call(`${A}/objectschema/${schema.id}/objecttypes/flat`);
async function type(name, iconName, attrs, parent) {
  let t = types.find(x => x.name === name);
  t ??= await call(`${A}/objecttype/create`, { method: 'POST', body: JSON.stringify({ name, objectSchemaId: schema.id, iconId: icon(iconName), ...(parent ? { parentObjectTypeId: parent.id } : {}) }) });
  const existing = await call(`${A}/objecttype/${t.id}/attributes`);
  for (const a of attrs) if (!existing.find(e => e.name === a)) existing.push(await call(`${A}/objecttypeattribute/${t.id}`, { method: 'POST', body: JSON.stringify({ name: a, type: 0, defaultTypeId: 0 }) }));
  t.attrs = Object.fromEntries(existing.map(e => [e.name, e.id]));
  return t;
}
const Building = await type('Building', 'building', ['Address', 'Workverse id']);
const Floor = await type('Floor', 'floor', ['Level', 'Building']);
const Room = await type('Room', 'room', ['Level', 'Wing', 'Room type', 'Area m2', 'Workverse id']);
const Equip = await type('Equipment', 'server', ['Asset key', 'Equipment type', 'Level', 'Installed', 'Serves rooms', 'Workverse id']);

async function upsert(t, name, values) {
  const q = await call(`${A}/object/aql`, { method: 'POST', body: JSON.stringify({ qlQuery: `objectTypeId = ${t.id} AND Name = "${name.replace(/"/g, '')}"` }) });
  if (q.values?.length) return q.values[0];
  const attributes = Object.entries({ Name: name, ...values }).filter(([k]) => t.attrs[k]).map(([k, v]) => ({ objectTypeAttributeId: t.attrs[k], objectAttributeValues: [{ value: String(v) }] }));
  return call(`${A}/object/create`, { method: 'POST', body: JSON.stringify({ objectTypeId: t.id, attributes }) });
}

await upsert(Building, site.name, { Address: site.address ?? '', 'Workverse id': site.id });
let n = 0;
for (const f of site.floors) {
  await upsert(Floor, `${site.name} · ${f.name}`, { Level: f.level, Building: site.name });
  for (const r of f.rooms) { await upsert(Room, `${r.name} (L${f.level})`, { Level: f.level, Wing: r.wing, 'Room type': r.type, 'Area m2': Math.round(r.area), 'Workverse id': r.id }); n++; }
  process.stdout.write(`\rLevel ${f.level}: ${n} rooms synced`);
}
for (const a of site.assets) await upsert(Equip, `${a.key} ${a.name}`, { 'Asset key': a.key, 'Equipment type': a.type, Level: a.level, Installed: a.installed, 'Serves rooms': a.serves.length, 'Workverse id': a.id });
console.log(`\nDone: ${site.floors.length} floors, ${n} rooms, ${site.assets.length} pieces of equipment in Assets schema "Workverse".`);
