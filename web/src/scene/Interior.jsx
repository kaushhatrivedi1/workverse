// Furnishes the opened floor from its real room polygons: desks, chairs and screens in offices,
// racks of shelving in service rooms, benches in halls. Screens in rooms hit by a failure go red.
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { COLORS } from '../model.js';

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
// grid points that sit comfortably inside the room
function spots(poly, step, margin) {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const [x, z] of poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  const nx = Math.max(1, Math.floor((maxX - minX) / step)), nz = Math.max(1, Math.floor((maxZ - minZ) / step));
  const ox = minX + ((maxX - minX) - (nx - 1) * step) / 2, oz = minZ + ((maxZ - minZ) - (nz - 1) * step) / 2;
  const out = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const p = [ox + i * step, oz + j * step];
    if (inside(p, poly) && edgeDist(p, poly) > margin) out.push(p);
  }
  return out;
}

function layout(rooms, faults) {
  const desks = [], chairs = [], screens = [], shelves = [], benches = [];
  for (const r of rooms) {
    const wide = (() => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const [x, z] of r.polygon) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); } return b - a >= d - c; })();
    const rot = wide ? 0 : Math.PI / 2;
    const bad = faults.has(r.id);
    if (r.type === 'office') {
      const pts = spots(r.polygon, 3.1, 1.1);
      for (const p of pts.length ? pts : [r.centroid]) {
        desks.push([p[0], p[1], rot]);
        const cx = Math.sin(rot) * 0.75, cz = Math.cos(rot) * 0.75;
        chairs.push([p[0] + cx, p[1] + cz, rot]);
        screens.push([p[0] - cx * 0.35, p[1] - cz * 0.35, rot, bad]);
      }
    } else if (r.type === 'service') {
      for (const p of spots(r.polygon, 1.6, 0.6).slice(0, 4)) shelves.push([p[0], p[1], rot]);
    } else if (r.type === 'hall') {
      for (const p of spots(r.polygon, 7, 3)) benches.push([p[0], p[1], rot]);
    }
  }
  return { desks, chairs, screens, shelves, benches };
}

function Instances({ items, geometry, material, y, color }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D(), c = new THREE.Color();
    items.forEach(([x, z, rot, flag], i) => {
      o.position.set(x, y, z); o.rotation.set(0, rot, 0); o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      if (color) m.setColorAt(i, c.set(color(flag)));
    });
    m.count = items.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [items, y, color]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geometry, material, Math.max(1, items.length)]} raycast={() => null} />;
}

const G = {
  desk: new THREE.BoxGeometry(1.5, 0.06, 0.75),
  pedestal: new THREE.BoxGeometry(0.42, 0.7, 0.6),
  chair: new THREE.CylinderGeometry(0.26, 0.22, 0.5, 10),
  screen: new THREE.BoxGeometry(0.62, 0.38, 0.04),
  shelf: new THREE.BoxGeometry(1.0, 1.9, 0.45),
  bench: new THREE.BoxGeometry(2.4, 0.45, 0.6),
};
const M = {
  desk: new THREE.MeshStandardMaterial({ color: '#c9b79a', roughness: 0.55 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2a3542', roughness: 0.7 }),
  chair: new THREE.MeshStandardMaterial({ color: '#3d4a5a', roughness: 0.8 }),
  screen: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
  shelf: new THREE.MeshStandardMaterial({ color: '#56677a', roughness: 0.6, metalness: 0.3 }),
};
const screenColor = bad => (bad ? COLORS.fault : '#7fc4ff');

export default function Interior({ floor, faults }) {
  const l = useMemo(() => layout(floor.rooms, faults), [floor, faults]);
  return (
    <group position-y={0.36}>
      <Instances items={l.desks} geometry={G.desk} material={M.desk} y={0.74} />
      <Instances items={l.desks} geometry={G.pedestal} material={M.dark} y={0.36} />
      <Instances items={l.chairs} geometry={G.chair} material={M.chair} y={0.25} />
      <Instances items={l.screens} geometry={G.screen} material={M.screen} y={1.0} color={screenColor} />
      <Instances items={l.shelves} geometry={G.shelf} material={M.shelf} y={0.95} />
      <Instances items={l.benches} geometry={G.bench} material={M.dark} y={0.23} />
    </group>
  );
}
