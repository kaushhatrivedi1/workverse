// The realistic look for the Spec City, drawn from real places: Tempe's lakefront offices (stucco, sunshade fins,
// palm-lined streets), Sydney's CBD (sandstone podiums under glass towers, jacarandas, blue street signs, light
// rail), and a timber-and-steel "habitat" tower for the tallest ticket, after the hybrid timber office towers going
// up in Sydney. Everything is made from simple shapes and shaders: no outside 3D models or images.
// Status stays easy to read: a ticket's problem floors light up in its status colour, and its roof carries a band
// of the same colour. Everything else looks like an ordinary office building.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const noRay = () => null;
// which city a spot belongs to: Tempe to the west, Sydney to the east in the fusion look
export const regionAt = (theme, x) => (theme.city === 'us' ? 'us' : theme.city === 'au' ? 'au' : x < 0 ? 'us' : 'au');

const STONE = { us: '#c98f66', au: '#c9a776' }; // Tempe stucco, Sydney sandstone
const TYPE = { glass: 0, stone: 1, fins: 2, habitat: 3 };

// ---------- facades ----------
function officeMaterial(type, stone, u) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0.2 });
  m.userData.u = u;
  m.customProgramCacheKey = () => `office${type}`;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, { uType: { value: type }, uStone: { value: new THREE.Color(stone) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vNn;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vNn;
      uniform float uTop; uniform float uSel; uniform float uDim; uniform vec3 uTint; uniform float uSeed; uniform float uN; uniform float uHB; uniform float uNight; uniform float uType; uniform vec3 uStone;
      float hh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
      float gWin = 0.0; float gLit = 0.0; float gHot = 0.0; float gSeam = 0.0; float gFrame = 0.0; float gGarden = 0.0; vec2 gCell = vec2(0.0); float gAA = 1.0;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (abs(vNn.y) < 0.5) {
        float s = abs(vNn.x) > 0.5 ? vW.z : vW.x;
        float y = vW.y - 0.3;
        float fy = fract(y / 0.78), fi = floor(y / 0.78);
        vec3 col = vec3(0.0);
        if (uType < 0.5) {            // curtain wall: glass between aluminium mullions and dark spandrels
          float fx = fract(s / 0.95);
          float mull = 1.0 - step(0.035, fx) * step(fx, 0.965);
          float spand = 1.0 - step(0.2, fy);
          gWin = (1.0 - mull) * (1.0 - spand);
          gFrame = max(mull, spand * 0.5);
          col = mix(mix(vec3(0.13, 0.19, 0.25), vec3(0.36, 0.47, 0.56), 1.0 - uNight), vec3(0.62, 0.65, 0.68), gFrame);
          gLit = step(0.38, hh(vec2(floor(s / 0.95), fi)));
        } else if (uType < 1.5) {     // masonry: punched windows in stone, with coursing
          float fx = fract(s / 0.9);
          gWin = step(0.28, fx) * step(fx, 0.72) * step(0.22, fy) * step(fy, 0.86);
          float course = step(0.06, fract(y / 0.26));
          col = mix(uStone * (0.9 + 0.1 * course) * (0.94 + 0.06 * hh(vec2(floor(s / 0.7), floor(y / 0.36)))), mix(vec3(0.07, 0.09, 0.11), vec3(0.25, 0.32, 0.38), 1.0 - uNight), gWin);
          gFrame = 1.0 - gWin;
          gLit = step(0.45, hh(vec2(floor(s / 0.9), fi)));
        } else if (uType < 2.5) {     // desert office: ribbon windows under deep sunshade fins
          float fin = 1.0 - step(0.17, fy);
          float pier = 1.0 - step(0.05, fract(s / 3.0));
          gWin = (1.0 - fin) * (1.0 - pier) * step(0.24, fy);
          gFrame = 1.0 - gWin;
          col = mix(mix(vec3(0.1, 0.14, 0.18), vec3(0.3, 0.4, 0.47), 1.0 - uNight), uStone * 1.12, gFrame);
          gLit = step(0.4, hh(vec2(floor(s / 1.0), fi)));
        } else {                      // habitat tower: a steel exoskeleton in X frames, four floors each, timber inside
          float yy = fract(y / 3.12), xx = fract(s / 4.2);
          float steel = 1.0 - step(0.03, min(abs(xx - yy), abs(xx - (1.0 - yy))));
          float edge = 1.0 - step(0.025, min(min(xx, 1.0 - xx), min(yy, 1.0 - yy)));
          float slab = 1.0 - step(0.08, fy);
          gGarden = step(mod(floor(y / 3.12), 2.0), 0.5) * step(yy, 0.24) * (1.0 - max(steel, edge));
          gFrame = max(max(steel, edge), slab * 0.6);
          gWin = (1.0 - gFrame) * (1.0 - gGarden);
          col = mix(vec3(0.16, 0.18, 0.2), vec3(0.88, 0.89, 0.9), max(steel, edge));
          col = mix(col, vec3(0.2, 0.42, 0.18), gGarden);
          gLit = step(0.25, hh(vec2(floor(s / 0.9), fi)));
        }
        // far away, windows blur into an even glow instead of flickering
        float aa = clamp(1.6 - max(fwidth(y / 0.78), fwidth(s / 0.95)) * 2.2, 0.0, 1.0);
        vec3 avg = mix(col, uType > 0.5 && uType < 2.5 ? mix(col, uStone, 0.5) : col, 0.5);
        col = mix(avg, col, aa);
        gWin = mix(0.45, gWin, aa); gLit = mix(0.55, gLit, aa); gAA = aa;
        gWin *= step(0.15, y) * step(vW.y, uTop - 0.25);
        gCell = vec2(floor(s / 0.95), fi);
        diffuseColor.rgb = col;
        if (uN > 0.0) {
          float b = clamp(floor(y / max(uTop - 0.3, 0.01) * uN), 0.0, uN - 1.0);
          gHot = step(abs(b - uHB), 0.1);
          float edgeB = fract(y / max(uTop - 0.3, 0.01) * uN);
          gSeam = step(1.5, uN) * step(edgeB, 0.025) * step(0.3, y) * step(vW.y, uTop - 0.5);
        }
      } else {
        diffuseColor.rgb = vec3(0.22, 0.23, 0.24);
      }
      diffuseColor.rgb *= 1.0 - uDim * 0.7;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(uType > 0.5 && uType < 1.5 ? 0.85 : 0.55, 0.06, gWin);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(0.15, mix(0.55, 0.9, uNight), gWin);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      // offices are lit from inside at dusk; a ticket's problem floors glow in its status colour
      vec3 inside = uType > 2.5 ? vec3(1.0, 0.76, 0.48) : vec3(1.0, 0.95, 0.86);
      float warn = step(0.5, uN);
      // only some lit offices take the status colour, so the building still reads as a building
      float tinted = warn * mix(0.2, step(0.8, hh(gCell + vec2(3.0, 0.0))), gAA);
      vec3 light = mix(inside, uTint * 1.4, tinted);
      float tintK = mix(0.05, 0.8, uNight) + tinted * (mix(0.35, 1.3, uNight) - mix(0.05, 0.8, uNight));
      float glow = mix(0.72, 0.45 + 0.55 * hh(gCell + vec2(7.0, 1.0)), gAA);
      totalEmissiveRadiance += gWin * gLit * light * glow * tintK;
      totalEmissiveRadiance += gSeam * uTint * 1.4;
      totalEmissiveRadiance += gHot * gWin * vec3(1.0, 0.97, 0.9) * 1.8;
      totalEmissiveRadiance += vec3(0.25, 0.55, 1.0) * uSel * 0.18;
      totalEmissiveRadiance *= 1.0 - uDim * 0.92;`);
  };
  return m;
}

/** The building's shape and materials: which kind of office it is, by where it stands and how tall it is. */
export function realLook(lot, tint, theme, tallest) {
  const { w, d, h, kind, x } = lot;
  const region = regionAt(theme, x);
  const type = tallest ? 'habitat' : kind === 0 ? 'glass' : kind === 1 ? 'stone' : region === 'us' ? 'fins' : 'stone';
  const u = { uTop: { value: 10 }, uSel: { value: 0 }, uDim: { value: 0 }, uTint: { value: new THREE.Color(tint) }, uSeed: { value: hash(lot.e.key) * 10 }, uN: { value: 0 }, uHB: { value: -1 }, uNight: { value: theme.night ?? 0.8 } };
  const mat = t => officeMaterial(TYPE[t], STONE[region], u);
  let tiers, mats;
  if (type === 'habitat') { tiers = [[w, 2.2, d], [w * 0.94, h - 2.2, d * 0.94]]; mats = [mat('glass'), mat('habitat')]; }
  else if (type === 'glass') { const p = Math.min(3.3, h * 0.25); tiers = [[w + 1, p, d + 1], [w * 0.8, h - p, d * 0.8]]; mats = [mat('stone'), mat('glass')]; }
  else if (type === 'stone') { tiers = h > 18 ? [[w, h * 0.55, d], [w * 0.74, h * 0.45, d * 0.74]] : [[w, h, d]]; mats = h > 18 ? [mat('stone'), mat('glass')] : [mat('stone')]; }
  else { tiers = [[w, h, d]]; mats = [mat('fins')]; }
  return { type, region, tiers, mats, u };
}

/** What sits on a roof: plant, a parapet, a band in the status colour, and a mast or a garden on the tallest. */
export function Roof({ look, top, col, crownRef }) {
  const [tw, , td] = top;
  const r = useMemo(() => [hash(`${tw}${td}a`), hash(`${tw}${td}b`)], [tw, td]);
  return (
    <group>
      <mesh position-y={0.1} receiveShadow><boxGeometry args={[tw - 0.3, 0.2, td - 0.3]} /><meshStandardMaterial color="#3a3d42" roughness={0.9} /></mesh>
      {/* parapet with the status band */}
      <mesh position-y={0.35}><boxGeometry args={[tw + 0.08, 0.5, td + 0.08]} /><meshStandardMaterial color={look.type === 'stone' ? '#a88d68' : '#9aa1a8'} roughness={0.6} metalness={0.3} transparent opacity={0.0} depthWrite={false} /></mesh>
      {/* a band of light round the top edge, like the lit crowns of real towers */}
      <mesh position-y={0.5}><boxGeometry args={[tw + 0.1, 0.16, td + 0.1]} /><meshBasicMaterial ref={crownRef} color={col} transparent toneMapped={false} /></mesh>
      <mesh position-y={0.52}><boxGeometry args={[tw - 0.2, 0.2, td - 0.2]} /><meshStandardMaterial color="#45484d" roughness={0.9} /></mesh>
      {look.type === 'habitat' ? (
        <group position-y={0.3}>
          {[-1, 1].map(i => <mesh key={i} position={[i * tw * 0.22, 0.6, 0]} castShadow><sphereGeometry args={[Math.min(tw, td) * 0.2, 10, 8]} /><meshStandardMaterial color="#3f6f35" roughness={1} /></mesh>)}
          <mesh position-y={0.25}><boxGeometry args={[tw * 0.9, 0.3, td * 0.9]} /><meshStandardMaterial color="#4e7a3e" roughness={1} /></mesh>
        </group>
      ) : (
        <group position-y={0.2}>
          <mesh position={[(r[0] - 0.5) * tw * 0.4, 0.6, (r[1] - 0.5) * td * 0.3]} castShadow><boxGeometry args={[tw * 0.32, 1.2, td * 0.28]} /><meshStandardMaterial color="#b8bcc0" roughness={0.6} metalness={0.4} /></mesh>
          <mesh position={[-(r[0] - 0.5) * tw * 0.5 - tw * 0.15, 0.35, td * 0.2]} castShadow><boxGeometry args={[tw * 0.18, 0.7, td * 0.18]} /><meshStandardMaterial color="#8d9196" roughness={0.7} /></mesh>
          {look.type === 'glass' && r[0] > 0.45 && <mesh position={[tw * 0.2, 3, -td * 0.15]} castShadow><cylinderGeometry args={[0.05, 0.12, 6, 6]} /><meshStandardMaterial color="#cfd3d6" metalness={0.8} roughness={0.3} /></mesh>}
        </group>
      )}
    </group>
  );
}

// ---------- painted text ----------
function textTex(text, { color = '#fff', bg = null, w = 1024, h = 128, size = 76, weight = 700, spacing = 6 } = {}) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16); }
  g.font = `${weight} ${size}px Manrope Variable, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color; g.letterSpacing = `${spacing}px`;
  let s = size; while (g.measureText(text).width > w - 60 && s > 20) { s -= 4; g.font = `${weight} ${s}px Manrope Variable, system-ui, sans-serif`; }
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** A street-name sign on a pole at the block's corner: green in Tempe, blue in Sydney. The street is the spec section. */
function StreetSign({ name, region, p }) {
  const tex = useMemo(() => textTex(name, { bg: region === 'us' ? '#0f6a3c' : '#173f8f', size: 70 }), [name, region]);
  return (
    <group position={p}>
      <mesh position-y={2.6} castShadow><cylinderGeometry args={[0.09, 0.09, 5.2, 8]} /><meshStandardMaterial color="#8c9399" metalness={0.7} roughness={0.4} /></mesh>
      <mesh position={[2.6, 4.9, 0]}><boxGeometry args={[5.4, 0.72, 0.06]} /><meshStandardMaterial color="#222" /></mesh>
      {[0.035, -0.035].map((z, i) => (
        <mesh key={i} position={[2.6, 4.9, z]} rotation-y={i ? Math.PI : 0} raycast={noRay}>
          <planeGeometry args={[5.4, 0.72]} /><meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.35} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- instanced street furniture ----------
function Many({ items, geometry, material, cast = false }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    items.forEach((it, i) => { o.position.set(...it.p); o.rotation.set(0, it.r ?? 0, 0); o.scale.set(...(it.s ?? [1, 1, 1])); o.updateMatrix(); ref.current.setMatrixAt(i, o.matrix); if (it.c) ref.current.setColorAt(i, new THREE.Color(it.c)); });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [items]);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow={cast} receiveShadow raycast={noRay} />;
}

const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  pole: new THREE.CylinderGeometry(0.07, 0.09, 1, 6),
  bulb: new THREE.SphereGeometry(0.28, 8, 6),
  trunk: new THREE.CylinderGeometry(0.16, 0.26, 1, 6),
  crown: new THREE.IcosahedronGeometry(1, 1),
  frond: new THREE.ConeGeometry(0.5, 3.6, 4, 1),
};
const MAT = {
  pole: new THREE.MeshStandardMaterial({ color: '#5d646b', metalness: 0.6, roughness: 0.5 }),
  bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(2.2), toneMapped: false }),
  trunk: new THREE.MeshStandardMaterial({ color: '#7a6048', roughness: 1 }),
  leaf: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }),
  paint: new THREE.MeshBasicMaterial({ color: '#d9d4c7', toneMapped: false, transparent: true, opacity: 0.75 }),
  car: new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.6, roughness: 0.35 }),
  cabin: new THREE.MeshStandardMaterial({ color: '#16202a', metalness: 0.9, roughness: 0.1 }),
  head: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4d8').multiplyScalar(3), toneMapped: false }),
  tail: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3040').multiplyScalar(2.5), toneMapped: false }),
};

