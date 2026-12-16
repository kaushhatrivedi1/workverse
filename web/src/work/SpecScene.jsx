// The Spec City scene: each district is a spec section, each building a Jira ticket. A building that agrees with its
// spec, meeting notes and API file has a green crown; one with an open question glows amber; one that contradicts
// them glows red and sends up a beam, taller for more rework at stake. Reuses the History City's facade, sky and camera.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { ContactShadows, Environment, Html, Lightformer } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, N8AO } from '@react-three/postprocessing';
import * as THREE from 'three';
import { Rig, Sky, facadeMaterial } from './CityScene.jsx';

export const STATE = {
  aligned: ['#4be3ac', 'Matches its spec'],
  question: ['#ffb547', 'Open question'],
  contradicts: ['#ff5b4a', 'Contradicts spec, notes or API'],
};

const PITCH = 11, GAP = 9, COLS = 4;
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

// ---------- layout: districts on a grid of blocks, buildings in a row inside each ----------
export function specLayout(city) {
  const lots = new Map(), districts = [];
  const widths = city.sections.map(s => Math.max(2, s.tickets.length) * PITCH);
  const colW = Math.max(...widths, 2 * PITCH) + GAP;
  const rows = Math.ceil(city.sections.length / COLS);
  const rowD = PITCH + GAP + 6;
  city.sections.forEach((s, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const cols = Math.min(COLS, city.sections.length - row * COLS);
    const cx = (col - (cols - 1) / 2) * colW, cz = (row - (rows - 1) / 2) * rowD;
    const w = Math.max(2, s.tickets.length) * PITCH;
    districts.push({ name: s.name, x: cx, z: cz, w, d: PITCH, state: worst(s.tickets) });
    s.tickets.forEach((t, k) => {
      const x = cx - w / 2 + PITCH / 2 + k * PITCH + (s.tickets.length === 1 ? PITCH / 2 : 0);
      const bw = 5.6 + hash(t.key) * 2, bd = 5.4 + hash(t.key + "d") * 1.8;
      const h = 7 + t.size * 2.1;
      lots.set(t.key, { e: t, x, z: cz, w: bw, d: bd, h, kind: Math.floor(hash(t.key + 'k') * 3) });
    });
  });
  return { lots, districts, span: [COLS * colW, rows * rowD] };
}
const worst = tickets => (tickets.some(t => t.state === 'contradicts') ? 'contradicts' : tickets.some(t => t.state === 'question') ? 'question' : 'aligned');

function tiersFor({ w, d, h, kind }) {
  if (kind === 0) { const ph = Math.min(3, h * 0.2); return [[w + 1, ph, d + 1], [w * 0.74, h - ph, d * 0.74]]; }
  if (kind === 1) return [[w, h * 0.6, d], [w * 0.78, h * 0.4, d * 0.78]];
  return [[w, h, d]];
}

// ---------- the ground: a dark lot with one lit pad per district and its name painted beside it ----------
function District({ d }) {
  const tex = useMemo(() => {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
    const g = cv.getContext('2d');
    g.font = '600 64px Manrope Variable, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#cfd8e3'; g.globalAlpha = 0.8; g.letterSpacing = '12px';
    g.fillText(d.name.toUpperCase(), 512, 66);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  }, [d.name]);
  const [col] = STATE[d.state];
  return (
    <group position={[d.x, 0, d.z]}>
      <mesh position-y={0.1} receiveShadow raycast={() => null}><boxGeometry args={[d.w + 3, 0.2, d.d + 3]} /><meshStandardMaterial color="#202833" roughness={0.9} /></mesh>
      <mesh position={[0, 0.22, d.d / 2 + 1.4]} raycast={() => null}><boxGeometry args={[d.w + 3, 0.04, 0.25]} /><meshStandardMaterial color={col} emissive={col} emissiveIntensity={1.4} toneMapped={false} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.24, d.d / 2 + 4.2]} raycast={() => null}>
        <planeGeometry args={[Math.min(30, d.w + 6), 3.75]} />
        <meshBasicMaterial map={tex} transparent toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

