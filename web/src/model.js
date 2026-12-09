// What the building looks like at a moment in time.
export const HOUR = 3600e3, DAY = 24 * HOUR;

export function indexAnalysis(site, analysis) {
  const rooms = new Map();
  for (const f of site.floors) for (const r of f.rooms) rooms.set(r.id, { ...r, level: f.level });
  const assets = new Map(site.assets.map(a => [a.id, a]));
  const techs = new Map(site.technicians.map(t => [t.id, t]));
  const tickets = new Map(analysis.tickets.map(t => [t.key, t]));
  const incidentOf = new Map();
  for (const i of analysis.incidents) for (const k of i.tickets) incidentOf.set(k, i.id);
  const repeatAssets = new Map(analysis.repeats.map(r => [r.assetId, r]));
  // the elevator core on each floor: the largest north corridor or hall
  const core = new Map();
  for (const f of site.floors) {
    const c = f.rooms.filter(r => r.wing === 'N' && (r.type === 'corridor' || r.type === 'hall')).sort((a, b) => b.area - a.area)[0];
    core.set(f.level, c ? c.centroid : [0, 0]);
  }
  return { rooms, assets, techs, tickets, incidentOf, repeatAssets, core };
}

export function stateAt(analysis, time) {
  const live = t => Date.parse(t.created) <= time && (!t.resolved || Date.parse(t.resolved) > time);
  const tickets = analysis.tickets.filter(live);
  const incidents = analysis.incidents
    .map(i => {
      const arrived = i.tickets.filter(k => { const t = analysis.tickets.find(x => x.key === k); return Date.parse(t.created) <= time; });
      const resolved = i.resolvedAt && Date.parse(i.resolvedAt) <= time;
      return { ...i, arrived, liveNow: arrived.length >= 2 && !resolved };
    })
    .filter(i => i.liveNow);
  const roomHeat = new Map();
  for (const t of tickets) if (t.pin?.roomId) roomHeat.set(t.pin.roomId, (roomHeat.get(t.pin.roomId) ?? 0) + 1);
  return { tickets, incidents, roomHeat };
}

export const COLORS = {
  ink: '#070B11',
  line: '#8FD3FF',
  ticket: '#FFB547',
  fault: '#FF5B4A',
  tech: '#4BE3AC',
  water: '#4C9BFF',
  repeat: '#E28BFF',
};
export const CATEGORY_ICON = { network: 'Network', power: 'Power', hvac: 'Cooling', plumbing: 'Water', printer: 'Printing', access: 'Access', elevator: 'Elevator', other: 'Other' };

export function ago(ms) {
  const m = Math.round(ms / 60e3);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
export function clock(t) { return new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }); }
export function day(t) { return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }); }