// the street grid around the blocks: one avenue between each row of blocks, one at each end
function streetPlan(districts) {
  const rows = [...new Set(districts.map(d => d.z))].sort((a, b) => a - b);
  const half = Math.max(...districts.map(d => Math.abs(d.x) + d.w / 2)) + 4.5;
  const avenues = [rows[0] - 16, ...rows.slice(1).map((z, i) => (z + rows[i]) / 2), rows.at(-1) + 16];
  const ends = [-half - 6, half + 6];
  return { rows, avenues, ends, half, z0: avenues[0] - 6, z1: avenues.at(-1) + 6 };
}

const CAR_COLS = ['#e9e9e9', '#20252b', '#8a9199', '#b3261e', '#1f4f8f', '#d8d2c4', '#2f5d3a', '#e0e3e6'];

function Traffic({ plan }) {
  const body = useRef(), cab = useRef(), head = useRef(), tail = useRef();
  // each car drives one lane of an avenue, east or west, and wraps around at the end streets
  const cars = useMemo(() => {
    const out = [];
    plan.avenues.forEach((z, ai) => {
      for (let k = 0; k < 7; k++) {
        const dir = k % 2 ? 1 : -1;
        out.push({ z: z + dir * 1.6, dir, off: hash(`car${ai}${k}`), speed: 7 + hash(`s${ai}${k}`) * 6, c: CAR_COLS[Math.floor(hash(`c${ai}${k}`) * CAR_COLS.length)] });
      }
    });
    return out;
  }, [plan]);
  const span = (plan.ends[1] - plan.ends[0]) + 20;
  useLayoutEffect(() => { cars.forEach((c, i) => body.current.setColorAt(i, new THREE.Color(c.c))); body.current.instanceColor.needsUpdate = true; }, [cars]);
  const o = useMemo(() => new THREE.Object3D(), []);
  useFrame(st => {
    const t = st.clock.elapsedTime;
    cars.forEach((c, i) => {
      const s = ((c.off * span + t * c.speed) % span);
      const x = c.dir > 0 ? plan.ends[0] - 10 + s : plan.ends[1] + 10 - s;
      const ry = c.dir > 0 ? 0 : Math.PI;
      const put = (ref, dx, dy, sx, sy, sz) => { o.position.set(x + dx * c.dir, dy, c.z); o.rotation.set(0, ry, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); ref.current.setMatrixAt(i, o.matrix); };
      put(body, 0, 0.72, 3.4, 0.7, 1.55);
      put(cab, -0.15, 1.3, 1.9, 0.55, 1.4);
      put(head, 1.72, 0.78, 0.06, 0.16, 1.2);
      put(tail, -1.72, 0.8, 0.06, 0.14, 1.25);
    });
    for (const r of [body, cab, head, tail]) r.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <instancedMesh ref={body} args={[GEO.box, MAT.car, cars.length]} castShadow raycast={noRay} />
      <instancedMesh ref={cab} args={[GEO.box, MAT.cabin, cars.length]} raycast={noRay} />
      <instancedMesh ref={head} args={[GEO.box, MAT.head, cars.length]} raycast={noRay} />
      <instancedMesh ref={tail} args={[GEO.box, MAT.tail, cars.length]} raycast={noRay} />
    </group>
  );
}

/** A light-rail tram on the avenue behind the city, with a stop. Tempe and Sydney both run one through downtown. */
function LightRail({ plan, region }) {
  const tram = useRef();
  const z = plan.avenues[0] - 4.2;
  const len = plan.ends[1] - plan.ends[0] + 60;
  const sign = useMemo(() => textTex(region === 'us' ? 'Mill Ave / Downtown Tempe' : 'Circular Quay', { bg: region === 'us' ? '#2d2a6e' : '#d0202c', size: 64 }), [region]);
  useFrame(st => { const t = (st.clock.elapsedTime * 9) % (2 * len); const s = t < len ? t : 2 * len - t; tram.current.position.x = plan.ends[0] - 30 + s; });
  return (
    <group>
      {[-0.7, 0.7].map(dz => <mesh key={dz} position={[0, 0.2, z + dz]} raycast={noRay}><boxGeometry args={[len + 80, 0.1, 0.14]} /><meshStandardMaterial color="#9aa0a6" metalness={0.9} roughness={0.25} /></mesh>)}
      <mesh position={[0, 0.12, z]} raycast={noRay}><boxGeometry args={[len + 80, 0.06, 2.6]} /><meshStandardMaterial color="#3d3f43" roughness={1} /></mesh>
      <group ref={tram} position-z={z}>
        {[0, 1, 2].map(i => (
          <group key={i} position-x={i * 6.4}>
            <mesh position-y={1.55} castShadow><boxGeometry args={[6, 2.3, 2.3]} /><meshStandardMaterial color={region === 'us' ? '#e9ecef' : '#e6e6e6'} metalness={0.3} roughness={0.4} /></mesh>
            <mesh position-y={1.9}><boxGeometry args={[5.6, 0.75, 2.34]} /><meshStandardMaterial color="#121820" emissive="#ffe7b8" emissiveIntensity={0.7} metalness={0.8} roughness={0.15} /></mesh>
            <mesh position-y={0.7}><boxGeometry args={[6.02, 0.3, 2.32]} /><meshStandardMaterial color={region === 'us' ? '#3b2f8f' : '#d0202c'} /></mesh>
          </group>
        ))}
      </group>
      {/* the stop: a canopy and a sign */}
      <group position={[plan.ends[0] + 30, 0, z - 3.2]}>
        <mesh position-y={0.25} receiveShadow><boxGeometry args={[14, 0.5, 2.2]} /><meshStandardMaterial color="#b7b2a8" roughness={0.9} /></mesh>
        <mesh position-y={3.2} castShadow><boxGeometry args={[12, 0.15, 2.6]} /><meshStandardMaterial color="#e7e9ea" metalness={0.4} roughness={0.4} /></mesh>
        {[-5, 5].map(x => <mesh key={x} position={[x, 1.75, -0.8]}><cylinderGeometry args={[0.08, 0.08, 3, 6]} /><meshStandardMaterial color="#5b6168" /></mesh>)}
        <mesh position={[0, 4.1, 0]} raycast={noRay}><planeGeometry args={[9, 1.1]} /><meshStandardMaterial map={sign} emissive="#fff" emissiveMap={sign} emissiveIntensity={0.4} toneMapped={false} /></mesh>
      </group>
    </group>
  );
}

/** A big place name painted on the ground, like a map label. */
function PlaceName({ text, p, size = 46 }) {
  const tex = useMemo(() => textTex(text, { color: 'rgba(255,255,255,0.85)', size: 90, weight: 800, spacing: 24, w: 2048, h: 160 }), [text]);
  return <mesh rotation-x={-Math.PI / 2} position={p} raycast={noRay}><planeGeometry args={[size, size * 0.078]} /><meshBasicMaterial map={tex} transparent opacity={0.55} toneMapped={false} depthWrite={false} /></mesh>;
}

/** Streets, sidewalks, signs, lamps, trees, cars and the tram around the Spec City's blocks. */
export function Streetscape({ districts, theme }) {
  const plan = useMemo(() => streetPlan(districts), [districts]);
  const W = plan.ends[1] - plan.ends[0] + 40, D = plan.z1 - plan.z0;
  const { lamps, bulbs, trunks, crowns, fronds, dashes } = useMemo(() => {
    const lamps = [], bulbs = [], trunks = [], crowns = [], fronds = [], dashes = [];
    for (const d of districts) {
      const hw = d.w / 2 + 3, hd = d.d / 2 + 3;
      const region = regionAt(theme, d.x);
      for (const side of [-1, 1]) {
        const z = d.z + side * hd;
        for (let x = -hw + 2; x <= hw - 1; x += 8) {
          lamps.push({ p: [d.x + x, 2.6, z], s: [1, 5.2, 1] });
          bulbs.push({ p: [d.x + x, 5.25, z] });
        }
        for (let x = -hw + 6; x <= hw - 3; x += 8) {
          const tx = d.x + x, k = hash(`${d.name}${x}${side}`);
          if (region === 'us') {
            trunks.push({ p: [tx, 3.4, z], s: [0.9, 6.8, 0.9] });
            for (let f = 0; f < 6; f++) fronds.push({ p: [tx + Math.cos(f) * 1.2, 6.8, z + Math.sin(f) * 1.2], r: f, s: [1, 1, 1] });
          } else {
            trunks.push({ p: [tx, 1.4, z], s: [1, 2.8, 1] });
            crowns.push({ p: [tx, 3.8, z], s: [1.5 + k * 0.4, 1.2 + k * 0.3, 1.5 + k * 0.4], c: k > 0.45 ? '#8e6fc4' : '#4d7a3c' }); // jacaranda or plane tree
          }
        }
      }
    }
    for (const z of plan.avenues) for (let x = plan.ends[0]; x < plan.ends[1]; x += 6) dashes.push({ p: [x, 0.115, z], s: [3, 0.02, 0.22] });
    for (const x of plan.ends) for (let z = plan.z0 + 4; z < plan.z1 - 4; z += 6) dashes.push({ p: [x, 0.115, z], s: [0.22, 0.02, 3] });
    // zebra crossings where the avenues meet the end streets
    for (const z of plan.avenues) for (const x of plan.ends) for (let k = -2; k <= 2; k++) dashes.push({ p: [x + (x < 0 ? 6 : -6), 0.116, z + k * 1.3], s: [3.2, 0.02, 0.65] });
    return { lamps, bulbs, trunks, crowns, fronds, dashes };
  }, [districts, theme, plan]);
  const frondMat = useMemo(() => { const m = MAT.leaf.clone(); m.color.set('#3f7a3a'); return m; }, []);
  const fusion = !theme.city;
  return (
    <group>
      {/* asphalt under the whole downtown, a little wet so lights reflect */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.1, (plan.z0 + plan.z1) / 2]} receiveShadow raycast={noRay}>
        <planeGeometry args={[W, D]} /><meshStandardMaterial color="#2a2c30" roughness={0.62} metalness={0.25} />
      </mesh>
      <Many items={dashes} geometry={GEO.box} material={MAT.paint} />
      <Many items={lamps} geometry={GEO.pole} material={MAT.pole} cast />
      <Many items={bulbs} geometry={GEO.bulb} material={MAT.bulb} />
      <Many items={trunks} geometry={GEO.trunk} material={MAT.trunk} cast />
      {crowns.length > 0 && <Many items={crowns} geometry={GEO.crown} material={MAT.leaf} cast />}
      {fronds.length > 0 && <FrondMany items={fronds} material={frondMat} />}
      {districts.map(d => <StreetSign key={d.name} name={d.name} region={regionAt(theme, d.x)} p={[d.x - d.w / 2 - 3.6, 0, d.z + d.d / 2 + 3.6]} />)}
      <Traffic plan={plan} />
      <LightRail plan={plan} region={theme.city === 'au' ? 'au' : 'us'} />
      <Places theme={theme} />
      {(fusion || theme.city === 'us') && <PlaceName text={fusion ? 'TEMPE · ARIZONA' : 'DOWNTOWN TEMPE · ARIZONA'} p={[fusion ? -230 : 0, 0.2, 130]} />}
      {(fusion || theme.city === 'au') && <PlaceName text={fusion ? 'SYDNEY HARBOUR · NSW' : 'SYDNEY CBD · NSW'} p={[fusion ? 230 : 0, 0.25, fusion ? 130 : 150]} />}
    </group>
  );
}