// ---------- a ticket ----------
function Building({ lot, selected, hovered, dimmed, fresh, onClick, onHover }) {
  const { e, x, z, h } = lot;
  const [col, label] = STATE[e.state];
  const facade = useMemo(() => facadeMaterial(col), [col]);
  const tiers = useMemo(() => tiersFor(lot), [lot]);
  const top = tiers.at(-1);
  const g = useRef(), beam = useRef(), ring = useRef(), born = useRef(null);
  const beamH = e.state === 'contradicts' ? 10 + Math.min(28, e.hours * 0.8) : e.state === 'question' ? 6 + Math.min(10, e.hours) : 0;
  let yAcc = 0;
  const tierY = tiers.map(([, th]) => { const y = yAcc; yAcc += th; return y; });
  useFrame((st, dt) => {
    const k = 1 - Math.exp(-dt * 4);
    g.current.scale.y += (1 - g.current.scale.y) * k;
    const u = facade.userData.u;
    u.uTop.value = h * g.current.scale.y;
    u.uLit.value = e.done ? 0.95 : 0.4;
    u.uSel.value += ((selected ? 1 : hovered ? 0.6 : 0) - u.uSel.value) * k;
    u.uDim.value += ((dimmed && !selected ? 1 : 0) - u.uDim.value) * k;
    const t = st.clock.elapsedTime;
    if (beam.current) beam.current.material.opacity = (dimmed ? 0.04 : 0.16) + Math.sin(t * 2.2 + x) * 0.05;
    // a gap that just appeared: a ring of light rolls out from the building
    if (ring.current) {
      if (!fresh) born.current = null;
      else if (born.current === null) born.current = t;
      const age = born.current === null ? 99 : t - born.current;
      ring.current.visible = age < 2.4;
      if (age < 2.4) { const s = 1 + age * 9; ring.current.scale.set(s, s, s); ring.current.material.opacity = 0.9 * (1 - age / 2.4); }
    }
  });
  return (
    <group position={[x, 0.2, z]}>
      <group ref={g} scale-y={0.0001}
        onClick={ev => { ev.stopPropagation(); onClick(); }}
        onPointerOver={ev => { ev.stopPropagation(); onHover(true); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { onHover(false); document.body.style.cursor = ''; }}>
        {tiers.map(([tw, th, td], i) => (
          <mesh key={i} material={facade} castShadow receiveShadow position-y={tierY[i] + th / 2} scale={[tw, th, td]}><boxGeometry args={[1, 1, 1]} /></mesh>
        ))}
        <group position-y={h}>
          <mesh position-y={0.14} castShadow><boxGeometry args={[top[0] + 0.2, 0.2, top[2] + 0.2]} /><meshStandardMaterial color={selected ? '#4c9bff' : '#2a3139'} roughness={0.7} /></mesh>
          <mesh position-y={0.09}><boxGeometry args={[top[0] + 0.34, 0.12, top[2] + 0.34]} /><meshStandardMaterial color={col} emissive={col} emissiveIntensity={2.4} toneMapped={false} /></mesh>
        </group>
      </group>
      {beamH > 0 && (
        <mesh ref={beam} position-y={h + beamH / 2} raycast={() => null}>
          <cylinderGeometry args={[0.9, 1.6, beamH, 24, 1, true]} />
          <meshBasicMaterial color={col} transparent opacity={0.16} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      )}
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.3} visible={false} raycast={() => null}>
        <ringGeometry args={[0.9, 1, 48]} />
        <meshBasicMaterial color={col} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      {e.gaps.length > 0 && !dimmed && (
        <Html position={[0, h + 2.4, 0]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`gap-chip ${e.state}`}>{e.gaps.length}</div>
        </Html>
      )}
      {hovered && !selected && (
        <Html position={[0, h + 6, 0]} center style={{ pointerEvents: 'none' }} zIndexRange={[4, 0]}>
          <div className="tip"><b>{e.key} {e.summary}</b><span>{label}{e.gaps.length ? ` · ${e.gaps.length} open · ${e.hours} h at stake` : ''}</span></div>
        </Html>
      )}
    </group>
  );
}

export default function SpecScene({ lots, districts, sel, hover, only, fresh, onSelect, onHover }) {
  return (
    <>
      <Sky />
      <fog attach="fog" args={['#0d1420', 200, 560]} />
      <hemisphereLight args={['#b9cde6', '#151b22', 0.42]} />
      <directionalLight position={[-110, 95, 70]} intensity={1.6} color="#ffcf9e" castShadow shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-120} shadow-camera-right={120} shadow-camera-top={120} shadow-camera-bottom={-120} shadow-bias={-0.0004} shadow-normalBias={0.04} />
      <directionalLight position={[90, 60, -80]} intensity={0.35} color="#7fa7ff" />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={1.4} color="#ffb98a" position={[-80, 12, 60]} rotation-y={Math.PI / 3} scale={[160, 18, 1]} />
        <Lightformer form="rect" intensity={0.7} color="#8fb8ff" position={[0, 80, -80]} scale={[200, 60, 1]} />
      </Environment>
      <mesh rotation-x={-Math.PI / 2} receiveShadow raycast={() => null}><planeGeometry args={[900, 900]} /><meshStandardMaterial color="#141a22" roughness={1} /></mesh>
      {districts.map(d => <District key={d.name} d={d} />)}
      {[...lots.values()].map(l => (
        <Building key={l.e.key} lot={l} selected={sel === l.e.key} hovered={hover === l.e.key} fresh={fresh.has(l.e.key)}
          dimmed={only ? l.e.state !== only : false}
          onClick={() => onSelect(l.e.key)} onHover={h => onHover(h ? l.e.key : null)} />
      ))}
      <ContactShadows position-y={0.25} scale={300} far={40} blur={2.2} opacity={0.45} resolution={1024} frames={1} />
      <Rig lots={lots} sel={sel} />
      <EffectComposer multisampling={4} enableNormalPass={false}>
        <N8AO halfRes aoRadius={4} distanceFalloff={1} intensity={2} color="#000000" />
        <Bloom intensity={0.6} luminanceThreshold={0.85} luminanceSmoothing={0.15} mipmapBlur />
        <Vignette offset={0.3} darkness={0.7} />
      </EffectComposer>
    </>
  );
}
