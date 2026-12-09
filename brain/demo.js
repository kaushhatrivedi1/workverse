// Demo operations data for a real building: assets placed on the extracted rooms, a technician roster,
// and 90 days of service-desk tickets written the way people actually write them.
// The same generator seeds a real JSM site (scripts/seed-jsm.mjs), so the web app and Jira agree.

const HOUR = 3600e3, DAY = 24 * HOUR;

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

export function seedAssets(site) {
  const assets = [];
  const add = a => { a.id = a.key; assets.push(a); return a; };
  const top = Math.max(...site.floors.map(f => f.level));
  for (const f of site.floors) {
    const usable = f.rooms.filter(r => r.type !== 'service');
    const wings = groupBy(f.rooms, r => r.wing);
    for (const [wing, rooms] of Object.entries(wings)) {
      if (rooms.length < 3) continue;
      const closet = rooms.filter(r => r.type === 'service').sort((a, b) => a.area - b.area)[0] ?? rooms[0];
      add({ key: `SW-${f.level}${wing}`, name: `Access switch, level ${f.level} ${wingName(wing)} wing`, type: 'switch', level: f.level, roomId: closet.id, position: closet.centroid, serves: rooms.map(r => r.id), skill: 'network', installed: '2017-03-01' });
      // access points: chunks of ~6 rooms ordered front-to-back
      const sorted = rooms.filter(r => r.type !== 'service').sort((a, b) => a.centroid[1] - b.centroid[1]);
      for (let i = 0, n = 1; i < sorted.length; i += 6, n++) {
        const chunk = sorted.slice(i, i + 6);
        const c = mean(chunk.map(r => r.centroid));
        add({ key: `AP-${f.level}${wing}${n}`, name: `Wi-Fi access point ${n}, level ${f.level} ${wingName(wing)}`, type: 'ap', level: f.level, roomId: nearest(chunk, c).id, position: c, serves: chunk.map(r => r.id), skill: 'network', installed: '2021-06-01' });
      }
      add({ key: `VAV-${f.level}${wing}`, name: `Air terminal, level ${f.level} ${wingName(wing)}`, type: 'vav', level: f.level, roomId: closet.id, position: closet.centroid, serves: rooms.map(r => r.id), skill: 'hvac', installed: '2009-09-01' });
      if (wing === 'W') add({ key: `PRN-${f.level}W`, name: `Printer, level ${f.level} west`, type: 'printer', level: f.level, roomId: closet.id, position: closet.centroid, serves: rooms.map(r => r.id), skill: 'desktop', installed: '2019-01-15' });
    }
    const core = f.rooms.find(r => r.wing === 'N' && r.type === 'service') ?? f.rooms[0];
    add({ key: `EP-${f.level}`, name: `Electrical panel, level ${f.level}`, type: 'panel', level: f.level, roomId: core.id, position: core.centroid, serves: f.rooms.map(r => r.id), skill: 'electrical', installed: '1998-05-01' });
    if (usable.length && f.level % 8 === 0) { /* placeholder for mechanical floors */ }
  }
  // air handlers serve a band of floors; they sit in a north service room at the top of their band
  const bands = [[1, 8], [9, 16], [17, top]];
  bands.forEach(([lo, hi], i) => {
    const f = site.floors.find(x => x.level === Math.min(hi, top));
    if (!f) return;
    const room = f.rooms.filter(r => r.wing === 'N').sort((a, b) => b.area - a.area)[0] ?? f.rooms[0];
    const served = site.floors.filter(x => x.level >= lo && x.level <= hi).flatMap(x => x.rooms.map(r => r.id));
    add({ key: `AHU-${i + 1}`, name: `Air handler ${i + 1} (floors ${lo}-${Math.min(hi, top)})`, type: 'ahu', level: f.level, roomId: room.id, position: room.centroid, serves: served, skill: 'hvac', installed: i === 1 ? '1994-08-01' : '2012-04-01' });
  });
  return assets;
}

export function seedTechnicians(site) {
  const pick = (level, wing) => {
    const f = site.floors.find(x => x.level === level) ?? site.floors[0];
    return (f.rooms.find(r => r.wing === wing && r.type === 'office') ?? f.rooms[0]).id;
  };
  return [
    { id: 'T1', name: 'Maya Okafor', skills: ['network', 'desktop'], roomId: pick(3, 'W'), shift: '07:00-15:00' },
    { id: 'T2', name: 'Luis Ferreira', skills: ['hvac', 'plumbing'], roomId: pick(1, 'N'), shift: '06:00-14:00' },
    { id: 'T3', name: 'Priya Raman', skills: ['electrical', 'hvac'], roomId: pick(12, 'E'), shift: '08:00-16:00' },
    { id: 'T4', name: 'Tom Becker', skills: ['network'], roomId: pick(18, 'W'), shift: '09:00-17:00' },
    { id: 'T5', name: 'Ana Silva', skills: ['plumbing', 'elevator'], roomId: pick(20, 'E'), shift: '07:00-15:00' },
    { id: 'T6', name: 'Jae Kim', skills: ['desktop', 'security'], roomId: pick(6, 'E'), shift: '08:00-16:00' },
  ];
}

