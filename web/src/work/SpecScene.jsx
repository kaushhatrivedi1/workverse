// The Spec City scene. Each district is a spec section and each building a Jira ticket. Behind the city stand the
// three sources a ticket must agree with: the Confluence spec, the meeting notes and the API file. Every open gap is
// an arc of light from its source to the ticket, so you can see where drift starts.
// Buildings are tinted glass in their status colour: green agrees, amber has an open question, red contradicts a
// source and sends up a column of light whose height is the rework at stake. On load the camera sweeps in while the
// city rises; a meeting edit fires new arcs from the meeting hall.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { CameraControls, ContactShadows, Environment, Grid, Html, Lightformer, MeshReflectorMaterial, QuadraticBezierLine, Sparkles } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, N8AO } from '@react-three/postprocessing';
import * as THREE from 'three';
import { Sky } from './CityScene.jsx';
import { ArchBridge, Butte, SailHall, Scenery, SpecSky } from './specThemes.jsx';
import { Block, Roof, Streetscape, realLook } from './realCity.jsx';

export const STATE = {
  aligned: ['#3ee0a5', 'Matches its sources'],
  question: ['#ffb547', 'Open question'],
  contradicts: ['#ff5468', 'Contradicts a source'],
};

// where each kind of gap comes from
export const SOURCES = {
  spec: { label: 'Confluence spec', glyph: '▤', color: '#5b9dff', x: -70 },
  meeting: { label: 'Meeting notes', glyph: '◐', color: '#ffb547', x: 0 },
  api: { label: 'API file', glyph: '{ }', color: '#35d6c6', x: 70 },
};
export const sourceOf = type => (type === 'meeting_change' ? 'meeting' : type === 'contract_mismatch' ? 'api' : 'spec');

const PITCH = 12, GAP = 10, COLS = 4, SOURCE_Z = -66;
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

// ---------- layout ----------
export function specLayout(city) {
  const lots = new Map(), districts = [];
  const widths = city.sections.map(s => Math.max(2, s.tickets.length) * PITCH);
  const colW = Math.max(...widths, 2 * PITCH) + GAP;
  const rows = Math.ceil(city.sections.length / COLS);
  const rowD = PITCH + GAP + 10;
  let order = 0;
  city.sections.forEach((s, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const cols = Math.min(COLS, city.sections.length - row * COLS);
    const cx = (col - (cols - 1) / 2) * colW, cz = (row - (rows - 1) / 2) * rowD + 12;
    const w = Math.max(2, s.tickets.length) * PITCH;
    districts.push({ name: s.name, x: cx, z: cz, w, d: PITCH, state: worst(s.tickets), count: s.tickets.length });
    s.tickets.forEach((t, k) => {
      const x = cx - w / 2 + PITCH / 2 + k * PITCH + (s.tickets.length === 1 ? PITCH / 2 : 0);
      const bw = 6 + hash(t.key) * 1.6, bd = 5.8 + hash(`${t.key}d`) * 1.4;
      lots.set(t.key, { e: t, x, z: cz, w: bw, d: bd, h: 8 + t.size * 2.2, kind: Math.floor(hash(`${t.key}k`) * 3), order: order++ });
    });
  });
  return { lots, districts };
}
const worst = tickets => (tickets.some(t => t.state === 'contradicts') ? 'contradicts' : tickets.some(t => t.state === 'question') ? 'question' : 'aligned');

function tiersFor({ w, d, h, kind }, blocky) {
  if (blocky) { const q = v => Math.max(4, Math.round(v / 2) * 2); return kind === 1 ? [[q(w), q(h * 0.6), q(d)], [q(w) - 2, q(h) - q(h * 0.6), q(d) - 2]] : [[q(w), q(h), q(d)]]; }
  if (kind === 0) { const ph = Math.min(3, h * 0.2); return [[w + 1, ph, d + 1], [w * 0.76, h - ph, d * 0.76]]; }
  if (kind === 1) return [[w, h * 0.62, d], [w * 0.78, h * 0.38, d * 0.78]];
  return [[w, h, d]];
}
const ease = x => 1 - (1 - x) ** 3;

