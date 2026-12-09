// Furnishes the opened floor from its real room polygons so a zoomed-in floor reads as a working office:
// carpet, terrazzo and vinyl floors; desks with monitors, keyboards and task chairs; meeting rooms;
// a lobby lounge; storage; plants; and warm pools of light under the ceiling fittings.
// Every part is one InstancedMesh, so a fully furnished floor costs a few dozen draw calls.
// Monitors in rooms hit by a failure show "no connection".
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flatGeometry } from './geo.js';
import { interiorMaterials } from './materials.js';
import { Suspense } from 'react';
import { ModelSet } from './Models.jsx';

// kits drawn with photo-scanned models instead of primitives (see Models.jsx); primitives are the fallback while they load
const SCANNED = { plant: 'plant', credenza: 'cabinet', sofa: 'sofa' };

function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function edgeDist(p, poly) {
  let d = 1e9;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1e-9;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / l2));
    d = Math.min(d, Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vz));
  }
  return d;
}
const fits = (p, poly, m) => inside(p, poly) && edgeDist(p, poly) > m;
function bbox(poly) {
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (const [x, z] of poly) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
  return { minX: a, maxX: b, minZ: c, maxZ: d, w: b - a, d: d - c };
}
// a grid of points along the room's own axes, kept clear of the walls
function grid(poly, sx, sz, margin, rot) {
  const b = bbox(poly);
  const [W, D] = rot ? [b.d, b.w] : [b.w, b.d];
  const nx = Math.max(1, Math.floor((W - 2 * margin) / sx) + 1), nz = Math.max(1, Math.floor((D - 2 * margin) / sz) + 1);
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const out = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const u = (i - (nx - 1) / 2) * sx, v = (j - (nz - 1) / 2) * sz;
    const p = rot ? [cx + v, cz + u] : [cx + u, cz + v];
    if (fits(p, poly, margin)) out.push(p);
  }
  return out;
}
// midpoints of a room's longer walls, stepped inward, with the rotation that faces into the room
function wallSpots(poly, minLen, inset) {
  const ccw = (() => { let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return a > 0; })();
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < minLen) continue;
    let nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
    if (!ccw) { nx = -nx; nz = -nz; }
    const m = [(a[0] + b[0]) / 2 + nx * inset, (a[1] + b[1]) / 2 + nz * inset];
    if (!inside(m, poly)) { nx = -nx; nz = -nz; m[0] = (a[0] + b[0]) / 2 + nx * inset; m[1] = (a[1] + b[1]) / 2 + nz * inset; }
    if (inside(m, poly)) out.push({ p: m, rot: Math.atan2(nx, nz), len });
  }
  return out.sort((x, y) => y.len - x.len);
}
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

// ---- furniture kits: parts in the kit's local frame (x across, z toward the sitter) ----
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (rt, rb, h, s = 12, open = false) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open);
const leafGeo = new THREE.IcosahedronGeometry(0.36, 1);
const starBase = (() => {
  const arms = [];
  for (let i = 0; i < 5; i++) { const g = B(0.05, 0.035, 0.32); g.translate(0, 0, 0.16); g.rotateY((i / 5) * Math.PI * 2); arms.push(g); }
  return mergeGeometries(arms);
})();
const screenPlane = new THREE.PlaneGeometry(0.56, 0.31);

