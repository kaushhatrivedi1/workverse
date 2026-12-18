// The 3D city itself: an architectural model of the company's feature history at dusk.
// Buildings are towers on podiums, stepped setbacks or slabs, with glass curtain walls whose windows
// light up floor by floor as tickets close. Avenues with lane markings, sidewalks, street trees and
// lamps, slow traffic, and a central plaza tie the four team districts together.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { CameraControls, ContactShadows, Environment, Html, Lightformer, Line } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, N8AO } from '@react-three/postprocessing';
import * as THREE from 'three';
import { Scenery, SpecSky } from './specThemes.jsx';
import { Places } from './realCity.jsx';

export const OUTCOME = { 'on-time': ['#4be3ac', 'Shipped on time'], late: ['#ffb547', 'Shipped late'], abandoned: ['#ff5b4a', 'Abandoned'], 'in-progress': ['#8fd3ff', 'In progress'] };
const day = 864e5;
const PITCH = 13.5, DIST = 40, AVE = 11;
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

// ---------- layout: four districts around a plaza, a 4x4 lot grid each ----------
export function cityLayout(c) {
  const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const lots = new Map(), districts = [], parks = [];
  c.teams.forEach((t, ti) => {
    const [sx, sz] = spots[ti % 4];
    const cx = sx * DIST, cz = sz * DIST;
    districts.push({ team: t, x: cx, z: cz });
    const list = c.epics.filter(e => e.team === t.id).sort((a, b) => a.start.localeCompare(b.start));
    // fill from the corner nearest the plaza outward, so the oldest work sits downtown
    const cells = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) cells.push([i, j]);
    cells.sort((a, b) => Math.hypot(3 - a[0], 3 - a[1]) - Math.hypot(3 - b[0], 3 - b[1]));
    cells.forEach(([i, j], k) => {
      const x = cx + -sx * (i - 1.5) * PITCH, z = cz + -sz * (j - 1.5) * PITCH;
      const e = list[k];
      if (!e) { parks.push({ x, z, team: t }); return; }
      const w = Math.min(9.2, 5 + e.stories * 0.19), d = Math.min(9.2, w * (0.78 + hash(e.id) * 0.25));
      const h = 4 + e.points * 0.24;
      lots.set(e.id, { e, x, z, w, d, h, kind: h > 22 ? 0 : Math.floor(hash(e.id + 'k') * 3) });
    });
  });
  return { lots, districts, parks };
}