// ---------- tinted glass with a window grid lit in the ticket's status colour ----------
function glassMaterial(tint, blocky) {
  const c = new THREE.Color(tint);
  const m = blocky
    ? new THREE.MeshStandardMaterial({ color: new THREE.Color('#c9c2b6').lerp(c, 0.55), roughness: 0.9, metalness: 0 })
    : new THREE.MeshStandardMaterial({ color: new THREE.Color('#0d141d').lerp(c, 0.12), roughness: 0.22, metalness: 0.75 });
  // uN gaps split the facade into bands of floors, one per gap; uHB is the band under the pointer (-1 for none)
  m.userData.u = { uTop: { value: 10 }, uSel: { value: 0 }, uDim: { value: 0 }, uTint: { value: c }, uSeed: { value: hash(tint) * 10 }, uN: { value: 0 }, uHB: { value: -1 }, uBlock: { value: blocky ? 1 : 0 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vNn;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vNn; uniform float uTop; uniform float uSel; uniform float uDim; uniform vec3 uTint; uniform float uSeed; uniform float uN; uniform float uHB; uniform float uBlock;
      float hh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
      float gWin = 0.0; float gLit = 0.0; float gBand = 0.0; float gHot = 0.0; float gSeam = 0.0;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (abs(vNn.y) < 0.5) {
        float u = (abs(vNn.x) > 0.5 ? vW.z : vW.x) / 1.3;
        float fy = vW.y / 1.1;
        vec2 f = vec2(fract(u), fract(fy));
        gWin = step(1.1, vW.y) * step(0.14, f.x) * step(f.x, 0.86) * step(0.3, f.y) * step(f.y, 0.82) * step(vW.y, uTop - 0.4);
        gLit = step(0.45, hh(vec2(floor(u), floor(fy))));
        gBand = smoothstep(1.2, 0.0, abs(vW.y - uTop + 0.6)) + smoothstep(0.9, 0.0, vW.y) * 0.6;
        if (uN > 0.0) {
          float b = clamp(floor((vW.y - 0.3) / max(uTop - 0.3, 0.01) * uN), 0.0, uN - 1.0);
          gHot = step(abs(b - uHB), 0.1);
          float edge = fract((vW.y - 0.3) / max(uTop - 0.3, 0.01) * uN);
          gSeam = step(0.5, uN) * step(edge, 0.03) * step(0.2, vW.y) * step(vW.y, uTop - 0.5) * step(1.5, uN);
        }
        if (uBlock > 0.5) {
          vec2 cell = floor(vec2(abs(vNn.x) > 0.5 ? vW.z : vW.x, vW.y) / 2.0);
          vec2 fc = fract(vec2(abs(vNn.x) > 0.5 ? vW.z : vW.x, vW.y) / 2.0);
          float seam = 1.0 - step(0.06, fc.x) * step(fc.x, 0.94) * step(0.06, fc.y) * step(fc.y, 0.94);
          diffuseColor.rgb *= (0.86 + hh(cell) * 0.24) * (1.0 - seam * 0.35);
          gWin = step(2.0, vW.y) * step(vW.y, uTop - 1.0) * step(0.62, hh(cell + 7.0)) * (1.0 - seam);
          gLit = step(0.3, hh(cell + 3.0));
        }
      }
      diffuseColor.rgb *= 1.0 - uDim * 0.75;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.05, gWin);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec3 warm = mix(uTint, vec3(1.0, 0.92, 0.8), 0.35);
      totalEmissiveRadiance += gWin * (gLit * warm * 0.9 + (1.0 - gLit) * uTint * 0.08);
      totalEmissiveRadiance += gBand * uTint * 0.55 + gSeam * uTint * 1.2;
      totalEmissiveRadiance += gHot * gWin * vec3(1.0, 0.95, 0.85) * 1.6 + gHot * uTint * 0.12;
      totalEmissiveRadiance += vec3(0.25, 0.55, 1.0) * uSel * 0.22;
      totalEmissiveRadiance *= 1.0 - uDim * 0.92;`);
  };
  return m;
}

// a vertical gradient, so columns of light fade out as they rise
const fadeTex = (() => {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128;
  const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(cv);
})();

// ---------- painted text ----------
function useLabel(text, { color = '#e6edf5', size = 72, spacing = 14, alpha = 1 } = {}) {
  return useMemo(() => {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
    const g = cv.getContext('2d');
    g.font = `700 ${size}px Manrope Variable, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color; g.globalAlpha = alpha; g.letterSpacing = `${spacing}px`;
    g.fillText(text.toUpperCase(), 512, 66);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }, [text, color, size, spacing, alpha]);
}