const KITS = {
  desk: [
    { g: B(1.6, 0.035, 0.8), m: 'wood', p: [0, 0.74, 0] },
    { g: B(0.05, 0.72, 0.72), m: 'white', p: [-0.76, 0.36, 0] },
    { g: B(0.05, 0.72, 0.72), m: 'white', p: [0.76, 0.36, 0] },
    { g: B(1.48, 0.34, 0.02), m: 'white', p: [0, 0.52, -0.36] },
    { g: B(0.42, 0.56, 0.58), m: 'white', p: [0.5, 0.29, -0.05] },
    { g: B(0.6, 0.36, 0.025), m: 'black', p: [0, 1.1, -0.26] },
    { g: screenPlane, m: 'screen', p: [0, 1.1, -0.246] },
    { g: B(0.05, 0.22, 0.04), m: 'steel', p: [0, 0.86, -0.29] },
    { g: B(0.24, 0.012, 0.17), m: 'steel', p: [0, 0.763, -0.27] },
    { g: B(0.44, 0.018, 0.14), m: 'keys', p: [0, 0.766, 0.06] },
    { g: B(0.06, 0.02, 0.1), m: 'keys', p: [0.33, 0.766, 0.08] },
    { g: C(0.04, 0.045, 0.1), m: 'ceramic', p: [-0.55, 0.81, -0.1] },
  ],
  chair: [
    { g: B(0.5, 0.08, 0.48), m: 'chair', p: [0, 0.47, 0] },
    { g: B(0.47, 0.58, 0.06), m: 'chair', p: [0, 0.86, 0.25], rx: -0.12 },
    { g: C(0.028, 0.028, 0.34), m: 'steel', p: [0, 0.27, 0] },
    { g: starBase, m: 'black', p: [0, 0.06, 0] },
    { g: B(0.04, 0.04, 0.3), m: 'black', p: [-0.27, 0.64, 0.02] },
    { g: B(0.04, 0.04, 0.3), m: 'black', p: [0.27, 0.64, 0.02] },
  ],
  meeting: [
    { g: B(2.8, 0.045, 1.15), m: 'wood', p: [0, 0.74, 0] },
    { g: B(0.12, 0.7, 0.6), m: 'steel', p: [-0.9, 0.36, 0] },
    { g: B(0.12, 0.7, 0.6), m: 'steel', p: [0.9, 0.36, 0] },
    { g: B(1.2, 0.68, 0.05), m: 'black', p: [0, 1.3, -1.4] },
    { g: new THREE.PlaneGeometry(1.14, 0.62), m: 'screen', p: [0, 1.3, -1.374] },
  ],
  plant: [
    { g: C(0.2, 0.15, 0.42, 16), m: 'ceramic', p: [0, 0.21, 0] },
    { g: leafGeo, m: 'leaf', p: [0, 0.78, 0], s: [1, 1.35, 1] },
    { g: leafGeo, m: 'leaf2', p: [0.12, 1.05, 0.05], s: [0.65, 0.9, 0.65] },
  ],
  sofa: [
    { g: B(2.0, 0.42, 0.86), m: 'sofa', p: [0, 0.23, 0] },
    { g: B(2.0, 0.5, 0.2), m: 'sofa', p: [0, 0.66, -0.33] },
    { g: B(0.2, 0.3, 0.86), m: 'sofa', p: [-0.95, 0.56, 0] },
    { g: B(0.2, 0.3, 0.86), m: 'sofa', p: [0.95, 0.56, 0] },
    { g: B(1.1, 0.04, 0.6), m: 'wood', p: [0, 0.42, 1.05] },
    { g: B(0.9, 0.36, 0.45), m: 'black', p: [0, 0.2, 1.05] },
  ],
  reception: [
    { g: B(3.2, 1.05, 0.75), m: 'white', p: [0, 0.53, 0] },
    { g: B(3.3, 0.05, 0.9), m: 'wood', p: [0, 1.08, 0.05] },
    { g: B(0.6, 0.36, 0.025), m: 'black', p: [-0.6, 1.3, -0.1] },
    { g: screenPlane, m: 'screen', p: [-0.6, 1.3, -0.086] },
  ],
  shelf: [
    { g: B(1.0, 0.03, 0.45), m: 'steel', p: [0, 0.1, 0] },
    { g: B(1.0, 0.03, 0.45), m: 'steel', p: [0, 0.7, 0] },
    { g: B(1.0, 0.03, 0.45), m: 'steel', p: [0, 1.3, 0] },
    { g: B(1.0, 0.03, 0.45), m: 'steel', p: [0, 1.9, 0] },
    { g: B(0.03, 1.9, 0.03), m: 'steel', p: [-0.49, 0.95, -0.21] },
    { g: B(0.03, 1.9, 0.03), m: 'steel', p: [0.49, 0.95, -0.21] },
    { g: B(0.03, 1.9, 0.03), m: 'steel', p: [-0.49, 0.95, 0.21] },
    { g: B(0.03, 1.9, 0.03), m: 'steel', p: [0.49, 0.95, 0.21] },
    { g: B(0.4, 0.28, 0.32), m: 'cardboard', p: [-0.24, 0.26, 0] },
    { g: B(0.36, 0.24, 0.3), m: 'cardboard', p: [0.26, 0.84, 0.02] },
    { g: B(0.42, 0.3, 0.34), m: 'cardboard', p: [-0.2, 1.46, 0] },
  ],
  credenza: [
    { g: B(1.8, 0.72, 0.45), m: 'white', p: [0, 0.38, 0] },
    { g: B(1.84, 0.03, 0.48), m: 'wood', p: [0, 0.755, 0] },
    { g: B(0.02, 0.6, 0.005), m: 'steel', p: [0, 0.4, 0.226] },
    { g: C(0.07, 0.1, 0.32, 12), m: 'ceramic', p: [0.6, 0.93, 0] },
    { g: B(0.3, 0.22, 0.2), m: 'cardboard', p: [-0.5, 0.88, 0] },
  ],
  whiteboard: [
    { g: B(2.2, 1.1, 0.03), m: 'board', p: [0, 1.45, 0] },
    { g: B(2.26, 0.04, 0.06), m: 'steel', p: [0, 0.88, 0.02] },
  ],
  art: [
    { g: B(1.3, 0.85, 0.035), m: 'black', p: [0, 1.5, 0] },
    { g: new THREE.PlaneGeometry(1.2, 0.75), m: 'canvas', p: [0, 1.5, 0.019] },
  ],
  rug: [{ g: new THREE.BoxGeometry(3.4, 0.012, 2.4), m: 'rug', p: [0, 0.006, 0] }],
  lamp: [
    { g: C(0.09, 0.11, 0.02, 14), m: 'black', p: [0, 0.77, 0] },
    { g: C(0.012, 0.012, 0.42, 6), m: 'black', p: [0, 0.98, 0] },
    { g: C(0.06, 0.12, 0.12, 14, true), m: 'black', p: [0, 1.2, 0.05] },
  ],
  // someone working at their desk, seated on the chair behind it (chair sits 0.72 m back)
  sitter: [
    { g: B(0.36, 0.14, 0.46), m: 'tint', tint: 'pants', p: [0, 0.55, 0.52] },
    { g: B(0.3, 0.45, 0.12), m: 'tint', tint: 'pants', p: [0, 0.27, 0.32] },
    { g: new THREE.CapsuleGeometry(0.19, 0.36, 4, 10), m: 'tint', tint: 'shirt', p: [0, 0.98, 0.68], s: [1, 1, 0.62], rx: -0.08 },
    { g: new THREE.CapsuleGeometry(0.05, 0.32, 3, 6), m: 'tint', tint: 'shirt', p: [-0.22, 0.95, 0.45], rx: 1.2 },
    { g: new THREE.CapsuleGeometry(0.05, 0.32, 3, 6), m: 'tint', tint: 'shirt', p: [0.22, 0.95, 0.45], rx: 1.2 },
    { g: new THREE.SphereGeometry(0.112, 14, 10), m: 'tint', tint: 'skin', p: [0, 1.45, 0.66] },
    { g: new THREE.SphereGeometry(0.119, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), m: 'tint', tint: 'hair', p: [0, 1.47, 0.68] },
  ],
  light: [{ g: new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), m: 'glow', p: [0, 0.03, 0] }],
};

