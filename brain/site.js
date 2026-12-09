// Turn per-floor extractions (pixels) into a site model in meters, with room names and types.
import { polygonArea } from './extract.js';

export const FLOOR_HEIGHT = 4.2;

// floors: [{ level, name, extraction, planUrl, widthM, crop, offset:[dx,dz] }]
export function buildSite({ id = 'site', name, address, widthM = 60, floors }) {
  const out = { id, name, address, widthM, floorHeight: FLOOR_HEIGHT, floors: [], assets: [], technicians: [] };
  out.plans = {};
  for (const f of floors) {
    const fl = buildFloor(f, widthM);
    // floors built from the same drawing share one wall set
    const key = `${f.planUrl}|${fl.plan.metersPerPx}|${fl.plan.offset}`;
    out.plans[key] ??= fl.walls;
    fl.wallsRef = key;
    delete fl.walls;
    out.floors.push(fl);
  }
  return out;
}

export function buildFloor(f, widthM) {
  const ex = f.extraction;
  const [bx, by, bw, bh] = ex.footBBox;
  const m = (f.widthM ?? widthM) / bw;
  const ox = bx + bw / 2, oy = by + bh / 2;
  const [dx, dz] = f.offset ?? [0, 0];
  const toM = ([x, y]) => [round((x - ox) * m + dx), round((y - oy) * m + dz)];
  const footprint = ex.footprint.map(toM);
  const depth = bh * m;
  const rooms = ex.rooms.map(r => {
    const polygon = r.polygon.map(toM);
    const area = Math.abs(polygonArea(polygon));
    const c = toM(r.centroid);
    return { id: `${f.level}-${r.id}`, polygon, centroid: c, area: round(area), aspect: round(r.aspect), type: r.type ?? guessType(area, r.aspect, r.fill), label: r.label ?? null, name: '', aliases: r.label ? [r.label] : [] };
  });
  nameRooms(rooms, f.level, (f.widthM ?? widthM), depth);
  return {
    id: `L${f.level}`, level: f.level, name: f.name ?? `Level ${f.level}`,
    planUrl: f.planUrl, footprint,
    // transform so the UI can lay the source plan under the 3D floor
    plan: { width: ex.width, height: ex.height, metersPerPx: round(m, 5), origin: [ox, oy], offset: [dx, dz] },
    walls: ex.walls.map(([x, y, w, h]) => [round((x - ox) * m + dx), round((y - oy) * m + dz), round(w * m), round(h * m)]),
    rooms,
  };
}

function guessType(area, aspect, fill) {
  if (aspect > 4.5 && area > 25) return 'corridor';
  if (area < 9) return 'service';
  if (area > 220) return 'hall';
  return 'office';
}

export function wingOf([x, z], width, depth) {
  const nx = x / (width / 2), nz = z / (depth / 2);
  if (nz < -0.55) return 'N';
  if (nz > 0.7 && Math.abs(nx) < 0.35) return 'S';
  return nx < 0 ? 'W' : 'E';
}
const WING_NAME = { N: 'North', S: 'South', E: 'East', W: 'West' };

// US-style room numbers: level * 100 + sequence, ordered by wing then front-to-back.
export function nameRooms(rooms, level, width, depth) {
  const order = { N: 0, W: 1, E: 2, S: 3 };
  const withWing = rooms.map(r => ({ r, wing: wingOf(r.centroid, width, depth) }));
  withWing.sort((a, b) => order[a.wing] - order[b.wing] || a.r.centroid[1] - b.r.centroid[1] || a.r.centroid[0] - b.r.centroid[0]);
  let seq = 1;
  const corridorCount = {};
  for (const { r, wing } of withWing) {
    r.wing = wing;
    if (r.label && r.type !== 'office') {
      r.number = null;
      r.name = r.label;
    } else if (r.type === 'corridor') {
      const n = (corridorCount[wing] = (corridorCount[wing] ?? 0) + 1);
      r.name = `${WING_NAME[wing]} corridor${n > 1 ? ' ' + n : ''}`;
      r.number = null;
    } else {
      r.number = String(level * 100 + seq++);
      r.name = r.label ? `${r.number} ${r.label}` : r.type === 'service' ? `${r.number} (service)` : r.type === 'hall' ? `${r.number} Hall` : r.number;
    }
  }
}

export function floorByLevel(site, level) { return site.floors.find(f => f.level === level); }
export function allRooms(site) { return site.floors.flatMap(f => f.rooms.map(r => ({ ...r, level: f.level, floorId: f.id }))); }
export function roomById(site) {
  const map = new Map();
  for (const f of site.floors) for (const r of f.rooms) map.set(r.id, { ...r, level: f.level, floorId: f.id });
  return map;
}
export function position3d(site, level, [x, z]) { return [x, (level - 1) * site.floorHeight, z]; }

function round(v, d = 2) { const k = 10 ** d; return Math.round(v * k) / k; }
