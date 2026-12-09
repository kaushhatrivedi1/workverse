// Workverse's reasoning: pin tickets to places, find root causes, route, and spot repeat failures.
// Deterministic and explainable; every decision carries a `why` string the UI and Rovo agent show.
import { roomById, FLOOR_HEIGHT } from './site.js';

export const CATEGORIES = {
  network: { label: 'Network', skill: 'network', assetTypes: ['switch', 'ap'], words: ['wi-fi', 'wifi', 'wireless', 'internet', 'network', 'ethernet', 'vpn', 'connection', 'disconnect', 'offline', 'no signal', 'teams call', 'zoom drops', 'slow', "can't reach", 'sharepoint', 'timeout', 'times out'] },
  power: { label: 'Power', skill: 'electrical', assetTypes: ['panel', 'ups'], words: ['power', 'outlet', 'socket', 'breaker', 'tripped', 'no electricity', 'flicker', 'lights out', 'blackout', 'ups'] },
  hvac: { label: 'Heating & cooling', skill: 'hvac', assetTypes: ['ahu', 'vav'], words: ['hot', 'cold', 'freezing', 'temperature', 'ac ', 'a/c', 'air con', 'heating', 'thermostat', 'stuffy', 'ventilation', 'hvac', 'sweltering', 'warm', 'vent', 'no air', 'cooling'] },
  plumbing: { label: 'Water & plumbing', skill: 'plumbing', assetTypes: ['riser', 'valve'], words: ['leak', 'water', 'drip', 'flood', 'ceiling stain', 'toilet', 'sink', 'pipe', 'wet'] },
  printer: { label: 'Printing', skill: 'desktop', assetTypes: ['printer'], words: ['printer', 'print', 'paper jam', 'toner', 'scan'] },
  access: { label: 'Access', skill: 'security', assetTypes: ['reader'], words: ['badge', 'door', 'card reader', 'locked out', 'access card', 'keycard'] },
  elevator: { label: 'Elevators', skill: 'elevator', assetTypes: ['elevator'], words: ['elevator', 'lift', 'stuck between'] },
};

export function classify(text) {
  const t = ' ' + text.toLowerCase() + ' ';
  let best = 'other', score = 0;
  for (const [k, c] of Object.entries(CATEGORIES)) {
    const s = c.words.reduce((n, w) => n + (t.includes(w) ? (w.length > 4 ? 2 : 1) : 0), 0);
    if (s > score) { score = s; best = k; }
  }
  return best;
}

const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };

// Find the room (and asset, if named) a ticket is about.
export function pin(ticket, site, idx = indexSite(site)) {
  const text = `${ticket.summary} ${ticket.description ?? ''}`;
  const lower = text.toLowerCase();
  // 1. a named asset ("PRN-1204", "SW-7E")
  for (const m of text.matchAll(/\b([A-Z]{2,4}-\d{1,3}[A-Z]?\d*)\b/g)) {
    const a = idx.assetByKey.get(m[1]);
    if (a) return { roomId: a.roomId, assetId: a.id, level: a.level, confidence: 0.98, why: `names asset ${a.key}` };
  }
  // 2. a room number ("712", "suite 1405")
  for (const m of text.matchAll(/\b(\d{3,4})\b/g)) {
    const r = idx.roomByNumber.get(m[1]);
    if (r) return { roomId: r.id, level: r.level, confidence: 0.95, why: `mentions room ${m[1]}` };
  }
  // 3. a room name or alias ("elevator corridor", "banking hall")
  let named = null;
  for (const [alias, r] of idx.aliases) if (lower.includes(alias) && (!named || alias.length > named[0].length)) named = [alias, r];
  // 4. floor + wing ("7th floor east side")
  const fm = lower.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+floor\b/) || lower.match(/\b(?:floor|level)\s+(\d{1,2})\b/) || lower.match(new RegExp(`\\b(${Object.keys(ORD).join('|')})\\s+floor\\b`));
  const level = fm ? (ORD[fm[1]] ?? Number(fm[1])) : null;
  const wing = /\beast\b/.test(lower) ? 'E' : /\bwest\b/.test(lower) ? 'W' : /\bnorth\b/.test(lower) ? 'N' : null;
  if (named && (!level || named[1].level === level)) return { roomId: named[1].id, level: named[1].level, confidence: 0.85, why: `mentions "${named[0]}"` };
  if (level && idx.levels.has(level)) {
    // "the 12th floor printer": one asset of the right kind on that floor
    const def = CATEGORIES[classify(text)];
    if (def) {
      const hits = [...idx.assetByKey.values()].filter(a => a.level === level && def.assetTypes.includes(a.type) && (!wing || a.key.endsWith(wing) || a.key.includes(level + wing)));
      if (hits.length === 1 || (def.assetTypes.includes('printer') && hits.length)) {
        const a = hits[0];
        return { roomId: a.roomId, assetId: a.id, level, confidence: 0.75, why: `says floor ${level} ${def.label.toLowerCase()}; ${a.key} is the only one there` };
      }
    }
    const pool = idx.rooms.filter(r => r.level === level && (!wing || r.wing === wing) && r.type === 'corridor');
    const any = pool[0] ?? idx.rooms.find(r => r.level === level && (!wing || r.wing === wing));
    if (any) return { roomId: any.id, level, confidence: wing ? 0.6 : 0.45, why: `says floor ${level}${wing ? ' ' + wing.toLowerCase() + ' wing' : ''}; room not named` };
  }
  // 5. the reporter's usual desk, from their past tickets
  if (ticket.reporterRoomId && idx.rooms.find(r => r.id === ticket.reporterRoomId)) {
    return { roomId: ticket.reporterRoomId, confidence: 0.5, why: `reporter's usual location` };
  }
  return { roomId: null, confidence: 0, why: 'no location in the text' };
}