export function layout(rooms, faults) {
  const items = []; // [kit, x, z, rot, bad]
  const put = (kit, p, rot, bad = false) => items.push([kit, p[0], p[1], rot, bad]);
  const local = (p, rot, dx, dz) => [p[0] + Math.cos(rot) * dx + Math.sin(rot) * dz, p[1] - Math.sin(rot) * dx + Math.cos(rot) * dz];
  for (const r of rooms) {
    const b = bbox(r.polygon);
    const rot = b.w >= b.d ? 0 : Math.PI / 2; // long axis
    const bad = faults.has(r.id);
    const h = hash(r.id);
    for (const p of grid(r.polygon, 3.6, 3.6, 1.2, rot)) put('light', p, 0);
    if (r.type === 'office') {
      const meeting = r.area > 16 && r.area < 70 && h < 0.22;
      if (meeting) {
        const c = r.centroid;
        put('meeting', c, rot, bad);
        for (const dx of [-0.9, 0, 0.9]) for (const s of [-1, 1]) {
          const p = local(c, rot, dx, s * 0.95);
          if (fits(p, r.polygon, 0.3)) put('chair', p, rot + (s < 0 ? Math.PI : 0));
        }
      } else {
        // facing pairs of desks across the room's short axis, like a real office layout
        const spots = grid(r.polygon, 1.7, 3.2, 1.1, rot);
        for (const [n, p] of spots.entries()) {
          const flip = n % 2 ? Math.PI : 0;
          put('desk', p, rot + flip, bad);
          if (hash(`${r.id}${n}`) > 0.55) put('lamp', local(p, rot + flip, -0.62, -0.22), rot + flip + 0.5);
          put('chair', local(p, rot + flip, 0, 0.72), rot + flip);
          if (hash(`${r.id}s${n}`) < 0.6) put('sitter', p, rot + flip, hash(`${r.id}p${n}`));
        }
        if (!spots.length && r.area > 6) { put('desk', r.centroid, rot, bad); put('chair', local(r.centroid, rot, 0, 0.72), rot); }
      }
      const walls = wallSpots(r.polygon, 2.6, 0.3);
      if (meeting && walls[0]) put('whiteboard', [walls[0].p[0], walls[0].p[1]], walls[0].rot);
      else if (walls[1] && r.area > 12) {
        const w = walls.find(x => grid(r.polygon, 1.7, 3.2, 1.1, rot).every(q => Math.hypot(q[0] - x.p[0], q[1] - x.p[1]) > 1.4));
        if (w) put('credenza', w.p, w.rot);
      }
      const flush = wallSpots(r.polygon, 2.6, 0.06);
      const artWall = flush[flush.length > 3 ? 3 : 2];
      if (artWall && h > 0.3) put('art', artWall.p, artWall.rot);
      const corner = grid(r.polygon, Math.max(1, b.w - 1.4), Math.max(1, b.d - 1.4), 0.45, 0)[0];
      if (corner && h > 0.4) put('plant', corner, 0);
    } else if (r.type === 'hall') {
      put('reception', r.centroid, rot);
      for (const w of wallSpots(r.polygon, 4, 0.06).slice(0, 4)) put('art', w.p, w.rot);
      for (const p of grid(r.polygon, 6.5, 6.5, 2.4, rot)) if (Math.hypot(p[0] - r.centroid[0], p[1] - r.centroid[1]) > 3.5) {
        const f = rot + (hash(`${p}`) > 0.5 ? Math.PI : 0);
        put('rug', local(p, f, 0, 0.6), f);
        put('sofa', p, f);
      }
      for (const p of grid(r.polygon, 4.5, 4.5, 0.6, rot)) if (edgeDist(p, r.polygon) < 1.3) put('plant', p, 0);
    } else if (r.type === 'service') {
      for (const p of grid(r.polygon, 1.15, 1.6, 0.4, rot).slice(0, 6)) put('shelf', p, rot);
    } else if (r.type === 'corridor') {
      for (const w of wallSpots(r.polygon, 7, 0.06).slice(0, 2)) put('art', w.p, w.rot);
      const ps = grid(r.polygon, 9, 9, 0.35, rot);
      for (const p of ps.filter((_, i) => i % 2 === 0)) put('plant', p, 0);
    }
  }
  return items;
}