// ---------- materials ----------
// type: 0 glass curtain wall, 1 stone with punched windows (Sydney sandstone, Tempe stucco), 2 sunshade fins
export function facadeMaterial(tint, type = 1, stone = '#b8b1a6') {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(stone).lerp(new THREE.Color(tint), 0.06), roughness: 0.8, metalness: 0.05 });
  m.userData.u = { uLit: { value: 0 }, uTop: { value: 10 }, uSel: { value: 0 }, uSeed: { value: Math.random() * 10 }, uDim: { value: 0 }, uType: { value: type } };
  m.customProgramCacheKey = () => `facade${type}`;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vNn;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vNn; uniform float uLit; uniform float uTop; uniform float uSel; uniform float uSeed; uniform float uDim; uniform float uType;
      float hh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
      float gWin = 0.0; float gLit = 0.0; float gLobby = 0.0;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (abs(vNn.y) < 0.5) {
        float u = (abs(vNn.x) > 0.5 ? vW.z : vW.x) / 1.55;
        float fy = vW.y / 1.15;
        float fl = floor(fy);
        vec2 f = vec2(fract(u), fract(fy));
        // ground floor: a tall glass lobby; above: punched curtain wall with slim mullions
        gLobby = step(vW.y, 1.25) * step(0.06, f.x) * step(f.x, 0.94);
        gWin = max(gLobby, step(1.25, vW.y) * step(0.1, f.x) * step(f.x, 0.9) * step(0.22, f.y) * step(f.y, 0.86) * step(vW.y, uTop - 0.5));
        float floorsLit = uLit * uTop / 1.15;
        gLit = step(fl + hh(vec2(floor(u), fl)) * 1.6, floorsLit) * step(0.38, hh(vec2(floor(u) * 1.7, fl + 3.0)));
        if (uType < 0.5) {
          // curtain wall: full-height glass between mullions, dark spandrels
          float mull = 1.0 - step(0.04, f.x) * step(f.x, 0.96);
          float spand = 1.0 - step(0.16, f.y);
          gWin = max(gLobby, step(1.25, vW.y) * (1.0 - mull) * (1.0 - spand) * step(vW.y, uTop - 0.5));
          diffuseColor.rgb = mix(vec3(0.55, 0.58, 0.6), vec3(0.12, 0.17, 0.22), 1.0 - max(mull, spand * 0.7));
        } else if (uType > 1.5) {
          // desert office: ribbon windows under deep sunshade fins
          float fin = 1.0 - step(0.2, f.y);
          gWin = max(gLobby, step(1.25, vW.y) * (1.0 - fin) * step(0.28, f.y) * step(0.03, f.x) * step(vW.y, uTop - 0.5));
          diffuseColor.rgb *= 1.08;
        } else {
          // stone coursing between punched windows
          diffuseColor.rgb *= 0.93 + 0.07 * step(0.07, fract(vW.y / 0.38));
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.06, 0.09), gWin);
      }
      diffuseColor.rgb *= 1.0 - uDim * 0.7;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.08, gWin);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.7, gWin);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += gWin * gLit * vec3(1.0, 0.72, 0.42) * 0.95 + gLobby * vec3(1.0, 0.85, 0.65) * 0.45;
      totalEmissiveRadiance += vec3(0.15, 0.4, 0.8) * uSel * 0.25;
      totalEmissiveRadiance *= 1.0 - uDim * 0.9;`);
  };
  return m;
}
const mats = {
  asphalt: new THREE.MeshStandardMaterial({ color: '#141a21', roughness: 0.95 }),
  walk: new THREE.MeshStandardMaterial({ color: '#2b333c', roughness: 0.9 }),
  pad: new THREE.MeshStandardMaterial({ color: '#39424c', roughness: 0.85 }),
  grass: new THREE.MeshStandardMaterial({ color: '#23402f', roughness: 1 }),
  paint: new THREE.MeshBasicMaterial({ color: '#c9cdd2', transparent: true, opacity: 0.55 }),
  trunk: new THREE.MeshStandardMaterial({ color: '#3b2c22', roughness: 1 }),
  leaf: new THREE.MeshStandardMaterial({ color: '#2f5a3c', roughness: 0.9, flatShading: true }),
  pole: new THREE.MeshStandardMaterial({ color: '#1c232b', roughness: 0.6, metalness: 0.6 }),
  lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd7a0').multiplyScalar(3), toneMapped: false }),
  plant: new THREE.MeshStandardMaterial({ color: '#5b636c', roughness: 0.7, metalness: 0.3 }),
  crane: new THREE.MeshStandardMaterial({ color: '#f2a53a', roughness: 0.6, metalness: 0.2 }),
  carBody: new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.6 }),
  head: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2d6').multiplyScalar(4), toneMapped: false }),
  tail: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3b2f').multiplyScalar(3), toneMapped: false }),
};

// ---------- instanced helpers ----------
function Instances({ geometry, material, items, castShadow = false }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = ref.current, o = new THREE.Object3D();
    items.forEach(([x, y, z, sx = 1, sy = 1, sz = 1, ry = 0], i) => { o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(0, ry, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow={castShadow} receiveShadow raycast={() => null} />;
}
const G = { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10), leaf: new THREE.IcosahedronGeometry(1, 0), ball: new THREE.SphereGeometry(1, 10, 8) };

function Streets({ districts, parks }) {
  const { marks, trees, lamps, pads, walks } = useMemo(() => {
    const marks = [], trees = [], lamps = [], pads = [], walks = [];
    const L = 150;
    // dashed centre lines and lane edges on the two avenues
    for (let s = -L; s < L; s += 4) {
      if (Math.abs(s) < 14) continue;
      marks.push([s, 0.03, 0, 2, 0.02, 0.18], [0, 0.03, s, 0.18, 0.02, 2]);
    }
    // zebra crossings at the plaza
    for (const sgn of [-1, 1]) for (let k = -3; k <= 3; k++) {
      marks.push([sgn * 15, 0.03, k * 1.2, 2.6, 0.02, 0.6], [k * 1.2, 0.03, sgn * 15, 0.6, 0.02, 2.6]);
    }
    for (const d of districts) {
      walks.push([d.x, 0.08, d.z, 60, 0.16, 60]);
      // street trees and lamps along the district edges that face the avenues
      for (let s = -27; s <= 27; s += 6.75) {
        const ex = d.x - Math.sign(d.x) * 29, ez = d.z - Math.sign(d.z) * 29;
        trees.push([ex, d.z + s], [d.x + s, ez]);
        if (Math.round(s / 6.75) % 2 === 0) lamps.push([ex + Math.sign(d.x) * -1.2, d.z + s + 3.4], [d.x + s + 3.4, ez + Math.sign(d.z) * -1.2]);
      }
    }
    for (const p of parks) {
      pads.push([p.x, 0.2, p.z, 11, 0.1, 11]);
      for (let k = 0; k < 4; k++) trees.push([p.x + (hash(`${p.x}${k}`) - 0.5) * 8, p.z + (hash(`${p.z}${k}x`) - 0.5) * 8]);
    }
    return { marks, trees, lamps, pads, walks };
  }, [districts, parks]);
  const treeTrunks = trees.map(([x, z]) => [x, 1.1, z, 0.25, 2.2, 0.25]);
  const treeTops = trees.map(([x, z], i) => [x, 3 + (i % 3) * 0.25, z, 1.5 + (i % 4) * 0.15, 1.8, 1.5 + (i % 4) * 0.15, i]);
  const poles = lamps.map(([x, z]) => [x, 2.4, z, 0.14, 4.8, 0.14]);
  const bulbs = lamps.map(([x, z]) => [x, 4.85, z, 0.28, 0.18, 0.28]);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.01} receiveShadow material={mats.asphalt}><planeGeometry args={[700, 700]} /></mesh>
      <Instances geometry={G.box} material={mats.walk} items={walks} />
      <Instances geometry={G.box} material={mats.grass} items={pads} />
      <Instances geometry={G.box} material={mats.paint} items={marks} />
      <Instances geometry={G.cyl} material={mats.trunk} items={treeTrunks} castShadow />
      <Instances geometry={G.leaf} material={mats.leaf} items={treeTops} castShadow />
      <Instances geometry={G.box} material={mats.pole} items={poles} castShadow />
      <Instances geometry={G.box} material={mats.lamp} items={bulbs} />
    </group>
  );
}

function Plaza() {
  const ring = useRef();
  useFrame(({ clock }) => { if (ring.current) ring.current.material.opacity = 0.35 + Math.sin(clock.elapsedTime * 1.4) * 0.15; });
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={0.05} receiveShadow><circleGeometry args={[11, 64]} /><meshStandardMaterial color="#3a434d" roughness={0.8} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.07}><ringGeometry args={[6, 6.3, 64]} /><meshStandardMaterial color="#6b7681" /></mesh>
      <mesh position-y={0.35}><cylinderGeometry args={[4.2, 4.4, 0.6, 48]} /><meshStandardMaterial color="#4a545e" roughness={0.6} /></mesh>
      <mesh position-y={0.62} rotation-x={-Math.PI / 2}><circleGeometry args={[3.9, 48]} /><meshStandardMaterial color="#1d4a66" roughness={0.05} metalness={0.4} /></mesh>
      {/* the beacon: Workverse's own mark at the heart of the city */}
      <mesh position-y={4}><cylinderGeometry args={[0.12, 0.25, 7, 12]} /><meshStandardMaterial color="#8fd3ff" emissive="#8fd3ff" emissiveIntensity={1.4} toneMapped={false} /></mesh>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.66}><ringGeometry args={[1.2, 3.6, 48]} /><meshBasicMaterial color="#8fd3ff" transparent opacity={0.4} toneMapped={false} /></mesh>
    </group>
  );
}

function Traffic() {
  const ref = useRef();
  const cars = useMemo(() => Array.from({ length: 22 }, (_, i) => ({ axis: i % 2, lane: i % 4 < 2 ? 1.9 : -1.9, dir: i % 4 < 2 ? 1 : -1, off: (i * 37) % 300, speed: 9 + (i % 5) * 1.6,
    paint: new THREE.MeshStandardMaterial({ color: ['#d7dde3', '#1f2933', '#8a1f22', '#2d4f7c', '#c9b28a', '#5b6570'][i % 6], roughness: 0.35, metalness: 0.6 }) })), []);
  useFrame(({ clock }) => {
    const g = ref.current; if (!g) return;
    cars.forEach((c, i) => {
      const car = g.children[i];
      let s = ((clock.elapsedTime * c.speed * c.dir + c.off) % 300 + 300) % 300 - 150;
      // cars yield the plaza: hop the roundabout
      if (Math.abs(s) < 13) s = Math.sign(s || 1) * 13;
      if (c.axis === 0) { car.position.set(s, 0, c.lane); car.rotation.y = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
      else { car.position.set(c.lane, 0, s); car.rotation.y = c.dir > 0 ? 0 : Math.PI; }
    });
  });
  return (
    <group ref={ref}>
      {cars.map((c, i) => (
        <group key={i}>
          <mesh position-y={0.42} castShadow material={c.paint}><boxGeometry args={[1.7, 0.55, 3.9]} /></mesh>
          <mesh position-y={0.85} castShadow material={c.paint}><boxGeometry args={[1.5, 0.45, 2]} /></mesh>
          <mesh position={[0.55, 0.45, 1.96]} material={mats.head}><boxGeometry args={[0.32, 0.12, 0.04]} /></mesh>
          <mesh position={[-0.55, 0.45, 1.96]} material={mats.head}><boxGeometry args={[0.32, 0.12, 0.04]} /></mesh>
          <mesh position={[0.55, 0.45, -1.96]} material={mats.tail}><boxGeometry args={[0.3, 0.1, 0.04]} /></mesh>
          <mesh position={[-0.55, 0.45, -1.96]} material={mats.tail}><boxGeometry args={[0.3, 0.1, 0.04]} /></mesh>
        </group>
      ))}
    </group>
  );
}

function DistrictName({ d }) {
  const tex = useMemo(() => {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
    const g = cv.getContext('2d');
    g.font = '600 76px Manrope Variable, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = d.team.color; g.globalAlpha = 0.85;
    g.letterSpacing = '18px'; g.fillText(d.team.name.toUpperCase(), 512, 66);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }, [d]);
  // painted on the avenue-side sidewalk, readable from the default camera
  const z = d.z - Math.sign(d.z) * 27.6;
  return (
    <mesh rotation-x={-Math.PI / 2} position={[d.x, 0.18, z]} raycast={() => null}>
      <planeGeometry args={[34, 4.25]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
    </mesh>
  );
}

// ---------- buildings ----------
function tiersFor(l) {
  const { w, d, h, kind } = l;
  if (kind === 0) { const ph = Math.min(3.45, h * 0.22); return [[w + 1, ph, d + 1], [w * 0.74, h - ph, d * 0.74]]; }
  if (kind === 1) return [[w, h * 0.55, d], [w * 0.8, h * 0.28, d * 0.8], [w * 0.58, h * 0.17, d * 0.58]];
  return [[w, h, d]];
}

function Building({ lot, t, selected, hovered, dimmed, onClick, onHover }) {
  const { e, x, z, h } = lot;
  // a mix of real office kinds: glass towers, sandstone or stucco blocks, and desert offices with sunshades
  const kind = Math.floor(hash(`${e.id}kind`) * 3);
  const facade = useMemo(() => facadeMaterial(OUTCOME[e.outcome][0], kind, x < 0 ? '#c99a74' : '#c9ad84'), [e.outcome, kind, x]);
  const tiers = useMemo(() => tiersFor(lot), [lot]);
  const g = useRef(), crane = useRef(), beam = useRef(), roofMat = useRef();
  const s = Date.parse(e.start), end = e.end ? Date.parse(e.end) : Date.parse(e.due);
  const [roofCol] = OUTCOME[e.outcome];
  const top = tiers.at(-1);
  const units = useMemo(() => {
    const r = n => hash(e.id + n);
    const list = [];
    for (let k = 0; k < 2 + Math.floor(r('u') * 3); k++) list.push([(r(`x${k}`) - 0.5) * top[0] * 0.6, (r(`z${k}`) - 0.5) * top[2] * 0.6, 0.6 + r(`s${k}`) * 0.9]);
    return list;
  }, [e.id, top]);
  let yAcc = 0;
  const tierY = tiers.map(([, th]) => { const y = yAcc; yAcc += th; return y; });
  useFrame((st, dt) => {
    const span = Math.max(day, end - s);
    let gr = THREE.MathUtils.clamp((t - s) / span, 0, 1);
    if (e.outcome === 'in-progress') gr = Math.min(gr, Math.max(0.2, e.done / (e.stories || 1)));
    if (e.outcome === 'abandoned') gr = Math.min(gr, 0.45);
    const target = t < s ? 0.0001 : Math.max(0.06, gr);
    const k = 1 - Math.exp(-dt * 5);
    const cur = g.current.scale.y;
    const ny = cur + (target - cur) * k;
    g.current.scale.y = ny;
    g.current.visible = ny > 0.005;
    const u = facade.userData.u;
    u.uTop.value = h * ny;
    u.uLit.value = t >= end && e.outcome !== 'in-progress' ? e.done / (e.stories || 1) : (e.done / (e.stories || 1)) * Math.min(1, gr);
    u.uSel.value += ((selected ? 1 : hovered ? 0.6 : 0) - u.uSel.value) * k;
    u.uDim.value += ((dimmed && !selected ? 1 : 0) - u.uDim.value) * k;
    const building = t >= s && (e.outcome === 'in-progress' || t < end);
    if (crane.current) { crane.current.visible = building && ny > 0.1; crane.current.position.y = h * ny; crane.current.rotation.y = st.clock.elapsedTime * 0.2 + x; }
    if (beam.current) { beam.current.visible = selected; beam.current.material.opacity = 0.14 + Math.sin(st.clock.elapsedTime * 2.5) * 0.05; }
  });
  return (
    <group position={[x, 0.16, z]}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.02} receiveShadow material={mats.pad} raycast={() => null}><planeGeometry args={[11.6, 11.6]} /></mesh>
      <group ref={g} scale-y={0.0001}
        onClick={ev => { ev.stopPropagation(); onClick(); }}
        onPointerOver={ev => { ev.stopPropagation(); onHover(true); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { onHover(false); document.body.style.cursor = ''; }}>
        {tiers.map(([tw, th, td], i) => (
          <mesh key={i} material={facade} castShadow receiveShadow position-y={tierY[i] + th / 2} scale={[tw, th, td]}><boxGeometry args={[1, 1, 1]} /></mesh>
        ))}
        {/* roof: parapet in the outcome colour, plant on top */}
        <group position-y={h}>
          <mesh position-y={0.14} castShadow><boxGeometry args={[top[0] + 0.2, 0.2, top[2] + 0.2]} /><meshStandardMaterial ref={roofMat} color={selected ? '#4c9bff' : '#2a3139'} roughness={0.7} /></mesh>
          <mesh position-y={0.22}><boxGeometry args={[top[0] + 0.34, 0.42, top[2] + 0.34]} /><meshStandardMaterial color={selected ? '#4c9bff' : roofCol} emissive={selected ? '#4c9bff' : roofCol} emissiveIntensity={2.2} toneMapped={false} /></mesh>
          <mesh position-y={0.46} receiveShadow><boxGeometry args={[top[0] - 0.1, 0.08, top[2] - 0.1]} /><meshStandardMaterial color="#3a4047" roughness={0.9} /></mesh>
          {units.map(([ux, uz, us], k) => <mesh key={k} position={[ux, 0.5 + us / 2, uz]} material={mats.plant} castShadow><boxGeometry args={[us * 1.2, us, us]} /></mesh>)}
          {h > 14 && <mesh position={[-top[0] * 0.25, 1.2, top[2] * 0.22]} material={mats.plant} castShadow><cylinderGeometry args={[0.7, 0.7, 1.8, 14]} /></mesh>}
        </group>
      </group>
      <group ref={crane} visible={false}>
        <mesh position={[top[0] / 2 + 0.6, 4.5, 0]} material={mats.crane} castShadow><boxGeometry args={[0.4, 9, 0.4]} /></mesh>
        <mesh position={[top[0] / 2 + 0.6 - 3.5, 9, 0]} material={mats.crane} castShadow><boxGeometry args={[11, 0.35, 0.35]} /></mesh>
        <mesh position={[top[0] / 2 + 0.6 + 2.2, 8.6, 0]} material={mats.plant}><boxGeometry args={[1.2, 0.8, 0.8]} /></mesh>
        <mesh position={[top[0] / 2 + 0.6 - 7.5, 6.5, 0]} material={mats.pole}><boxGeometry args={[0.04, 5, 0.04]} /></mesh>
      </group>
      <mesh ref={beam} position-y={70} visible={false} raycast={() => null}>
        <cylinderGeometry args={[Math.max(lot.w, lot.d) * 0.6, Math.max(lot.w, lot.d) * 0.75, 140, 40, 1, true]} />
        <meshBasicMaterial color="#8fd3ff" transparent opacity={0.16} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      {hovered && !selected && (
        <Html position={[0, h + 3, 0]} center style={{ pointerEvents: 'none' }} zIndexRange={[4, 0]}>
          <div className="tip"><b>{e.title}</b><span>{e.key} · {OUTCOME[e.outcome][1]}</span></div>
        </Html>
      )}
    </group>
  );
}

function Links({ c, lots, t, sel }) {
  const links = useMemo(() => c.epics.flatMap(e => (e.dependsOn ?? []).map(d => [e, d])).filter(([, d]) => lots.has(d)), [c, lots]);
  return links.filter(([e]) => Date.parse(e.start) <= t).map(([e, d]) => {
    const a = lots.get(e.id), b = lots.get(d);
    const on = sel === e.id || sel === d;
    const lift = 6 + Math.hypot(a.x - b.x, a.z - b.z) * 0.18;
    const pts = new THREE.QuadraticBezierCurve3(new THREE.Vector3(a.x, a.h + 0.5, a.z), new THREE.Vector3((a.x + b.x) / 2, Math.max(a.h, b.h) + lift, (a.z + b.z) / 2), new THREE.Vector3(b.x, b.h + 0.5, b.z)).getPoints(24);
    return <Line key={`${e.id}-${d}`} points={pts} color={on ? '#8fd3ff' : '#6d8296'} lineWidth={on ? 2.6 : 1.2} transparent opacity={on ? 1 : 0.35} dashed={!on} dashSize={1.2} gapSize={0.8} />;
  });
}

export function Rig({ lots, sel }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    const l = sel && lots.get(sel);
    if (l) c.setLookAt(l.x + 40, l.h + 34, l.z + 52, l.x, l.h * 0.45, l.z, true);
    else c.setLookAt(118, 92, 150, 0, 4, 6, true);
  }, [sel, lots]);
  // a slow drift when nothing is selected
  useFrame((_, dt) => { if (!sel && ref.current && !ref.current.active) ref.current.azimuthAngle += dt * 0.012; });
  return <CameraControls ref={ref} makeDefault smoothTime={0.7} minDistance={14} maxDistance={460} maxPolarAngle={Math.PI * 0.47} dollyToCursor />;
}

export function Sky() {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {},
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
      vec3 top = vec3(0.025, 0.04, 0.07), mid = vec3(0.07, 0.1, 0.16), glow = vec3(0.36, 0.22, 0.2);
      vec3 c = mix(mid, top, smoothstep(0.0, 0.5, h)); c = mix(c, glow, smoothstep(0.12, 0.0, h) * 0.55);
      gl_FragColor = vec4(c, 1.0); }`,
  }), []);
  return <mesh material={mat} scale={900} raycast={() => null}><sphereGeometry args={[1, 32, 16]} /></mesh>;
}