// palm fronds lean out from the crown
function FrondMany({ items, material }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    items.forEach((it, i) => { o.position.set(...it.p); o.rotation.set(0, it.r * 1.05, 1.15); o.updateMatrix(); ref.current.setMatrixAt(i, o.matrix); });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [items]);
  return <instancedMesh ref={ref} args={[GEO.frond, material, items.length]} castShadow raycast={noRay} />;
}

/** A city block: a raised sidewalk with a kerb, paving, and the block's status as a thin line at the kerb. */
export function Block({ d, col }) {
  return (
    <group position={[d.x, 0, d.z]}>
      <mesh position-y={0.17} receiveShadow raycast={noRay}><boxGeometry args={[d.w + 6, 0.34, d.d + 6]} /><meshStandardMaterial color="#8f8b84" roughness={0.95} /></mesh>
      <mesh position-y={0.345} receiveShadow raycast={noRay}><boxGeometry args={[d.w + 2.6, 0.02, d.d + 2.6]} /><meshStandardMaterial color="#6f6b66" roughness={0.9} /></mesh>
      <mesh position={[0, 0.36, d.d / 2 + 3]} raycast={noRay}><boxGeometry args={[d.w + 6, 0.04, 0.12]} /><meshBasicMaterial color={col} transparent opacity={0.8} toneMapped={false} /></mesh>
    </group>
  );
}