export function indexSite(site) {
  const rooms = [...roomById(site).values()];
  const roomByNumber = new Map(rooms.filter(r => r.number).map(r => [r.number, r]));
  const aliases = new Map();
  for (const r of rooms) for (const a of [r.name, ...(r.aliases ?? [])]) if (a && !/^\d+$/.test(a) && a.length > 3) aliases.set(a.toLowerCase(), r);
  const assetByKey = new Map(site.assets.map(a => [a.key, a]));
  return { rooms, roomById: new Map(rooms.map(r => [r.id, r])), roomByNumber, aliases, assetByKey, levels: new Set(site.floors.map(f => f.level)) };
}

const HOUR = 3600e3;
const dist3 = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]), a[2] - b[2]);
export function roomPos(r, fh = FLOOR_HEIGHT) { return [r.centroid[0], (r.level - 1) * fh, r.centroid[1]]; }

// Group tickets into incidents. A root cause is an asset whose service area covers the tickets;
// tickets in a time episode (gap < episodeGapH) against the same asset become one incident.
export function cluster(tickets, site, { episodeGapH = 12, minTickets = 2 } = {}, idx = indexSite(site)) {
  const enriched = tickets.map(t => {
    const p = t.pin ?? pin(t, site, idx);
    let category = t.category ?? classify(`${t.summary} ${t.description ?? ''}`);
    if (category === 'other' && p.assetId) {
      const type = site.assets.find(a => a.id === p.assetId)?.type;
      category = Object.entries(CATEGORIES).find(([, c]) => c.assetTypes.includes(type))?.[0] ?? category;
    }
    return { ...t, category, pin: p };
  }).sort((a, b) => Date.parse(a.created) - Date.parse(b.created));

  const used = new Set();
  const incidents = [];
  const servedBy = new Map(); // roomId -> assets
  for (const a of site.assets) for (const rid of a.serves ?? []) { if (!servedBy.has(rid)) servedBy.set(rid, []); servedBy.get(rid).push(a); }

  for (const [cat, def] of Object.entries(CATEGORIES)) {
    const pool = enriched.filter(t => t.category === cat && t.pin.roomId);
    // candidate assets: those of matching type serving any ticket's room
    const cands = new Map();
    for (const t of pool) {
      for (const a of servedBy.get(t.pin.roomId) ?? []) if (def.assetTypes.includes(a.type)) {
        if (!cands.has(a.id)) cands.set(a.id, { asset: a, tickets: [] });
        cands.get(a.id).tickets.push(t);
      }
      if (t.pin.assetId) { const a = site.assets.find(x => x.id === t.pin.assetId); if (a) { if (!cands.has(a.id)) cands.set(a.id, { asset: a, tickets: [] }); if (!cands.get(a.id).tickets.includes(t)) cands.get(a.id).tickets.push(t); } }
    }
    // explain the largest groups first; prefer the most specific asset (smallest service area) on ties
    const ranked = [...cands.values()].sort((x, y) => y.tickets.length - x.tickets.length || (x.asset.serves?.length ?? 0) - (y.asset.serves?.length ?? 0));
    for (const { asset, tickets: ts } of ranked) {
      for (const ep of episodes(ts.filter(t => !used.has(t.key)), episodeGapH)) {
        if (ep.length < minTickets) continue;
        // an asset explains a group only if the group is not better explained by a smaller sibling
        ep.forEach(t => used.add(t.key));
        incidents.push(makeIncident(cat, ep, asset, site, idx, `${ep.length} ${def.label.toLowerCase()} tickets from ${new Set(ep.map(t => t.pin.roomId)).size} rooms all served by ${asset.key} (${asset.name})`));
      }
    }
    // leftovers: spatial + temporal clusters with no known shared asset
    const rest = pool.filter(t => !used.has(t.key));
    for (const ep of episodes(rest, episodeGapH)) {
      const groups = spatialGroups(ep, idx, site, cat === 'plumbing' ? 14 : 18, cat === 'plumbing');
      for (const g of groups) if (g.length >= minTickets + 1) {
        g.forEach(t => used.add(t.key));
        incidents.push(makeIncident(cat, g, null, site, idx, `${g.length} ${def.label.toLowerCase()} tickets close together in space and time; no single asset serves all of them${cat === 'plumbing' ? ' (stacked vertically: likely a riser above)' : ''}`));
      }
    }
  }
  incidents.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  incidents.forEach((inc, i) => (inc.id = `INC-${String(i + 1).padStart(3, '0')}`));
  return { tickets: enriched, incidents, loose: enriched.filter(t => !used.has(t.key)) };
}

