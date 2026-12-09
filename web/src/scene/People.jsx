// People going about their day on the opened floor. Each person walks between points inside one
// room or corridor (straight lines that stay inside the room's real outline, so nobody walks through
// walls), pauses, and walks on. Legs and arms swing with the stride. All procedural: no model downloads.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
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
const ok = (p, poly) => inside(p, poly) && edgeDist(p, poly) > 0.55;
function clearLine(a, b, poly) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.4);
  for (let i = 1; i < n; i++) if (!ok([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], poly)) return false;
  return true;
}
function pickPoint(poly, r) {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const [x, z] of poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  for (let k = 0; k < 40; k++) {
    const p = [minX + r() * (maxX - minX), minZ + r() * (maxZ - minZ)];
    if (ok(p, poly)) return p;
  }
  return null;
}

const SHIRTS = ['#2f4a6d', '#e8e4dc', '#7a2f35', '#3e6b57', '#c9a36a', '#4b4f58', '#8fb3d9', '#d97a4a', '#1f2328', '#b84d6e'];
const PANTS = ['#22262c', '#39424f', '#5a4a3a', '#2c3a52', '#6b6f75'];
const SKIN = ['#f1c9a5', '#d9a67c', '#b57b52', '#8d5a3b', '#5e3a26', '#e8b896'];
const HAIR = ['#1b1512', '#3b2a1e', '#6b4a2b', '#b08a5a', '#2a2a2a', '#8a8a8a'];

const geo = {
  leg: new THREE.BoxGeometry(0.14, 0.82, 0.16).translate(0, -0.41, 0),
  shoe: new THREE.BoxGeometry(0.13, 0.08, 0.26).translate(0, -0.82, 0.04),
  torso: new THREE.CapsuleGeometry(0.2, 0.42, 4, 10),
  arm: new THREE.CapsuleGeometry(0.055, 0.52, 3, 6).translate(0, -0.3, 0),
  head: new THREE.SphereGeometry(0.115, 16, 12),
  hair: new THREE.SphereGeometry(0.122, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
  neck: new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8),
};
const matCache = new Map();
const mat = (c, rough = 0.85) => {
  const k = c + rough;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: rough }));
  return matCache.get(k);
};

function Person({ room, seed }) {
  const r = useMemo(() => rng(seed), [seed]);
  const look = useMemo(() => ({
    shirt: SHIRTS[seed % SHIRTS.length], pants: PANTS[(seed >> 2) % PANTS.length],
    skin: SKIN[(seed >> 3) % SKIN.length], hair: HAIR[(seed >> 5) % HAIR.length],
    h: 0.93 + (seed % 7) * 0.02, speed: 1.0 + (seed % 5) * 0.08,
  }), [seed]);
  const g = useRef(), lL = useRef(), lR = useRef(), aL = useRef(), aR = useRef();
  const st = useRef(null);
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    let s = st.current;
    if (!s) {
      const p = pickPoint(room.polygon, r);
      if (!p) return;
      s = st.current = { p, to: p, wait: r() * 3, phase: r() * 6, yaw: r() * 6 };
    }
    if (s.wait > 0) {
      s.wait -= dt;
      if (s.wait <= 0) {
        for (let k = 0; k < 12; k++) {
          const q = pickPoint(room.polygon, r);
          if (q && Math.hypot(q[0] - s.p[0], q[1] - s.p[1]) > 2 && clearLine(s.p, q, room.polygon)) { s.to = q; break; }
        }
        if (s.to === s.p) s.wait = 1 + r() * 2;
      }
    }
    const dx = s.to[0] - s.p[0], dz = s.to[1] - s.p[1], d = Math.hypot(dx, dz);
    const walking = s.wait <= 0 && d > 0.05;
    if (walking) {
      const step = Math.min(d, look.speed * dt);
      s.p = [s.p[0] + (dx / d) * step, s.p[1] + (dz / d) * step];
      const want = Math.atan2(dx, dz);
      let diff = want - s.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      s.yaw += diff * Math.min(1, dt * 8);
      s.phase += dt * look.speed * 5.2;
      if (d - step < 0.05) { s.to = s.p; s.wait = 1.5 + r() * 5; }
    }
    const swing = walking ? Math.sin(s.phase) * 0.5 : 0;
    if (g.current) {
      g.current.position.set(s.p[0], walking ? Math.abs(Math.cos(s.phase)) * 0.03 : 0, s.p[1]);
      g.current.rotation.y = s.yaw;
    }
    if (lL.current) { lL.current.rotation.x = swing; lR.current.rotation.x = -swing; aL.current.rotation.x = -swing * 0.8; aR.current.rotation.x = swing * 0.8; }
  });
  const H = look.h;
  return (
    <group ref={g} scale={[H, H, H]}>
      <group position-y={0.9}>
        <group ref={lL} position-x={-0.09}><mesh geometry={geo.leg} material={mat(look.pants)} /><mesh geometry={geo.shoe} material={mat('#141414', 0.5)} /></group>
        <group ref={lR} position-x={0.09}><mesh geometry={geo.leg} material={mat(look.pants)} /><mesh geometry={geo.shoe} material={mat('#141414', 0.5)} /></group>
      </group>
      <mesh geometry={geo.torso} material={mat(look.shirt)} position-y={1.18} scale={[1, 1, 0.62]} />
      <group ref={aL} position={[-0.25, 1.42, 0]}><mesh geometry={geo.arm} material={mat(look.shirt)} /></group>
      <group ref={aR} position={[0.25, 1.42, 0]}><mesh geometry={geo.arm} material={mat(look.shirt)} /></group>
      <mesh geometry={geo.neck} material={mat(look.skin, 0.6)} position-y={1.56} />
      <mesh geometry={geo.head} material={mat(look.skin, 0.6)} position-y={1.68} />
      <mesh geometry={geo.hair} material={mat(look.hair, 0.7)} position={[0, 1.7, -0.012]} />
    </group>
  );
}

// Who's around: more people in corridors, halls and big offices; a few seated workers are implied by
// the desks. Capped so a floor stays smooth.
export default function People({ floor, max = 44 }) {
  const crew = useMemo(() => {
    const r = rng(floor.level * 97 + 13);
    const out = [];
    const weight = rm => (rm.type === 'corridor' ? 2.2 : rm.type === 'hall' ? 1.6 : rm.type === 'office' ? 0.6 : 0.1) * Math.sqrt(rm.area);
    const rooms = floor.rooms.filter(rm => rm.area > 8 && rm.type !== 'service');
    const total = rooms.reduce((a, rm) => a + weight(rm), 0) || 1;
    for (const rm of rooms) {
      const n = Math.min(6, Math.max(rm.type === 'corridor' || rm.type === 'hall' ? 1 : 0, Math.floor((weight(rm) / total) * max + r())));
      for (let i = 0; i < n; i++) out.push({ room: rm, seed: Math.floor(r() * 1e6) });
    }
    return out.slice(0, max);
  }, [floor, max]);
  return <group position-y={0.38}>{crew.map((c, i) => <Person key={i} room={c.room} seed={c.seed} />)}</group>;
}