function District({ d, real }) {
  const tex = useLabel(d.name, { alpha: 0.92 });
  const [col] = STATE[d.state];
  if (real) {
    return (
      <group>
        <Block d={d} col={col} />
        <mesh rotation-x={-Math.PI / 2} position={[d.x, 0.13, d.z + d.d / 2 + 6.6]} raycast={() => null}>
          <planeGeometry args={[Math.min(30, d.w + 8), 3.7]} />
          <meshBasicMaterial map={tex} transparent opacity={0.8} toneMapped={false} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  return (
    <group position={[d.x, 0, d.z]}>
      <mesh position-y={0.15} receiveShadow raycast={() => null}><boxGeometry args={[d.w + 3, 0.3, d.d + 3]} /><meshStandardMaterial color="#121a24" roughness={0.6} metalness={0.4} /></mesh>
      <mesh position={[0, 0.31, d.d / 2 + 1.45]} raycast={() => null}><boxGeometry args={[d.w + 3, 0.06, 0.2]} /><meshBasicMaterial color={col} toneMapped={false} /></mesh>
      <mesh position={[0, 0.31, -d.d / 2 - 1.45]} raycast={() => null}><boxGeometry args={[d.w + 3, 0.04, 0.1]} /><meshBasicMaterial color={col} transparent opacity={0.35} toneMapped={false} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.32, d.d / 2 + 4.6]} raycast={() => null}>
        <planeGeometry args={[Math.min(34, d.w + 10), 4.25]} />
        <meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

// ---------- the three sources behind the city; click one to read it ----------
function Source({ id, count, pulse, onOpen, place, blocky }) {
  const s = SOURCES[id];
  const core = useRef(), halo = useRef(), spin = useRef();
  // the label mounts a moment after the landmark: mounting it in the same pass as the canvas loses it in dev mode
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 60); return () => clearTimeout(t); }, []);
  useFrame((st, dt) => {
    const t = st.clock.elapsedTime;
    const p = pulse.current[id] ? Math.max(0, 1 - (t - pulse.current[id]) / 1.6) : 0;
    core.current.emissiveIntensity = 1.6 + Math.sin(t * 1.4 + s.x) * 0.35 + p * 4;
    halo.current.scale.setScalar(1 + p * 1.6 + Math.sin(t * 1.1) * 0.03);
    halo.current.material.opacity = 0.35 + p * 0.5;
    spin.current.rotation.y += dt * 0.25;
  });
  const glass = <meshStandardMaterial color="#0b121c" roughness={0.18} metalness={0.85} />;
  const glow = <meshStandardMaterial ref={core} color={s.color} emissive={s.color} emissiveIntensity={1.6} toneMapped={false} />;
  return (
    <group position={[s.x, 0, SOURCE_Z]}
      onClick={ev => { ev.stopPropagation(); onOpen(id); }}
      onPointerOver={ev => { ev.stopPropagation(); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { document.body.style.cursor = ''; }}>
      {/* plinth */}
      {!place && <mesh position-y={0.6} receiveShadow castShadow><cylinderGeometry args={[13, 14, 1.2, 64]} />{glass}</mesh>}
      <mesh ref={halo} rotation-x={-Math.PI / 2} position-y={place ? 0.2 : 1.25} raycast={() => null}>
        <ringGeometry args={place ? [id === 'api' ? 38 : 21, id === 'api' ? 39 : 22, 128] : [12.2, 13, 96]} />
        <meshBasicMaterial color={s.color} transparent opacity={0.4} depthWrite={false} toneMapped={false} />
      </mesh>
      {place && <group position-y={1.2}>{id === 'spec' ? <Butte color={s.color} blocky={blocky} /> : id === 'meeting' ? <SailHall color={s.color} blocky={blocky} /> : <ArchBridge color={s.color} blocky={blocky} />}</group>}
      <group ref={spin} position-y={1.2} visible={!place}>
        {id === 'spec' && <>
          {/* a stack of pages */}
          {[0, 1, 2, 3, 4].map(i => (
            <mesh key={i} position-y={3 + i * 4.4} rotation-y={i * 0.12} castShadow><boxGeometry args={[11, 3.2, 8]} />{glass}</mesh>
          ))}
          {[0, 1, 2, 3, 4].map(i => (
            <mesh key={`l${i}`} position-y={4.75 + i * 4.4} rotation-y={i * 0.12}><boxGeometry args={[11.2, 0.25, 8.2]} />{i === 0 ? glow : <meshBasicMaterial color={s.color} toneMapped={false} />}</mesh>
          ))}
        </>}
        {id === 'meeting' && <>
          {/* a round table under a glowing dome */}
          <mesh position-y={3} castShadow><cylinderGeometry args={[9, 9, 5, 64]} />{glass}</mesh>
          <mesh position-y={5.6}><torusGeometry args={[9, 0.3, 12, 96]} />{glow}</mesh>
          <mesh position-y={5.5}><sphereGeometry args={[7, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={s.color} emissive={s.color} emissiveIntensity={0.6} transparent opacity={0.35} roughness={0.1} toneMapped={false} /></mesh>
        </>}
        {id === 'api' && <>
          {/* two braces facing each other */}
          {[-1, 1].map(side => (
            <group key={side} position-x={side * 5} scale-x={side}>
              <mesh position={[0, 11, 0]} castShadow><boxGeometry args={[1.6, 20, 2.4]} />{glass}</mesh>
              <mesh position={[1.6, 20.4, 0]}><boxGeometry args={[3.2, 1.4, 2.4]} />{glass}</mesh>
              <mesh position={[1.6, 1.6, 0]}><boxGeometry args={[3.2, 1.4, 2.4]} />{glass}</mesh>
              <mesh position={[-1.4, 11, 0]}><boxGeometry args={[2.4, 1.4, 2.4]} />{glass}</mesh>
              <mesh position={[0.85, 11, 0]}><boxGeometry args={[0.2, 20, 2.5]} /><meshBasicMaterial color={s.color} toneMapped={false} /></mesh>
            </group>
          ))}
          <mesh position-y={11}><boxGeometry args={[4, 0.6, 0.6]} />{glow}</mesh>
        </>}
      </group>
      <pointLight position={[0, 14, 10]} color={s.color} intensity={count ? 320 : 90} distance={80} decay={2} />
      {ready && <Html position={[0, id === 'spec' ? 30 : 26, 0]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
        <div className="src-tag" style={{ '--c': s.color }}><i>{s.glyph}</i><b>{s.label}</b>{count > 0 && <em>{count} {count === 1 ? 'gap' : 'gaps'}</em>}</div>
      </Html>}
    </group>
  );
}

// ---------- an arc of light from a source to the ticket ----------
const sourceTop = id => new THREE.Vector3(SOURCES[id].x, id === 'spec' ? 25 : 18, SOURCE_Z);
function Arc({ from: src, lot, color, lit, dim, fresh, start }) {
  const line = useRef();
  const { from, to, mid } = useMemo(() => {
    const a = sourceTop(src), b = new THREE.Vector3(lot.x, lot.h + 1.2, lot.z);
    const m = a.clone().lerp(b, 0.5); m.y = Math.max(a.y, b.y) + 14 + a.distanceTo(b) * 0.12;
    return { from: a, to: b, mid: m };
  }, [src, lot]);
  useFrame((st, dt) => {
    const m = line.current?.material;
    if (!m) return;
    m.dashOffset -= dt * (fresh ? 7 : lit ? 4 : 1.4);
    const shown = st.clock.elapsedTime > start ? Math.min(1, (st.clock.elapsedTime - start) / 1.2) : 0;
    m.opacity = shown * (dim ? 0.04 : lit || fresh ? 1 : 0.16);
    m.linewidth = lit || fresh ? 3 : 1.2;
  });
  return <QuadraticBezierLine ref={line} start={from} end={to} mid={mid} color={color} lineWidth={1.2} dashed dashSize={5} gapSize={2.5} transparent opacity={0} toneMapped={false} />;
}

// ---------- a ticket ----------
// Every window belongs to a gap: the facade is split into one band of floors per gap, from the ground up. Pointing at a
// band lights it and names that gap; clicking it opens the quote behind it. A ticket with no gaps opens its card.
function Building({ lot, selected, hovered, hoverBand, dimmed, fresh, rise, onClick, onHover, tags, blocky, theme, real, tallest }) {
  const { e, x, z, h } = lot;
  const [col, label] = STATE[e.state];
  const hoverGap = hovered ? e.gaps[hoverBand] : null;
  // realistic offices for real places; the tinted glass boxes for Night and Blocks
  const look = useMemo(() => (real ? realLook(lot, col, theme, tallest) : null), [real, lot, col, theme, tallest]);
  const glass = useMemo(() => (look ? look.mats.at(-1) : glassMaterial(col, blocky)), [look, col, blocky]);
  const tiers = useMemo(() => (look ? look.tiers : tiersFor(lot, blocky)), [look, lot, blocky]);
  const band = useRef(-1);
  const bandAt = ev => (e.gaps.length ? THREE.MathUtils.clamp(Math.floor(((ev.point.y - 0.3) / h) * e.gaps.length), 0, e.gaps.length - 1) : -1);
  const top = tiers.at(-1);
  const g = useRef(), beam = useRef(), core = useRef(), ring = useRef(), crown = useRef(), born = useRef(null), tag = useRef();
  const beamH = e.state === 'contradicts' ? 14 + Math.min(34, e.hours * 1.1) : e.state === 'question' ? 8 + Math.min(12, e.hours) : 0;
  let yAcc = 0;
  const tierY = tiers.map(([, th]) => { const y = yAcc; yAcc += th; return y; });
  // the scene places every label each frame so none overlap
  useLayoutEffect(() => {
    const entry = { el: tag, x, z, y: h + 2.8, rank: e.gaps.length * 10 + (e.state === 'contradicts' ? 5 : e.state === 'question' ? 3 : 0) };
    tags.current.set(e.key, entry);
    return () => tags.current.delete(e.key);
  }, [tags, e, x, z, h]);
  useFrame((st, dt) => {
    const t = st.clock.elapsedTime;
    const k = 1 - Math.exp(-dt * 6);
    const grown = ease(THREE.MathUtils.clamp((t - rise) / 1.4, 0, 1));
    g.current.scale.y = Math.max(0.0001, grown);
    g.current.position.y = THREE.MathUtils.lerp(g.current.position.y, hovered && !selected ? 0.8 : 0, k);
    const u = glass.userData.u;
    u.uTop.value = h * grown;
    u.uSel.value += ((selected ? 1 : hovered ? 0.6 : 0) - u.uSel.value) * k;
    u.uN.value = e.gaps.length;
    u.uHB.value = hovered ? band.current : -1;
    u.uDim.value += ((dimmed && !selected ? 1 : 0) - u.uDim.value) * k;
    crown.current.opacity = dimmed && !selected ? 0.2 : 1;
    if (beam.current) {
      const up = ease(THREE.MathUtils.clamp((t - rise - 1.2) / 1.2, 0, 1));
      beam.current.scale.y = core.current.scale.y = Math.max(0.001, up);
      const flicker = e.state === 'contradicts' ? Math.sin(t * 2.4 + x) * 0.12 : 0;
      beam.current.material.opacity = (dimmed ? 0.04 : real ? 0.2 : 0.32) + flicker;
      core.current.material.opacity = dimmed ? 0.06 : 0.95;
    }
    if (!fresh) born.current = null; else if (born.current === null) born.current = t;
    const age = born.current === null ? 99 : t - born.current;
    ring.current.visible = age < 2.6;
    if (age < 2.6) { const s = 1 + age * 10; ring.current.scale.set(s, s, s); ring.current.material.opacity = 0.9 * (1 - age / 2.6); }
  });
  return (
    <group position={[x, 0.3, z]}>
      <group ref={g} scale-y={0.0001}
        onClick={ev => { ev.stopPropagation(); onClick(bandAt(ev)); }}
        onPointerMove={ev => { ev.stopPropagation(); const b = bandAt(ev); if (b !== band.current) { band.current = b; onHover(true, b); } }}
        onPointerOver={ev => { ev.stopPropagation(); band.current = bandAt(ev); onHover(true, band.current); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { band.current = -1; onHover(false); document.body.style.cursor = ''; }}>
        {tiers.map(([tw, th, td], i) => (
          <mesh key={i} material={look ? look.mats[i] : glass} castShadow receiveShadow position-y={tierY[i] + th / 2} scale={[tw, th, td]}><boxGeometry args={[1, 1, 1]} /></mesh>
        ))}
        {look ? <group position-y={h}><Roof look={look} top={top} col={col} crownRef={crown} /></group> : <group position-y={h}>
          <mesh position-y={0.12} castShadow><boxGeometry args={[top[0] - 0.4, 0.24, top[2] - 0.4]} /><meshStandardMaterial color={selected ? '#4c9bff' : '#0e151e'} roughness={0.4} metalness={0.6} /></mesh>
          <mesh position-y={0.04}><boxGeometry args={[top[0] + 0.2, 0.1, top[2] + 0.2]} /><meshBasicMaterial ref={crown} color={col} transparent toneMapped={false} /></mesh>
        </group>}
      </group>
      {beamH > 0 && (
        <group position-y={h + 0.2}>
          {/* a soft column of light with a bright core, fading as it rises */}
          <mesh ref={beam} position-y={beamH / 2} raycast={() => null}>
            <cylinderGeometry args={real ? [0.7, 1.1, beamH, 24, 1, true] : [1.2, 1.9, beamH, 32, 1, true]} />
            <meshBasicMaterial color={col} alphaMap={fadeTex} transparent opacity={0.32} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} toneMapped={false} />
          </mesh>
          <mesh ref={core} position-y={beamH / 2} raycast={() => null}>
            <cylinderGeometry args={[0.22, 0.38, beamH, 12, 1, true]} />
            <meshBasicMaterial color={new THREE.Color(col).multiplyScalar(2.4)} alphaMap={fadeTex} transparent opacity={0.95} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
          </mesh>
        </group>
      )}
      {e.state === 'contradicts' && !dimmed && !real && <Sparkles count={16} scale={[2.6, beamH, 2.6]} position-y={h + beamH / 2} size={2.6} speed={0.5} color={col} opacity={0.9} />}
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.3} visible={false} raycast={() => null}>
        <ringGeometry args={[0.9, 1, 48]} />
        <meshBasicMaterial color={col} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      <Html position={[0, h + 2.8, 0]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={tag} className={`tag ${e.state}`}><b>{e.key}</b>{e.gaps.length > 0 && e.hours !== null && <i>{e.gaps.length}</i>}</div>
      </Html>
      <Html position={[0, h + (beamH || 4) + 4, 0]} center style={{ pointerEvents: 'none', display: hovered ? 'block' : 'none' }} zIndexRange={[5, 0]}>
        <div className="tip spec-tip">
          <b>{e.key} · {e.summary}</b>
          <span style={{ color: col }}>{label}{e.gaps.length && e.hours !== null ? ` · ${e.hours} h of rework at stake` : ''}</span>
          {hoverGap && <><span className="tip-gap">{e.hours === null ? 'Found so far' : `Gap ${e.gaps.indexOf(hoverGap) + 1} of ${e.gaps.length}`}: {hoverGap.summary}</span><em>Click these windows to read the source</em></>}
        </div>
      </Html>
    </group>
  );
}

// ---------- labels: placed every frame, most urgent first, never on top of each other or the panels ----------
function LabelLayout({ tags, sel, hover, only, lots }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(st => {
    const W = st.size.width, H = st.size.height, placed = [];
    const list = [...tags.current.entries()].map(([key, t]) => {
      v.set(t.x, t.y, t.z).project(st.camera);
      return { key, t, px: (v.x + 1) / 2 * W, py: (1 - v.y) / 2 * H, behind: v.z > 1, boost: key === hover ? 1000 : 0 };
    }).sort((a, b) => b.t.rank + b.boost - (a.t.rank + a.boost));
    for (const l of list) {
      const el = l.t.el.current;
      if (!el) continue;
      const lot = lots.get(l.key);
      const wTag = 26 + l.key.length * 8 + (lot?.e.gaps.length ? 22 : 0), hTag = 26;
      const box = [l.px - wTag / 2, l.py - hTag / 2, l.px + wTag / 2, l.py + hTag / 2];
      const offscreen = l.behind || l.py < 76 || l.py > H - 70 || (l.px < 390 && l.py < H - 110) || l.px > W - 10;
      const filtered = (only && lot?.e.state !== only) || l.key === sel;
      const clash = placed.some(p => box[0] < p[2] + 4 && box[2] > p[0] - 4 && box[1] < p[3] + 3 && box[3] > p[1] - 3);
      const show = !offscreen && !filtered && !clash;
      if (show) placed.push(box);
      el.style.opacity = show ? '1' : '0';
    }
  });
  return null;
}

// ---------- camera: a sweep in on load, then a smooth fly-to whatever is picked ----------
const HOME = [104, 118, 186, -14, 0, -16];
function SpecRig({ lots, sel }) {
  const ref = useRef();
  const intro = useRef(true);
  const tickets = [...lots.keys()].join(); // fresh findings on the same tickets leave the camera where it is
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    const l = sel && lots.get(sel);
    const to = l ? [l.x + 36, l.h + 32, l.z + 50, l.x, l.h * 0.5, l.z] : HOME;
    if (intro.current) {
      intro.current = false;
      c.setLookAt(-40, 280, 400, 0, 0, -20, false);
      c.smoothTime = 1.6;
      requestAnimationFrame(() => c.setLookAt(...to, true).then(() => { c.smoothTime = 0.7; }));
      return;
    }
    c.setLookAt(...to, true);
  }, [sel, tickets]);
  useFrame((_, dt) => { if (!sel && ref.current && !ref.current.active) ref.current.azimuthAngle += dt * 0.008; });
  return <CameraControls ref={ref} makeDefault minDistance={36} maxDistance={520} maxPolarAngle={Math.PI * 0.46} dollyToCursor />;
}

export default function SpecScene({ lots, districts, sel, hover, hoverBand, only, fresh, onSelect, onHover, onSource, theme, blocky }) {
  const pulse = useRef({});
  const startAt = useRef(null);
  const clock = useRef(0);
  const tags = useRef(new Map());
  useFrame(st => { clock.current = st.clock.elapsedTime; if (startAt.current === null) startAt.current = st.clock.elapsedTime + 0.6; });
  // a meeting edit makes its source flash as the new arcs leave it
  useMemo(() => { if (fresh.size) pulse.current = { ...pulse.current, meeting: clock.current }; }, [fresh]);
  const list = [...lots.values()];
  const t0 = startAt.current ?? 0.6;
  const picked = sel && lots.get(sel);
  // one arc per ticket and source, not one per gap, so the sky stays readable
  const arcs = useMemo(() => list.flatMap(l => {
    const by = new Map();
    for (const g of l.e.gaps) { const s = sourceOf(g.type); if (!by.has(s)) by.set(s, g); }
    return [...by].map(([s, g]) => ({ key: `${l.e.key}:${s}`, src: s, lot: l, color: g.type === 'unknown' ? STATE.question[0] : SOURCES[s].color }));
  }), [lots]);
  const real = !blocky && theme.landmarks === 'place';
  const tallest = useMemo(() => list.reduce((m, l) => (l.h > (m?.h ?? 0) ? l : m), null)?.e.key, [lots]);
  // hours are null until the project has been checked in full: nothing is added up before then
  const perSource = list.some(l => l.e.hours === null) ? {} : Object.fromEntries(Object.keys(SOURCES).map(id => [id, list.reduce((n, l) => n + l.e.gaps.filter(g => sourceOf(g.type) === id).length, 0)]));
  return (
    <>
      {theme.landmarks === 'abstract' ? <Sky /> : <SpecSky theme={theme} />}
      <fog attach="fog" args={theme.fog} />
      <hemisphereLight args={theme.hemi} />
      <directionalLight position={theme.sun.map(v => v * 220).map((v, i) => (i === 1 ? Math.max(70, v) : v))} intensity={theme.key[1]} color={theme.key[0]} castShadow shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-170} shadow-camera-right={170} shadow-camera-top={170} shadow-camera-bottom={-170} shadow-camera-far={700} shadow-bias={-0.0004} shadow-normalBias={0.04} />
      <directionalLight position={[100, 60, 120]} intensity={theme.fill[1]} color={theme.fill[0]} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={1.2} color={theme.sunColor} position={theme.sun.map(v => v * 100)} scale={[200, 30, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.7} color={theme.sky[0]} position={[0, 90, 0]} rotation-x={Math.PI / 2} scale={[220, 220, 1]} />
        <Lightformer form="rect" intensity={0.5} color={theme.sky[1]} position={[90, 15, 90]} rotation-y={-Math.PI / 4} scale={[160, 20, 1]} />
      </Environment>
      {/* the ground: wet and reflective at dusk and night, dry sand by day; a faint survey grid on top */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow raycast={() => null}>
        <planeGeometry args={[1200, 1200]} />
        {theme.ground.mirror
          ? <MeshReflectorMaterial key={theme.ground.color} blur={[300, 90]} resolution={1024} mixBlur={1} mixStrength={18} roughness={0.8} depthScale={1} minDepthThreshold={0.4} maxDepthThreshold={1.4} color={theme.ground.color} metalness={0.6} mirror={theme.ground.mirror} />
          : <meshStandardMaterial color={theme.ground.color} roughness={1} />}
      </mesh>
      {real && <Streetscape districts={districts} theme={theme} />}
      {!real && <Grid position-y={0.05} infiniteGrid cellSize={blocky ? 2 : 4} cellThickness={0.5} cellColor={theme.grid[0]} sectionSize={blocky ? 12 : 24} sectionThickness={1} sectionColor={theme.grid[1]} fadeDistance={360} fadeStrength={1.6} followCamera={false} raycast={() => null} />}
      <Scenery theme={theme} blocky={blocky} />
      {Object.keys(SOURCES).map(id => <Source key={id} id={id} count={perSource[id] ?? 0} pulse={pulse} onOpen={onSource} place={theme.landmarks === 'place'} blocky={blocky} />)}
      {districts.map(d => <District key={d.name} d={d} real={real} />)}
      {list.map(l => (
        <Building key={l.e.key} lot={l} theme={theme} real={real} tallest={tallest === l.e.key} rise={t0 + l.order * 0.09} selected={sel === l.e.key} hovered={hover === l.e.key} hoverBand={hover === l.e.key ? hoverBand : -1} blocky={blocky} fresh={fresh.has(l.e.key)}
          dimmed={only ? l.e.state !== only : false} tags={tags}
          onClick={b => onSelect(l.e.key, b)} onHover={(h, b) => onHover(h ? l.e.key : null, b)} />
      ))}
      {arcs.map((a, i) => (
        <Arc key={a.key} from={a.src} lot={a.lot} color={a.color} start={t0 + 2.4 + i * 0.05}
          lit={picked ? sel === a.lot.e.key : hover === a.lot.e.key}
          dim={Boolean((picked && sel !== a.lot.e.key) || (only && a.lot.e.state !== only))}
          fresh={fresh.has(a.lot.e.key) && a.src === 'meeting'} />
      ))}
      <LabelLayout tags={tags} sel={sel} hover={hover} only={only} lots={lots} />
      <ContactShadows position-y={0.32} scale={340} far={40} blur={2.4} opacity={0.45} resolution={1024} frames={1} />
      <SpecRig lots={lots} sel={sel} />
      <EffectComposer multisampling={4} enableNormalPass={false}>
        <N8AO halfRes aoRadius={5} distanceFalloff={1} intensity={2.4} color="#000000" />
        <Bloom intensity={1.1} luminanceThreshold={theme.bloom} luminanceSmoothing={0.25} mipmapBlur radius={0.75} />
        <Vignette offset={0.25} darkness={0.8} />
      </EffectComposer>
    </>
  );
}