const PALETTE = {
  shirt: ['#2f4a6d', '#e8e4dc', '#7a2f35', '#3e6b57', '#c9a36a', '#4b4f58', '#8fb3d9', '#d97a4a', '#1f2328', '#b84d6e'],
  pants: ['#22262c', '#39424f', '#5a4a3a', '#2c3a52', '#6b6f75'],
  skin: ['#f1c9a5', '#d9a67c', '#b57b52', '#8d5a3b', '#5e3a26', '#e8b896'],
  hair: ['#1b1512', '#3b2a1e', '#6b4a2b', '#b08a5a', '#2a2a2a', '#8a8a8a'],
};

// One InstancedMesh per kit part, with the placement and part transforms composed.
function Part({ part, items, mats }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const P = new THREE.Matrix4().compose(new THREE.Vector3(...part.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(part.rx ?? 0, 0, 0)), new THREE.Vector3(...(part.s ?? [1, 1, 1])));
    const o = new THREE.Object3D();
    const col = new THREE.Color();
    items.forEach(([, x, z, rot, v], i) => {
      o.position.set(x, 0, z); o.rotation.set(0, rot, 0); o.updateMatrix();
      m.setMatrixAt(i, o.matrix.clone().multiply(P));
      if (part.tint) { const pal = PALETTE[part.tint]; m.setColorAt(i, col.set(pal[Math.floor(((v * 9973) % 1) * pal.length)])); }
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items, part]);
  return <instancedMesh ref={ref} args={[part.g, mats, items.length]} castShadow={false} raycast={() => null} />;
}