// ---------- more places around downtown ----------
/** Tempe Town Lake in front of the city, crossed by a bridge of concrete arches, with rowing boats. */
function TownLake({ x0, x1 }) {
  const z = 172, w = x1 - x0, boats = useRef();
  const arches = useMemo(() => Array.from({ length: 9 }, (_, i) => -30 + i * 7.5), []);
  useFrame(st => { if (boats.current) boats.current.children.forEach((b, i) => { b.position.x = x0 + 20 + ((st.clock.elapsedTime * (2 + i) + i * 70) % (w - 40)); }); });
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, 0.14, z]} receiveShadow raycast={noRay}>
        <planeGeometry args={[w, 34]} /><meshStandardMaterial color="#2c6f88" metalness={0.75} roughness={0.08} emissive="#123a4a" emissiveIntensity={0.25} />
      </mesh>
      {/* the bridge: a deck on a row of arches */}
      <group position={[(x0 + x1) / 2 + w * 0.18, 0, z]} rotation-y={Math.PI / 2}>
        <mesh position-y={4.6} castShadow receiveShadow><boxGeometry args={[70, 0.8, 6]} /><meshStandardMaterial color="#cbbba4" roughness={0.9} /></mesh>
        {arches.map(x => (
          <mesh key={x} position={[x, 0.2, 0]} castShadow raycast={noRay}>
            <torusGeometry args={[3.4, 0.55, 8, 24, Math.PI]} /><meshStandardMaterial color="#c4b298" roughness={0.9} />
          </mesh>
        ))}
      </group>
      <group ref={boats}>
        {[0, 1, 2].map(i => <mesh key={i} position={[0, 0.35, z - 8 + i * 7]} castShadow raycast={noRay}><boxGeometry args={[5, 0.3, 0.6]} /><meshStandardMaterial color={['#e8e8e8', '#c33b2b', '#2b5fa6'][i]} /></mesh>)}
      </group>
      <PlaceName text="TEMPE TOWN LAKE" p={[x0 + 70, 0.2, z + 11]} size={40} />
    </group>
  );
}