function episodes(ts, gapH) {
  const sorted = [...ts].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  const out = [];
  let cur = [];
  for (const t of sorted) {
    if (cur.length && Date.parse(t.created) - Date.parse(cur[cur.length - 1].created) > gapH * HOUR) { out.push(cur); cur = []; }
    cur.push(t);
  }
  if (cur.length) out.push(cur);
  return out;
}

function spatialGroups(ts, idx, site, radius, vertical) {
  const pos = t => roomPos(idx.roomById.get(t.pin.roomId), site.floorHeight);
  const groups = [];
  for (const t of ts) {
    const p = pos(t);
    const near = g => g.some(u => {
      const q = pos(u);
      return vertical ? Math.hypot(p[0] - q[0], p[2] - q[2]) < radius && Math.abs(p[1] - q[1]) <= site.floorHeight * 3.1 : dist3(p, q) < radius;
    });
    const g = groups.find(near);
    if (g) g.push(t); else groups.push([t]);
  }
  return groups;
}

function makeIncident(category, tickets, asset, site, idx, why) {
  const sorted = [...tickets].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  const rooms = [...new Set(sorted.map(t => t.pin.roomId))];
  const open = sorted.some(t => !t.resolved);
  let origin;
  if (asset) origin = [asset.position[0], (asset.level - 1) * site.floorHeight, asset.position[1]];
  else if (category === 'plumbing') {
    // water flows down: the source is at or above the highest affected room
    const top = sorted.map(t => idx.roomById.get(t.pin.roomId)).sort((a, b) => b.level - a.level)[0];
    origin = roomPos(top, site.floorHeight);
  } else {
    const ps = rooms.map(r => roomPos(idx.roomById.get(r), site.floorHeight));
    origin = ps.reduce((a, p) => a.map((v, i) => v + p[i] / ps.length), [0, 0, 0]);
  }
  // how it spread: first report per floor, in order
  const firstByLevel = new Map();
  for (const t of sorted) { const l = idx.roomById.get(t.pin.roomId).level; if (!firstByLevel.has(l)) firstByLevel.set(l, t.created); }
  const spread = [...firstByLevel.entries()].map(([level, at]) => ({ level, at }));
  const t0 = Date.parse(sorted[0].created);
  const story = spread.length > 1
    ? `First report on level ${spread[0].level}; then ${spread.slice(1).map(s => `level ${s.level} (+${dur(Date.parse(s.at) - t0)})`).join(', ')}.`
    : `${sorted.length} reports on level ${spread[0].level} within ${dur(Date.parse(sorted.at(-1).created) - t0)}.`;
  const topRoom = idx.roomById.get(rooms.map(r => idx.roomById.get(r)).sort((a, b) => b.level - a.level)[0].id);
  return {
    category,
    spread,
    story,
    nextStep: nextStep(category, asset, topRoom),
    title: asset ? `${asset.name} (${asset.key})` : `${CATEGORIES[category].label} problem near ${idx.roomById.get(rooms[0]).name}`,
    rootCause: asset ? { assetId: asset.id, key: asset.key, confidence: Math.min(0.97, 0.6 + 0.04 * sorted.length) } : null,
    why,
    primary: sorted[0].key,
    duplicates: sorted.slice(1).map(t => t.key),
    tickets: sorted.map(t => t.key),
    rooms,
    levels: [...new Set(rooms.map(r => idx.roomById.get(r).level))].sort((a, b) => a - b),
    origin,
    start: sorted[0].created,
    end: sorted[sorted.length - 1].created,
    resolvedAt: open ? null : sorted.map(t => t.resolved).sort().at(-1),
    status: open ? 'open' : 'resolved',
  };
}