// Flips once the Suspense boundary holding the scanned models has resolved.
function ScannedReady({ onReady }) {
  useLayoutEffect(() => { onReady(true); }, [onReady]);
  return null;
}

export default function Interior({ floor, faults }) {
  const M = interiorMaterials();
  const [scannedReady, setScannedReady] = useState(false);
  const items = useMemo(() => layout(floor.rooms, faults), [floor, faults]);
  // real floor finishes, one merged mesh per finish, UVs in metres so tiles stay true to scale
  const floors = useMemo(() => {
    const by = {};
    for (const r of floor.rooms) {
      const g = flatGeometry(r.polygon);
      const pos = g.attributes.position, uv = new Float32Array(pos.count * 2);
      const s = r.type === 'office' ? 1 : r.type === 'service' ? 2 : 3; // a carpet tile is 50 cm; terrazzo repeats every 3 m
      for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / s; uv[i * 2 + 1] = pos.getZ(i) / s; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      (by[M.floors[r.type] ? r.type : 'office'] ??= []).push(g);
    }
    return Object.entries(by).map(([k, gs]) => [k, mergeGeometries(gs)]);
  }, [floor, M]);

  const parts = useMemo(() => {
    const out = [];
    for (const [kit, defs] of Object.entries(KITS)) {
      if (kit === 'sitter') continue; // seated people are real animated avatars now (People.jsx)
      if (SCANNED[kit] && scannedReady) continue;
      const list = items.filter(i => i[0] === kit);
      if (!list.length) continue;
      defs.forEach((part, n) => {
        if (part.m === 'screen') {
          const ok = list.filter(i => !i[4]), bad = list.filter(i => i[4]);
          if (ok.length) out.push({ key: `${kit}-${n}-ok`, part, items: ok, mat: M.screenOk });
          if (bad.length) out.push({ key: `${kit}-${n}-bad`, part, items: bad, mat: M.screenBad });
        } else out.push({ key: `${kit}-${n}`, part, items: list, mat: M[part.m] });
      });
    }
    return out;
  }, [items, M, scannedReady]);

  const scanned = useMemo(() => {
    const pick = k => items.filter(i => i[0] === k).map(([, x, z, rot]) => [x, z, rot]);
    const sofas = pick('sofa');
    const ahead = (x, z, rot, d) => [x + Math.sin(rot) * d, z + Math.cos(rot) * d, rot];
    return { plant: pick('plant'), cabinet: pick('credenza'), sofa: sofas, coffee: sofas.map(([x, z, r]) => ahead(x, z, r, 1.25)) };
  }, [items]);

  return (
    <group position-y={0.36}>
      {floors.map(([k, g]) => <mesh key={k} geometry={g} material={M.floors[k]} position-y={0.012} raycast={() => null} />)}
      {parts.map(p => <Part key={p.key} part={p.part} items={p.items} mats={p.mat} />)}
      <Suspense fallback={null}>
        <ScannedReady onReady={setScannedReady} />
        <ModelSet kind="plant" items={scanned.plant} />
        <ModelSet kind="cabinet" items={scanned.cabinet} />
        <ModelSet kind="sofa" items={scanned.sofa} />
        <ModelSet kind="coffee" items={scanned.coffee} />
      </Suspense>
    </group>
  );
}