const PEOPLE = ['Dana Whitfield', 'Marcus Lee', 'Sofia Navarro', 'Ibrahim Haddad', 'Grace Kowalski', 'Ethan Brooks', 'Mei Chen', 'Olu Adeyemi', 'Hannah Stein', 'Ravi Patel', 'Claire Dubois', 'Jonah Fischer', 'Lena Morozova', 'Sam Ortega', 'Aisha Rahman', 'Victor Hale', 'Nora Lindqvist', 'Kenji Watanabe', 'Bea Romero', 'Arjun Mehta'];

// Generate tickets relative to `now`. Each story is a real-world failure pattern.
export function demoTickets(site, now = Date.now()) {
  const r = rng(42);
  const out = [];
  let n = 101;
  const who = () => PEOPLE[(r() * PEOPLE.length) | 0];
  const t = (hoursAgo, summary, description, { resolvedAfterH = null, priority = 'Medium' } = {}) => {
    const created = new Date(now - hoursAgo * HOUR);
    const resolved = resolvedAfterH != null && hoursAgo - resolvedAfterH > 0 ? new Date(created.getTime() + resolvedAfterH * HOUR).toISOString() : null;
    out.push({ key: `SM-${n++}`, summary, description, reporter: who(), created: created.toISOString(), resolved, status: resolved ? 'Resolved' : hoursAgo < 1 ? 'Open' : 'In progress', priority });
  };
  const rooms = (level, wing, type = 'office') => (site.floors.find(f => f.level === level)?.rooms ?? []).filter(x => (!wing || x.wing === wing) && (!type || x.type === type));
  const num = x => (x ? x.number ?? x.name : "the office");

  // Story 1 (live): the level 7 east access switch is failing; a dozen people notice within 90 minutes.
  const l7e = shuffle(rooms(7, 'E'), r).slice(0, 11);
  const wifi = [
    ['Wi-Fi keeps dropping in {r}', 'Laptop disconnects every few minutes. Started this morning.'],
    ['No internet at my desk ({r})', 'Ethernet light is off and Wi-Fi shows connected, no internet.'],
    ['Teams calls freezing', 'In {r}, every call freezes then drops. Colleagues next door have the same.'],
    ['Network down in suite {r}?', 'Nothing loads. Phone hotspot works fine.'],
    ['VPN won\'t connect from {r}', 'Times out. Was fine yesterday.'],
    ['Super slow internet', 'Room {r}, pages take a minute to load.'],
    ['Wifi gone again', 'Can\'t see the corporate network at all in {r}.'],
    ['Printer offline + no network', 'Everything networked in {r} is offline.'],
    ['Zoom drops every 5 min', 'Office {r}. Client call ruined.'],
    ['Can\'t reach SharePoint', 'From {r}, timeouts on everything internal.'],
    ['Internet down', '{r}, whole team affected.'],
  ];
  l7e.forEach((room, i) => { const [s, d] = wifi[i % wifi.length]; t(2.6 - i * 0.13, s.replace('{r}', num(room)), d.replace('{r}', num(room)), { priority: i < 3 ? 'High' : 'Medium' }); });
  t(1.1, '7th floor east side can\'t connect', 'Several of us on the east side of 7 have no connection.');

  // Story 2 (live): air handler 2 losing cooling; complaints rise through floors 9-16 over an afternoon.
  const hot = ['Way too hot in {r}', 'Office {r} is sweltering, thermostat says 29C', 'No air coming from the vent in {r}', 'It\'s stuffy and warm in {r}, can someone check the AC?', 'Temperature in {r} is unbearable', 'AC not working in {r}'];
  [9, 10, 11, 12, 13, 14, 15, 16, 12, 10].forEach((lvl, i) => {
    const room = pick(rooms(lvl, i % 2 ? 'W' : 'E'), r);
    if (room) t(27 - i * 0.6, hot[i % hot.length].replace('{r}', num(room)), 'Started after lunch and getting worse.', { priority: i > 6 ? 'High' : 'Medium' });
  });

  // Story 3 (live): a leak on 15 works its way down through 14 and 13.
  const leakRoom = pick(rooms(15, 'E', 'service'), r) ?? pick(rooms(15, 'E'), r);
  if (leakRoom) {
    const below = lvl => nearestRoom(site, lvl, leakRoom.centroid);
    t(4.2, `Water on the floor in ${num(leakRoom)}`, 'Looks like it is coming from under the sink cabinet.', { priority: 'High' });
    t(3.4, `Ceiling dripping in ${num(below(14))}`, 'Brown stain on the ceiling tile and it is dripping onto a desk.', { priority: 'High' });
    t(2.9, `Water leak, room ${num(below(14))}`, 'Putting a bin under it. Please send someone.', { priority: 'High' });
    t(1.4, `Wet ceiling tile in ${num(below(13))}`, 'Tile sagging and wet. Is this related to 14?', { priority: 'High' });
  }

  // Story 4: printer on 12 west keeps failing (repeat-failure asset).
  const w12 = rooms(12, 'W');
  [[80 * 24, 'Printer on 12 west jammed', 'PRN-12W shows paper jam but there is no paper stuck.'], [51 * 24, 'PRN-12W not printing again', 'Jobs sit in the queue.'], [23 * 24, 'Paper jam on the 12th floor printer', 'Same printer as last month.'], [6, 'PRN-12W broken AGAIN', 'Third time this quarter. Error 0x5A.']].forEach(([h, s, d], i) => {
    t(h, s, d, { resolvedAfterH: i < 3 ? 20 : null });
    const rm = pick(w12, r);
    t(h - 0.7, `Can't print from ${num(rm)}`, 'Printer on our floor shows an error.', { resolvedAfterH: i < 3 ? 19 : null });
  });

  // Story 5 (history): breaker trip on level 5.
  rooms(5, 'W').slice(0, 4).forEach((room, i) => t(9 * 24 - i * 0.2, i ? `No power in ${num(room)}` : `Outlets dead in ${num(room)}`, 'Desk outlets and lamp have no power. Breaker tripped?', { resolvedAfterH: 3, priority: 'High' }));

  // Story 6 (history): one flaky access point on level 3.
  const ap3 = site.assets.find(a => a.key === 'AP-3W1');
  if (ap3) ap3.serves.slice(0, 2).forEach((rid, i) => { const room = roomOf(site, rid); t(3 * 24 - i, `Wi-Fi weak in ${num(room)}`, 'Signal drops to one bar near the window.', { resolvedAfterH: 5 }); });

  // Story 7 (history): AHU-2 had trouble before.
  [[64 * 24, 11], [33 * 24, 14]].forEach(([h, lvl]) => [0, 1, 2].forEach(i => { const room = pick(rooms(lvl + i, i % 2 ? 'E' : 'W'), r); if (room) t(h - i * 0.5, `Too hot in ${num(room)}`, 'No cooling since this morning.', { resolvedAfterH: 8 }); }));

  // Background noise: the normal hum of a building.
  const misc = [
    ['Badge reader not working at {r}', 'Door won\'t open with my keycard.'], ['Light flickering in {r}', 'Overhead light strobing, giving me a headache.'],
    ['Chair broken', 'Gas lift on my chair in {r} sinks.'], ['Need a monitor for new starter', 'Desk in {r}.'], ['Elevator 3 making a grinding noise', 'Heard it going up this morning.'],
    ['Toilet running on {lvl}th floor', 'Men\'s room, constant running water.'], ['Projector won\'t turn on', 'Conference room {r}.'], ['Can I get a key for {r}?', 'Moved desks last week.'],
    ['Window won\'t close in {r}', 'Latch is stuck, cold draft.'], ['Recycling not collected', 'Bins full near the kitchen.'],
  ];
  for (let i = 0; i < 26; i++) {
    const lvl = 1 + ((r() * site.floors.length) | 0);
    const room = pick(rooms(lvl, null), r);
    if (!room) continue;
    const [s, d] = misc[i % misc.length];
    const h = 2 + r() * 85 * 24;
    t(h, s.replace('{r}', num(room)).replace('{lvl}', lvl), d.replace('{r}', num(room)), { resolvedAfterH: h > 30 ? 4 + r() * 40 : null, priority: 'Low' });
  }
  return out.sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
}

function nearestRoom(site, level, c) {
  const f = site.floors.find(x => x.level === level);
  return f ? nearest(f.rooms, c) : null;
}
function roomOf(site, id) { for (const f of site.floors) for (const r of f.rooms) if (r.id === id) return r; return null; }
function nearest(rooms, [x, z]) { return rooms.reduce((b, r) => (Math.hypot(r.centroid[0] - x, r.centroid[1] - z) < Math.hypot(b.centroid[0] - x, b.centroid[1] - z) ? r : b), rooms[0]); }
function mean(ps) { return ps.reduce((a, p) => [a[0] + p[0] / ps.length, a[1] + p[1] / ps.length], [0, 0]); }
function groupBy(xs, f) { const o = {}; for (const x of xs) (o[f(x)] ??= []).push(x); return o; }
function wingName(w) { return { N: 'north', S: 'south', E: 'east', W: 'west' }[w]; }
function pick(xs, r) { return xs.length ? xs[(r() * xs.length) | 0] : null; }
function shuffle(xs, r) { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