export default function CityScene({ c, lots, districts, parks, t, sel, hover, onlyTeam, onSelect, onHover, theme }) {
  // a real place (Tempe, Sydney or both) when a look is chosen; the original night city otherwise
  if (theme && theme.landmarks === 'place') {
    return (
      <>
        <SpecSky theme={theme} />
        <fog attach="fog" args={theme.fog} />
        <hemisphereLight args={theme.hemi} />
        <directionalLight position={theme.sun.map(v => v * 220).map((v, i) => (i === 1 ? Math.max(70, v) : v))} intensity={theme.key[1]} color={theme.key[0]} castShadow shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-140} shadow-camera-right={140} shadow-camera-top={140} shadow-camera-bottom={-140} shadow-camera-far={700} shadow-bias={-0.0004} shadow-normalBias={0.04} />
        <directionalLight position={[90, 60, -80]} intensity={theme.fill[1]} color={theme.fill[0]} />
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={1.2} color={theme.sunColor} position={theme.sun.map(v => v * 100)} scale={[200, 30, 1]} target={[0, 0, 0]} />
          <Lightformer form="rect" intensity={0.7} color={theme.sky[0]} position={[0, 90, 0]} rotation-x={Math.PI / 2} scale={[220, 220, 1]} />
        </Environment>
        <mesh rotation-x={-Math.PI / 2} position-y={-0.05} receiveShadow raycast={() => null}><planeGeometry args={[1400, 1400]} /><meshStandardMaterial color={theme.ground.color} roughness={1} /></mesh>
        <Scenery theme={theme} />
        <Places theme={theme} />
        <CityBody c={c} lots={lots} districts={districts} parks={parks} t={t} sel={sel} hover={hover} onlyTeam={onlyTeam} onSelect={onSelect} onHover={onHover} bloom={theme.bloom} />
      </>
    );
  }
  return (
    <>
      <Sky />
      <fog attach="fog" args={['#0d1420', 230, 620]} />
      <hemisphereLight args={['#b9cde6', '#151b22', 0.42]} />
      <directionalLight position={[-110, 95, 70]} intensity={1.7} color="#ffcf9e" castShadow shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-120} shadow-camera-right={120} shadow-camera-top={120} shadow-camera-bottom={-120} shadow-bias={-0.0004} shadow-normalBias={0.04} />
      <directionalLight position={[90, 60, -80]} intensity={0.35} color="#7fa7ff" />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={1.4} color="#ffb98a" position={[-80, 12, 60]} rotation-y={Math.PI / 3} scale={[160, 18, 1]} />
        <Lightformer form="rect" intensity={0.7} color="#8fb8ff" position={[0, 80, -80]} scale={[200, 60, 1]} />
      </Environment>
      <CityBody c={c} lots={lots} districts={districts} parks={parks} t={t} sel={sel} hover={hover} onlyTeam={onlyTeam} onSelect={onSelect} onHover={onHover} bloom={0.85} />
    </>
  );
}

