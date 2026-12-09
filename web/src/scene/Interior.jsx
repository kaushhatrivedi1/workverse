// Furnishes the opened floor from its real room polygons so a zoomed-in floor reads as a working office:
// carpet, terrazzo and vinyl floors; desks with monitors, keyboards and task chairs; meeting rooms;
// a lobby lounge; storage; plants; and warm pools of light under the ceiling fittings.
// Every part is one InstancedMesh, so a fully furnished floor costs a few dozen draw calls.
// Monitors in rooms hit by a failure show "no connection".
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flatGeometry } from './geo.js';
import { interiorMaterials } from './materials.js';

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
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

// ---- furniture kits: parts in the kit's local frame (x across, z toward the sitter) ----
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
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
  light: [{ g: new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), m: 'glow', p: [0, 0.03, 0] }],
};

function layout(rooms, faults) {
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
          put('chair', local(p, rot + flip, 0, 0.72), rot + flip);
        }
        if (!spots.length && r.area > 6) { put('desk', r.centroid, rot, bad); put('chair', local(r.centroid, rot, 0, 0.72), rot); }
      }
      const corner = grid(r.polygon, Math.max(1, b.w - 1.4), Math.max(1, b.d - 1.4), 0.45, 0)[0];
      if (corner && h > 0.4) put('plant', corner, 0);
    } else if (r.type === 'hall') {
      put('reception', r.centroid, rot);
      for (const p of grid(r.polygon, 6.5, 6.5, 2.4, rot)) if (Math.hypot(p[0] - r.centroid[0], p[1] - r.centroid[1]) > 3.5) put('sofa', p, rot + (hash(`${p}`) > 0.5 ? Math.PI : 0));
      for (const p of grid(r.polygon, 4.5, 4.5, 0.6, rot)) if (edgeDist(p, r.polygon) < 1.3) put('plant', p, 0);
    } else if (r.type === 'service') {
      for (const p of grid(r.polygon, 1.15, 1.6, 0.4, rot).slice(0, 6)) put('shelf', p, rot);
    } else if (r.type === 'corridor') {
      const ps = grid(r.polygon, 9, 9, 0.35, rot);
      for (const p of ps.filter((_, i) => i % 2 === 0)) put('plant', p, 0);
    }
  }
  return items;
}

// One InstancedMesh per kit part, with the placement and part transforms composed.
function Part({ part, items, mats }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const P = new THREE.Matrix4().compose(new THREE.Vector3(...part.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(part.rx ?? 0, 0, 0)), new THREE.Vector3(...(part.s ?? [1, 1, 1])));
    const o = new THREE.Object3D();
    items.forEach(([, x, z, rot], i) => {
      o.position.set(x, 0, z); o.rotation.set(0, rot, 0); o.updateMatrix();
      m.setMatrixAt(i, o.matrix.clone().multiply(P));
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items, part]);
  return <instancedMesh ref={ref} args={[part.g, mats, items.length]} castShadow={false} raycast={() => null} />;
}

export default function Interior({ floor, faults }) {
  const M = interiorMaterials();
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
  }, [items, M]);

  return (
    <group position-y={0.36}>
      {floors.map(([k, g]) => <mesh key={k} geometry={g} material={M.floors[k]} position-y={0.012} raycast={() => null} />)}
      {parts.map(p => <Part key={p.key} part={p.part} items={p.items} mats={p.mat} />)}
    </group>
  );
}