function dur(ms) {
  const m = Math.round(ms / 60e3);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

function nextStep(category, asset, topRoom) {
  if (asset) {
    const k = asset.key;
    return {
      switch: `Check power and the uplink on ${k}. If it is dead, patch the wing over to the spare switch, then replace it.`,
      ap: `Reboot ${k} from the controller or reseat its PoE cable.`,
      ahu: `Inspect ${k}: supply fan, belt, chilled-water valve and filters. Every floor it serves stays warm until it is back.`,
      vav: `Check the damper actuator and thermostat on ${k}.`,
      printer: `Swap ${k} for a loaner and log the fault code with the vendor.`,
      panel: `Reset the tripped breaker in ${k} and find the overloaded circuit before the next trip.`,
    }[asset.type] ?? `Inspect ${k}.`;
  }
  if (category === 'plumbing') return `Water runs down: start at ${topRoom.name} on level ${topRoom.level}, check fixtures and the riser above it, and shut the floor valve if it is still running.`;
  return `Walk the affected rooms; no single asset serves all of them.`;
}

// Pick the nearest free technician with the right skill.
export function route(incident, site, { busy = {} } = {}, idx = indexSite(site)) {
  const skill = CATEGORIES[incident.category]?.skill;
  const options = site.technicians.filter(t => t.skills.includes(skill)).map(t => {
    const r = idx.roomById.get(t.roomId);
    const p = r ? roomPos(r, site.floorHeight) : [0, 0, 0];
    const floors = Math.abs(p[1] - incident.origin[1]) / site.floorHeight;
    const walk = Math.hypot(p[0] - incident.origin[0], p[2] - incident.origin[2]) + floors * 9; // a floor by elevator ~ 9 m of walking
    const load = busy[t.id] ?? 0;
    return { tech: t, walkM: Math.round(walk), floors: Math.round(floors), load, score: walk + load * 40, from: r?.name ?? '?' };
  }).sort((a, b) => a.score - b.score);
  if (!options.length) return { techId: null, why: `nobody on site has the ${skill} skill`, options: [] };
  const best = options[0];
  return {
    techId: best.tech.id,
    why: `${best.tech.name} has ${skill}, is ${best.walkM} m away${best.floors ? ` (${best.floors} floor${best.floors > 1 ? 's' : ''})` : ''} in ${best.from}${best.load ? `, ${best.load} open job${best.load > 1 ? 's' : ''}` : ', no open jobs'}`,
    options: options.slice(0, 3).map(o => ({ techId: o.tech.id, walkM: o.walkM, load: o.load })),
  };
}

// Assets that keep causing incidents.
export function repeats(incidents, site, { now = Date.now(), days = 90, threshold = 3 } = {}) {
  const since = now - days * 24 * HOUR;
  const byAsset = new Map();
  for (const i of incidents) if (i.rootCause && Date.parse(i.start) >= since) {
    if (!byAsset.has(i.rootCause.assetId)) byAsset.set(i.rootCause.assetId, []);
    byAsset.get(i.rootCause.assetId).push(i);
  }
  return [...byAsset.entries()].filter(([, l]) => l.length >= threshold).map(([assetId, l]) => {
    const a = site.assets.find(x => x.id === assetId);
    return { assetId, key: a.key, name: a.name, count: l.length, incidents: l.map(i => i.id), why: `${l.length} incidents in ${days} days (${l.map(i => i.start.slice(5, 10)).join(', ')}); consider replacing ${a.key}` };
  }).sort((a, b) => b.count - a.count);
}

// Everything the UI needs, in one pass.
export function analyze(tickets, site, { now = Date.now() } = {}) {
  const idx = indexSite(site);
  const { tickets: ts, incidents, loose } = cluster(tickets, site, {}, idx);
  const busy = {};
  for (const inc of incidents) {
    if (inc.status !== 'open') continue;
    inc.routing = route(inc, site, { busy }, idx);
    if (inc.routing.techId) busy[inc.routing.techId] = (busy[inc.routing.techId] ?? 0) + 1;
  }
  return { tickets: ts, incidents, loose, repeats: repeats(incidents, site, { now }) };
}
