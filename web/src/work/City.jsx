// The City: a year of feature history as a model town. Each district is a team, each building a feature
// (epic): footprint from its stories, height from its effort, lit windows for closed tickets, roof colour
// for how it went, a crane while it is still being built, roads for dependencies. The slider replays it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { CameraControls, ContactShadows, Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { Shell, Avatar } from './Shell.jsx';
import { useCompany } from './store.js';

const OUTCOME = { 'on-time': ['#4be3ac', 'Shipped on time'], late: ['#ffb547', 'Shipped late'], abandoned: ['#ff5b4a', 'Abandoned'], 'in-progress': ['#8fd3ff', 'In progress'] };
const day = 864e5;
const fmt = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export default function CityPage({ focusId }) {
  return <Shell active="city" wide><CityView focusId={focusId} /></Shell>;
}

function layout(c) {
  const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const out = new Map(), districts = [];
  c.teams.forEach((t, ti) => {
    const [sx, sz] = spots[ti % 4];
    const cx = sx * 34, cz = sz * 34;
    districts.push({ team: t, x: cx, z: cz });
    const list = c.epics.filter(e => e.team === t.id).sort((a, b) => a.start.localeCompare(b.start));
    list.forEach((e, i) => {
      const col = i % 4, row = Math.floor(i / 4);
      const w = Math.min(8.5, 4 + e.stories * 0.2), d = w * 0.82;
      out.set(e.id, { e, x: cx + (col - 1.5) * 12.5, z: cz + (row - 1.5) * 12.5, w, d, h: 3 + e.points * 0.2 });
    });
  });
  return { lots: out, districts };
}

