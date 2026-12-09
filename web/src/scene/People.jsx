// People going about their day on the opened floor. Each person walks between points inside one
// room or corridor (straight lines that stay inside the room's real outline, so nobody walks through
// walls), pauses, and walks on with a motion-captured stride. About half the desks have someone working.
import { use, useMemo, useRef } from 'react';
import { loadHumans, makeHuman } from './humans.js';
import { layout } from './Interior.jsx';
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

function Person({ room, seed, lib }) {
  const r = useMemo(() => rng(seed), [seed]);
  const look = useMemo(() => {
    const av = lib.avatars[seed % lib.avatars.length];
    const human = makeHuman(av, (av.sex === 'f' ? 1.64 : 1.76) + ((seed >> 4) % 7 - 3) * 0.015);
    const act = human.userData.mixer.clipAction(lib.clips[av.sex === 'f' ? 'f_walk_neutral' : 'm_walk_neutral']);
    act.play(); act.time = (seed % 100) / 100 * act.getClip().duration;
    return { human, act, speed: 1.15 + (seed % 5) * 0.05 };
  }, [seed, lib]);
  const st = useRef(null);
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    let s = st.current;
    if (!s) {
      const p = pickPoint(room.polygon, r);
      if (!p) return;
      s = st.current = { p, to: p, wait: r() * 3, yaw: r() * 6 };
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
      let diff = Math.atan2(dx, dz) - s.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      s.yaw += diff * Math.min(1, dt * 6);
      if (d - step < 0.05) { s.to = s.p; s.wait = 1.5 + r() * 5; }
    }
    // blend the stride in and out so people ease to a stop instead of freezing mid-step
    const w = look.act.getEffectiveWeight();
    look.act.setEffectiveWeight(w + ((walking ? 1 : 0) - w) * Math.min(1, dt * 6));
    look.act.timeScale = look.speed / 1.3;
    look.human.userData.mixer.update(dt);
    look.human.position.set(s.p[0], 0, s.p[1]);
    look.human.rotation.y = s.yaw;
  });
  return <primitive object={look.human} />;
}

// Someone working at a desk: seated clip, placed on the chair behind the desk, facing the screen.
function Sitter({ x, z, rot, seed, lib }) {
  const look = useMemo(() => {
    const av = lib.avatars[seed % lib.avatars.length];
    const human = makeHuman(av, av.sex === 'f' ? 1.64 : 1.76);
    const act = human.userData.mixer.clipAction(lib.clips[av.sex === 'f' ? 'f_sit_table_breathe_01' : 'm_sit_table_breathe_01']);
    act.play(); act.time = (seed % 97) / 97 * act.getClip().duration;
    human.position.set(x + Math.sin(rot) * SEAT.back, SEAT.y, z + Math.cos(rot) * SEAT.back);
    human.rotation.y = rot + Math.PI;
    return human;
  }, [x, z, rot, seed, lib]);
  useFrame((_, dt) => look.userData.mixer.update(Math.min(dt, 0.05)));
  return <primitive object={look} />;
}
const SEAT = { back: 0.62, y: 0 };

// Who's around: more people in corridors, halls and big offices; a few seated workers are implied by
// the desks. Capped so a floor stays smooth.
export default function People({ floor, max = 28 }) {
  const lib = use(loadHumans());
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
  const seats = useMemo(() => layout(floor.rooms, new Set()).filter(i => i[0] === 'sitter').slice(0, 40), [floor]);
  return (
    <group position-y={0.38}>
      {crew.map((c, i) => <Person key={i} room={c.room} seed={c.seed} lib={lib} />)}
      {seats.map(([, x, z, rot], i) => <Sitter key={`s${i}`} x={x} z={z} rot={rot} seed={i * 7 + floor.level} lib={lib} />)}
    </group>
  );
}