/** A football stadium by the butte, its floodlights on. */
function Stadium({ p }) {
  const lights = useMemo(() => [[-26, -16], [26, -16], [-26, 16], [26, 16]], []);
  return (
    <group position={p}>
      <mesh position-y={3.2} castShadow receiveShadow raycast={noRay} scale={[1.45, 1, 1]}>
        <cylinderGeometry args={[22, 19, 6.4, 40, 1, true]} /><meshStandardMaterial color="#c9c3b8" roughness={0.8} side={THREE.DoubleSide} />
      </mesh>
      <mesh position-y={5.2} raycast={noRay} scale={[1.45, 1, 1]}><cylinderGeometry args={[21.6, 16, 3.6, 40, 1, true]} /><meshStandardMaterial color="#7a2f35" roughness={0.9} side={THREE.DoubleSide} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.4} receiveShadow raycast={noRay} scale={[1.45, 1, 1]}><circleGeometry args={[15.5, 40]} /><meshStandardMaterial color="#3f8a3a" roughness={1} /></mesh>
      {lights.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x * 1.3, 0, z * 1.3]}>
          <mesh position-y={8} raycast={noRay}><cylinderGeometry args={[0.25, 0.35, 16, 6]} /><meshStandardMaterial color="#9aa0a6" metalness={0.6} roughness={0.4} /></mesh>
          <mesh position-y={16.4} raycast={noRay}><boxGeometry args={[3, 1.4, 0.4]} /><meshBasicMaterial color={new THREE.Color('#fff8e6').multiplyScalar(2.5)} toneMapped={false} /></mesh>
        </group>
      ))}
    </group>
  );
}