function CityView({ focusId }) {
  const c = useCompany();
  const { lots, districts } = useMemo(() => layout(c), [c]);
  const t0 = useMemo(() => Math.min(...c.epics.map(e => Date.parse(e.start))), [c]);
  const t1 = Date.parse(c.now) + 14 * day;
  const [t, setT] = useState(t1);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState(focusId ?? null);
  const [hover, setHover] = useState(null);
  useEffect(() => { if (focusId) setSel(focusId); }, [focusId]);
  useEffect(() => {
    if (!playing) return;
    let raf, last = performance.now();
    const step = now => {
      const dt = now - last; last = now;
      setT(x => { const n = x + dt * ((t1 - t0) / 14000); if (n >= t1) { setPlaying(false); return t1; } return n; });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const e = sel && c.epics.find(x => x.id === sel);
  const visible = c.epics.filter(x => Date.parse(x.start) <= t).length;

  return (
    <div className="city">
      <Canvas shadows dpr={[1, 2]} camera={{ fov: 30, position: [120, 110, 140], near: 1, far: 1200 }} onPointerMissed={() => setSel(null)}>
        <color attach="background" args={['#0a1018']} />
        <fog attach="fog" args={['#0a1018', 200, 520]} />
        <hemisphereLight args={['#c8d6e8', '#141c26', 0.5]} />
        <directionalLight position={[-90, 120, 60]} intensity={1.5} color="#ffd9b0" castShadow shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-110} shadow-camera-right={110} shadow-camera-top={110} shadow-camera-bottom={-110} shadow-bias={-0.0005} />
        <Ground districts={districts} />
        {[...lots.values()].map(l => (
          <Building key={l.e.id} lot={l} t={t} selected={sel === l.e.id} hovered={hover === l.e.id}
            onClick={() => setSel(l.e.id)} onHover={h => setHover(h ? l.e.id : null)} />
        ))}
        <Roads c={c} lots={lots} t={t} sel={sel} />
        <ContactShadows position-y={0.02} scale={240} far={30} blur={2} opacity={0.5} resolution={1024} frames={1} />
        <Rig lots={lots} sel={sel} />
      </Canvas>

      <div className="city-legend">
        {Object.entries(OUTCOME).map(([k, [col, label]]) => <span key={k}><i style={{ background: col }} />{label}</span>)}
        <span className="lit"><i />Lit window = closed ticket</span>
      </div>

      {e ? <FeatureCard c={c} e={e} onClose={() => setSel(null)} /> : (
        <aside className="rail left city-intro">
          <p className="eyebrow">Feature history</p>
          <h2 className="serif">{c.epics.length} features, {c.teams.length} teams, one year</h2>
          <p className="dim">Each district is a team. Each building is a feature: wider for more stories, taller for more effort. Click one to see who led it, its GitHub release branch and its Confluence spec.</p>
          <div className="team-keys">{districts.map(d => <span key={d.team.id}><i style={{ background: d.team.color }} />{d.team.name}<em>{c.epics.filter(x => x.team === d.team.id).length}</em></span>)}</div>
          <p className="muted small">When the planner finds a precedent, its building lights up here.</p>
        </aside>
      )}

      <div className="city-time">
        <button className="play" onClick={() => { if (t >= t1) setT(t0); setPlaying(p => !p); }} aria-label={playing ? 'Pause' : 'Replay the year'}>{playing ? '❚❚' : '▶'}</button>
        <div className="t-text"><b>{fmt(Math.min(t, Date.parse(c.now)))}</b><span>{visible} of {c.epics.length} features started</span></div>
        <input type="range" min={t0} max={t1} step={day} value={t} onChange={ev => { setPlaying(false); setT(+ev.target.value); }} />
      </div>
    </div>
  );
}

function Ground({ districts }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow position-y={-0.05}>
        <planeGeometry args={[600, 600]} />
        <meshStandardMaterial color="#121b26" roughness={1} />
      </mesh>
      {/* the plaza where new people arrive */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.01} receiveShadow><circleGeometry args={[9, 48]} /><meshStandardMaterial color="#26313d" roughness={0.9} /></mesh>
      {districts.map(d => (
        <group key={d.team.id} position={[d.x, 0, d.z]}>
          <mesh rotation-x={-Math.PI / 2} position-y={0.02} receiveShadow>
            <planeGeometry args={[54, 54]} />
            <meshStandardMaterial color="#1c2733" roughness={0.95} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.03}>
            <ringGeometry args={[37.2, 38, 4, 1, Math.PI / 4]} />
            <meshBasicMaterial color={d.team.color} transparent opacity={0.55} />
          </mesh>
          <Html position={[-20, 0.2, 29.5]} center zIndexRange={[2, 0]} style={{ pointerEvents: 'none' }}>
            <div className="district-label" style={{ '--t': d.team.color }}>{d.team.name}</div>
          </Html>
        </group>
      ))}
    </group>
  );
}