function CityBody({ c, lots, districts, parks, t, sel, hover, onlyTeam, onSelect, onHover, bloom }) {
  return (
    <>
      <Streets districts={districts} parks={parks} />
      <Plaza />
      {districts.map(d => <DistrictName key={d.team.id} d={d} />)}
      {[...lots.values()].map(l => (
        <Building key={l.e.id} lot={l} t={t} selected={sel === l.e.id} hovered={hover === l.e.id} dimmed={!!onlyTeam && l.e.team !== onlyTeam}
          onClick={() => onSelect(l.e.id)} onHover={h => onHover(h ? l.e.id : null)} />
      ))}
      <Links c={c} lots={lots} t={t} sel={sel} />
      <Traffic />
      <ContactShadows position-y={0.2} scale={260} far={40} blur={2.2} opacity={0.45} resolution={1024} frames={1} />
      <Rig lots={lots} sel={sel} />
      <EffectComposer multisampling={4} enableNormalPass={false}>
        <N8AO halfRes aoRadius={4} distanceFalloff={1} intensity={2.2} color="#000000" />
        <Bloom intensity={0.55} luminanceThreshold={bloom} luminanceSmoothing={0.15} mipmapBlur />
        <Vignette offset={0.3} darkness={0.7} />
      </EffectComposer>
    </>
  );
}