/** A ferry wharf on the harbour with green-and-cream ferries coming and going. */
function Wharf({ p }) {
  const ferries = useRef();
  useFrame(st => {
    if (!ferries.current) return;
    ferries.current.children.forEach((f, i) => {
      const t = (st.clock.elapsedTime * 0.05 + i / 3) % 1;
      const out = t < 0.5 ? t * 2 : 2 - t * 2;
      f.position.set(i * 12 - 12, 0.2, -6 - out * 120);
      f.rotation.y = t < 0.5 ? 0 : Math.PI;
    });
  });
  return (
    <group position={p}>
      {[-12, 0, 12].map(x => <mesh key={x} position={[x, 0.6, 4]} receiveShadow castShadow raycast={noRay}><boxGeometry args={[6, 1.2, 14]} /><meshStandardMaterial color="#7c6a55" roughness={0.9} /></mesh>)}
      {[-12, 0, 12].map(x => <mesh key={`r${x}`} position={[x, 3.2, 8]} castShadow raycast={noRay}><boxGeometry args={[6.4, 0.3, 6]} /><meshStandardMaterial color="#e6e2d6" roughness={0.6} /></mesh>)}
      <group ref={ferries}>
        {[0, 1, 2].map(i => (
          <group key={i}>
            <mesh position-y={0.7} castShadow><boxGeometry args={[4, 1.4, 10]} /><meshStandardMaterial color="#1f5b3a" roughness={0.5} /></mesh>
            <mesh position-y={2.1}><boxGeometry args={[3.4, 1.4, 7]} /><meshStandardMaterial color="#efe6c8" roughness={0.5} emissive="#ffe3a8" emissiveIntensity={0.25} /></mesh>
            <mesh position={[0, 3.3, -1]}><cylinderGeometry args={[0.35, 0.4, 1.2, 8]} /><meshStandardMaterial color="#e8b630" /></mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/** Hot-air balloons drifting over the desert at dawn and dusk, as they do over the Phoenix valley. */
function Balloons({ x0, x1 }) {
  const g = useRef();
  const list = useMemo(() => [['#e94f37', '#f6c445'], ['#3c6fd8', '#ffffff'], ['#7b3fa0', '#f39c3d']].map((c, i) => ({ c, x: x0 + (i + 0.5) * (x1 - x0) / 3, z: -120 + i * 70, y: 70 + i * 18 })), [x0, x1]);
  useFrame(st => { if (g.current) g.current.children.forEach((b, i) => { const t = st.clock.elapsedTime * 0.15 + i * 2; b.position.set(list[i].x + Math.sin(t) * 12, list[i].y + Math.sin(t * 1.7) * 3, list[i].z + Math.cos(t * 0.8) * 8); }); });
  return (
    <group ref={g}>
      {list.map(({ c }, i) => (
        <group key={i}>
          <mesh castShadow raycast={noRay} scale={[1, 1.2, 1]}><sphereGeometry args={[5, 16, 12]} /><meshStandardMaterial color={c[0]} roughness={0.7} /></mesh>
          <mesh position-y={0.4} raycast={noRay} scale={[1.01, 0.35, 1.01]}><sphereGeometry args={[5, 16, 12]} /><meshStandardMaterial color={c[1]} roughness={0.7} /></mesh>
          <mesh position-y={-7.8} raycast={noRay}><boxGeometry args={[1.4, 1.1, 1.4]} /><meshStandardMaterial color="#7b5a3c" /></mesh>
        </group>
      ))}
    </group>
  );
}

/** The landmarks around downtown, by place: the lake, stadium and balloons for Tempe; the wharf for Sydney. */
export function Places({ theme }) {
  const fusion = !theme.city, us = fusion || theme.city === 'us', au = fusion || theme.city === 'au';
  return (
    <group>
      {us && <TownLake x0={fusion ? -330 : -330} x1={fusion ? -10 : 330} />}
      {us && <Stadium p={[fusion ? -200 : -180, 0, -40]} />}
      {us && <Balloons x0={fusion ? -320 : -300} x1={fusion ? -150 : 300} />}
      {au && <Wharf p={[fusion ? 200 : 150, 0, 60]} />}
    </group>
  );
}