// clay walls with a window grid; windows light from the bottom up as tickets close
function buildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#bdb5a8', roughness: 0.85 });
  m.userData.u = { uLit: { value: 0 }, uH: { value: 10 }, uSel: { value: 0 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vNn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vNn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vL; varying vec3 vNn; uniform float uLit; uniform float uH; uniform float uSel;
      float hh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (abs(vNn.y) < 0.5) {
        float y = (vL.y + 0.5) * uH;          // metres up the wall
        float u = (abs(vNn.x) > 0.5 ? vL.z : vL.x);
        float fl = floor(y / 1.1), fy = fract(y / 1.1);
        float cu = fract(u * 6.0);
        float win = step(0.18, cu) * step(cu, 0.82) * step(0.3, fy) * step(fy, 0.82) * step(0.6, y) ;
        float floorsLit = uLit * uH / 1.1;
        float lit = step(fl + hh(vec2(floor(u * 6.0), fl)) * 0.9, floorsLit);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.07, 0.1), win);
        totalEmissiveRadiance += win * lit * vec3(1.0, 0.72, 0.4) * 1.7;
      }
      totalEmissiveRadiance += vec3(0.12, 0.3, 0.55) * uSel * 0.35;`);
  };
  return m;
}

function Building({ lot, t, selected, hovered, onClick, onHover }) {
  const { e, x, z, w, d, h } = lot;
  const mat = useMemo(buildingMaterial, []);
  if (import.meta.env.DEV) (window.__cityMats ??= {})[e.id] = mat;
  const body = useRef(), roof = useRef(), crane = useRef(), beam = useRef();
  const s = Date.parse(e.start), end = e.end ? Date.parse(e.end) : Date.parse(e.due);
  const [roofCol] = OUTCOME[e.outcome];
  useFrame((st, dt) => {
    // how far along the feature is at time t
    const span = Math.max(day, end - s);
    let g = THREE.MathUtils.clamp((t - s) / span, 0, 1);
    if (e.outcome === 'in-progress') g = Math.min(g, Math.max(0.15, e.done / e.stories));
    if (e.outcome === 'abandoned') g = Math.min(g, 0.45);
    const target = t < s ? 0 : Math.max(0.06, g) * h;
    const cur = body.current.scale.y;
    const k = 1 - Math.exp(-dt * 6);
    const ny = cur + (target - cur) * k;
    body.current.scale.y = Math.max(0.001, ny);
    body.current.position.y = ny / 2;
    body.current.visible = roof.current.visible = ny > 0.02;
    roof.current.position.y = ny + 0.15;
    mat.userData.u.uH.value = Math.max(0.01, ny);
    const done = t >= end && e.outcome !== 'in-progress' ? e.done / e.stories : (e.done / e.stories) * Math.min(1, g);
    mat.userData.u.uLit.value = done;
    mat.userData.u.uSel.value += ((selected ? 1 : hovered ? 0.5 : 0) - mat.userData.u.uSel.value) * k;
    const building = t >= s && (e.outcome === 'in-progress' ? true : t < end);
    if (crane.current) { crane.current.visible = building && ny > 0.5; crane.current.position.y = ny; crane.current.rotation.y = st.clock.elapsedTime * 0.25 + x; }
    if (beam.current) { beam.current.visible = selected; beam.current.material.opacity = 0.18 + Math.sin(st.clock.elapsedTime * 3) * 0.06; }
  });
  return (
    <group position={[x, 0, z]}>
      <mesh ref={body} material={mat} castShadow receiveShadow scale={[w, 0.001, d]}
        onClick={ev => { ev.stopPropagation(); onClick(); }}
        onPointerOver={ev => { ev.stopPropagation(); onHover(true); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { onHover(false); document.body.style.cursor = ''; }}>
        <boxGeometry args={[1, 1, 1]} />
      </mesh>
      <mesh ref={roof} castShadow raycast={() => null}>
        <boxGeometry args={[w + 0.3, 0.3, d + 0.3]} />
        <meshStandardMaterial color={selected ? '#4c9bff' : roofCol} emissive={selected ? '#4c9bff' : roofCol} emissiveIntensity={0.35} roughness={0.6} />
      </mesh>
      <group ref={crane} visible={false}>
        <mesh position={[w / 2 - 0.6, 5, d / 2 - 0.6]} castShadow><boxGeometry args={[0.35, 10, 0.35]} /><meshStandardMaterial color="#ffb547" /></mesh>
        <mesh position={[w / 2 - 0.6 - 3, 10, d / 2 - 0.6]} castShadow><boxGeometry args={[9, 0.3, 0.3]} /><meshStandardMaterial color="#ffb547" /></mesh>
      </group>
      <mesh ref={beam} position-y={60} visible={false} raycast={() => null}>
        <cylinderGeometry args={[Math.max(w, d) * 0.55, Math.max(w, d) * 0.7, 120, 32, 1, true]} />
        <meshBasicMaterial color="#8fd3ff" transparent opacity={0.2} depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
      </mesh>
      {hovered && !selected && (
        <Html position={[0, h + 2, 0]} center style={{ pointerEvents: 'none' }}>
          <div className="tip"><b>{e.title}</b><span>{e.key} · {OUTCOME[e.outcome][1]}</span></div>
        </Html>
      )}
    </group>
  );
}

function Roads({ c, lots, t, sel }) {
  const links = useMemo(() => c.epics.flatMap(e => (e.dependsOn ?? []).map(d => [e, d])).filter(([e, d]) => lots.has(d)), [c, lots]);
  return links.filter(([e]) => Date.parse(e.start) <= t).map(([e, d]) => {
    const a = lots.get(e.id), b = lots.get(d);
    const on = sel === e.id || sel === d;
    const mid = [(a.x + b.x) / 2, 0.3, (a.z + b.z) / 2];
    return <Line key={`${e.id}-${d}`} points={[[a.x, 0.3, a.z], mid, [b.x, 0.3, b.z]]} color={on ? '#8fd3ff' : '#3c4b5c'} lineWidth={on ? 3 : 1.5} transparent opacity={on ? 0.95 : 0.6} />;
  });
}

function Rig({ lots, sel }) {
  const ref = useRef();
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const l = sel && lots.get(sel);
    if (l) c.setLookAt(l.x + 44, l.h + 40, l.z + 58, l.x, l.h * 0.4, l.z, true);
    else c.setLookAt(120, 110, 140, 0, 0, 0, true);
  }, [sel, lots]);
  return <CameraControls ref={ref} makeDefault smoothTime={0.6} minDistance={15} maxDistance={420} maxPolarAngle={Math.PI * 0.46} dollyToCursor />;
}

function FeatureCard({ c, e, onClose }) {
  const team = c.teams.find(t => t.id === e.team);
  const poc = c.people.find(p => p.id === e.poc);
  const members = e.members.map(id => c.people.find(p => p.id === id)).filter(Boolean);
  const deps = (e.dependsOn ?? []).map(id => c.epics.find(x => x.id === id)).filter(Boolean);
  return (
    <aside className="rail left feature">
      <div className="f-head">
        <span className="eyebrow" style={{ color: team.color }}>{team.name}</span>
        <button onClick={onClose} aria-label="Close">✕</button>
      </div>
      <h2><span className="key">{e.key}</span>{e.title}</h2>
      <p className="outcome" style={{ '--o': OUTCOME[e.outcome][0] }}><i />{OUTCOME[e.outcome][1]} · {fmt(Date.parse(e.start))} – {e.end ? fmt(Date.parse(e.end)) : 'now'}</p>
      <div className="f-stats"><span><b>{e.done}/{e.stories}</b>stories done</span><span><b>{e.points}</b>points</span><span><b>{e.prs}</b>pull requests</span></div>
      <div className="f-block"><span className="lbl">Point of contact</span><div className="row"><Avatar name={poc.name} team={team} size={30} /><div><b>{poc.name}</b><div className="muted small">{poc.role}{!poc.active ? ' · has left' : ''}</div></div></div></div>
      <div className="f-block"><span className="lbl">Team on it</span><div className="row wrap">{members.map(m => <span key={m.id} className="person-chip"><Avatar name={m.name} team={team} size={20} />{m.name}</span>)}</div></div>
      <div className="f-block"><span className="lbl">GitHub</span>
        {e.github.url ? <a className="mono" href={e.github.url} target="_blank" rel="noreferrer">{e.github.repo}#{e.github.issue}</a> : <span className="muted">Created on approve</span>}
        <div className="muted small">{e.github.title}</div>
        <div className="branch mono">{e.branch}</div>
      </div>
      <div className="f-block"><span className="lbl">Confluence</span><b>{e.confluence.title}</b><div className="muted small">{e.confluence.headings.join(' · ')}</div></div>
      {deps.length > 0 && <div className="f-block"><span className="lbl">Built on</span>{deps.map(d => <a key={d.id} href={`#city/${d.id}`}>{d.key} {d.title}</a>)}</div>}
      <a className="btn ghost" href="#plan">Plan something like this</a>
    </aside>
  );
}
