import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CameraControls, ContactShadows, Environment, Html, Lightformer, Line, QuadraticBezierLine } from '@react-three/drei';
import City from './City.jsx';
import Interior from './Interior.jsx';
import People from './People.jsx';
import { EffectComposer, Bloom, Vignette, N8AO } from '@react-three/postprocessing';
import { interiorMaterials } from './materials.js';
import * as THREE from 'three';
import { blueprintTexture, flatGeometry, planUVs, slabGeometry, outlineWallGeometry } from './geo.js';
import { COLORS } from '../model.js';
import RoomScan from './RoomScan.jsx';
import { facadeGeometry, facadeMaterial } from './facade.js';

const LIFT = 46;
// Set when a floor was opened or closed by scrolling, so the camera stays where the user put it.
const zoomDriven = { current: false };
// Animated per-floor state shared by everything that sits on a floor.
const live = { y: {}, a: {} };
const yOf = (site, level) => (level - 1) * site.floorHeight + (live.y[level] ?? 0);

export default function Scene(props) {
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 32, near: 0.25, far: 2000, position: [260, 190, 300] }} gl={{ antialias: true, powerPreference: 'high-performance' }} onPointerMissed={() => props.onSelect(null)}>
      <color attach="background" args={[COLORS.ink]} />
      <fog attach="fog" args={[COLORS.ink, 220, 620]} />
      <ambientLight intensity={0.5} color="#9fbad6" />
      <directionalLight position={[-80, 160, 60]} intensity={1.4} color="#dceaff" />
      <directionalLight position={[120, 40, -100]} intensity={0.5} color="#ffb98a" />
      <InteriorLight on={props.focus != null} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={1.2} color="#9cc8ff" position={[0, 40, -60]} scale={[120, 30, 1]} />
        <Lightformer form="rect" intensity={0.8} color="#ffc48a" position={[80, 10, 40]} rotation-y={-Math.PI / 2} scale={[60, 12, 1]} />
        <Lightformer form="ring" intensity={0.6} color="#ffffff" position={[-50, 60, 30]} scale={20} />
      </Environment>
      <World {...props} />
      <EffectComposer multisampling={4} enableNormalPass={false}>
        {props.focus != null && <N8AO halfRes aoRadius={1.6} distanceFalloff={0.6} intensity={2.2} color="#000000" />}
        <Bloom intensity={0.85} luminanceThreshold={0.55} luminanceSmoothing={0.2} mipmapBlur />
        <Vignette offset={0.25} darkness={0.75} />
      </EffectComposer>
    </Canvas>
  );
}

// Office lighting for an opened floor: a bright, slightly warm fill like ceiling panels, eased in.
function InteriorLight({ on }) {
  const h = useRef(), d = useRef();
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 4);
    if (h.current) h.current.intensity += ((on ? 1.5 : 0) - h.current.intensity) * k;
    if (d.current) d.current.intensity += ((on ? 1.1 : 0) - d.current.intensity) * k;
  });
  return (
    <>
      <hemisphereLight ref={h} args={['#fff3e2', '#4a4036', 0]} />
      <directionalLight ref={d} position={[30, 120, 50]} color="#fff6ea" intensity={0} castShadow={on}
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.03}
        shadow-camera-left={-45} shadow-camera-right={45} shadow-camera-top={45} shadow-camera-bottom={-45} shadow-camera-far={400} />
    </>
  );
}

function World({ site, ix, state, focus, onFocus, selection, onSelect, analysis, time }) {
  // advance floor offsets toward their targets
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 5);
    for (const f of site.floors) {
      const ty = focus != null && f.level > focus ? LIFT + (f.level - focus) * 1.5 : 0;
      const ta = focus == null ? 1 : f.level === focus ? 1 : f.level > focus ? 0.05 : 0.3;
      live.y[f.level] = (live.y[f.level] ?? 0) + (ty - (live.y[f.level] ?? 0)) * k;
      live.a[f.level] = (live.a[f.level] ?? 1) + (ta - (live.a[f.level] ?? 1)) * k;
    }
  });
  // floors drawn from the same plan share one wall mesh
  const walls = useMemo(() => {
    const m = {};
    for (const f of site.floors) m[f.wallsRef] ??= outlineWallGeometry(f.rooms, f.footprint);
    return m;
  }, [site]);
  const skins = useMemo(() => {
    const m = {};
    for (const f of site.floors) m[f.wallsRef] ??= facadeGeometry(f.footprint);
    return m;
  }, [site]);
  const floorLoad = useMemo(() => {
    const m = new Map();
    for (const f of site.floors) {
      const n = f.rooms.length || 1;
      const hot = f.rooms.filter(r => state.roomHeat.get(r.id)).length;
      const bad = f.rooms.filter(r => faultRoomsOf(state).has(r.id)).length;
      m.set(f.level, { heat: Math.min(0.9, hot / n * 1.6), fault: Math.min(0.9, bad / n * 1.6) });
    }
    return m;
  }, [site, state]);
  const hotFloors = useMemo(() => new Set([...state.roomHeat.keys()].map(id => ix.rooms.get(id)?.level)), [state, ix]);
  const shown = selection?.type === 'incident' ? state.incidents.filter(i => i.id === selection.id) : state.incidents;
  const faultRooms = useMemo(() => faultRoomsOf(state), [state]);

  return (
    <group>
      <Ground site={site} />
      <City footprint={site.floors[0].footprint} />
      <ContactShadows position-y={-0.55} scale={260} far={40} blur={2.4} opacity={0.7} resolution={1024} frames={1} color="#000" />
      {site.floors.map(f => (
        <Floor key={f.id} site={site} floor={f} walls={walls[f.wallsRef]} skin={skins[f.wallsRef]} load={floorLoad.get(f.level)} focused={focus === f.level} anyFocus={focus != null}
          showRooms={focus === f.level || hotFloors.has(f.level)} heat={state.roomHeat} faultRooms={faultRooms}
          onFocus={onFocus} selection={selection} onSelect={onSelect} />
      ))}
      {state.tickets.filter(t => t.pin?.roomId).map(t => (
        <TicketMarker key={t.key} site={site} ticket={t} room={ix.rooms.get(t.pin.roomId)} inIncident={state.incidents.some(i => i.tickets.includes(t.key))}
          selected={selection?.key === t.key} onSelect={onSelect} fresh={time - Date.parse(t.created) < 25 * 60e3} />
      ))}
      {shown.map(i => <IncidentFX key={i.id} site={site} ix={ix} incident={i} selected={selection?.id === i.id} onSelect={onSelect} />)}
      {shown.filter(i => i.routing?.techId).map(i => <TechRoute key={i.id} site={site} ix={ix} incident={i} />)}
      {analysis.repeats.filter(r => !state.incidents.some(i => i.rootCause?.assetId === r.assetId)).map(r => <RepeatMarker key={r.assetId} site={site} asset={ix.assets.get(r.assetId)} info={r} onSelect={onSelect} />)}
      {focus != null && <AssetLayer site={site} level={focus} ix={ix} selection={selection} onSelect={onSelect} faults={new Set(state.incidents.map(i => i.rootCause?.assetId))} />}
      <ViewOffset right={selection ? 440 : 80} />
      <ZoomInto site={site} focus={focus} selection={selection} onFocus={onFocus} />
      <Rig site={site} focus={focus} selection={selection} ix={ix} analysis={analysis} />
    </group>
  );
}

const faultRoomsOf = state => new Set(state.incidents.flatMap(i => i.rooms));

function Facade({ geometry, level, height, load, focused, anyFocus }) {
  const mat = useMemo(() => facadeMaterial({ level }), [level]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(({ clock }, dt) => {
    const u = mat.userData.uniforms;
    const a = live.a[level] ?? 1;
    // the opened floor keeps its outer wall, cut just above the sills, like an architectural section
    const target = focused ? 1 : anyFocus ? Math.min(a, 0.35) : 1;
    const k = 1 - Math.exp(-dt * 5);
    u.uFade.value += (target - u.uFade.value) * k;
    u.uCut.value += ((focused ? 0.56 : 1) - u.uCut.value) * k;
    u.uHeat.value = load?.heat ?? 0;
    u.uFault.value = load?.fault ?? 0;
    u.uTime.value = clock.elapsedTime;
    mat.visible = u.uFade.value > 0.02;
  });
  return <mesh geometry={geometry} material={mat} position-y={0.35} scale-y={height - 0.35} raycast={() => null} renderOrder={2} />;
}

function Ground({ site }) {
  const grid = useMemo(() => {
    const g = new THREE.GridHelper(600, 60, '#1a2a3a', '#101b27');
    g.position.y = -0.6;
    return g;
  }, []);
  return (
    <group>
      <primitive object={grid} />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.7}>
        <circleGeometry args={[320, 64]} />
        <meshBasicMaterial color="#060a10" transparent opacity={0.6} />
      </mesh>
    </group>
  );
}

function Floor({ site, floor, walls, skin, load, focused, anyFocus, showRooms, heat, faultRooms, onFocus, selection, onSelect }) {
  const g = useRef();
  const mats = useRef([]);
  const wallRef = useRef();
  const [hover, setHover] = useState(false);
  const slab = useMemo(() => slabGeometry(floor.footprint, 0.35), [floor]);
  const top = useMemo(() => planUVs(flatGeometry(floor.footprint), floor.plan), [floor]);
  const tex = useMemo(() => blueprintTexture(floor.planUrl), [floor.planUrl]);
  const outline = useMemo(() => [...floor.footprint, floor.footprint[0]].map(([x, z]) => [x, 0.38, z]), [floor]);
  const base = (floor.level - 1) * site.floorHeight;

  useFrame((_, dt) => {
    if (!g.current) return;
    g.current.position.y = base + (live.y[floor.level] ?? 0);
    const a = live.a[floor.level] ?? 1;
    g.current.visible = a > 0.02;
    mats.current.forEach(m => m && (m.opacity = m.userData.base * a));
    if (wallRef.current) {
      const target = focused ? 2.5 : anyFocus ? 0.3 : 0.5;
      wallRef.current.scale.y += (target - wallRef.current.scale.y) * (1 - Math.exp(-dt * 6));
    }
  });
  const reg = base => m => { if (m) { m.userData.base = base; mats.current.push(m); } };

  return (
    <group ref={g}>
      <mesh geometry={slab} userData={{ level: floor.level }} onClick={e => { e.stopPropagation(); onFocus(floor.level); }}
        onPointerOver={e => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        <meshStandardMaterial ref={reg(0.92)} color={hover && !focused ? '#16263a' : '#0c141e'} roughness={0.55} metalness={0.25} transparent />
      </mesh>
      <mesh geometry={top} position-y={0.37} raycast={() => null} visible={!focused}>
        <meshBasicMaterial ref={reg(0.55)} map={tex} transparent depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <Line points={outline} color={hover || focused ? '#cfeaff' : '#4d7a9c'} lineWidth={hover || focused ? 1.6 : 1} transparent opacity={0.9} raycast={() => null} />
      {walls && !focused && (
        <mesh ref={wallRef} geometry={walls} position-y={0.36} scale-y={0.55} raycast={() => null}>
          <meshStandardMaterial ref={reg(0.75)} color="#46637e" roughness={0.7} metalness={0.1} transparent side={THREE.DoubleSide} />
        </mesh>
      )}
      {walls && focused && <FocusedWalls geometry={walls} />}
      {focused && <Interior floor={floor} faults={faultRooms} />}
      {focused && <Suspense fallback={null}><People floor={floor} /></Suspense>}
      {skin && <Facade geometry={skin} level={floor.level} height={site.floorHeight} load={load} focused={focused} anyFocus={anyFocus} />}
      {site.scans && floor.rooms.filter(r => site.scans[r.id]).map(r => (
        (focused || !anyFocus) && <RoomScan key={r.id} scan={site.scans[r.id]} room={r} opacity={focused ? 1 : 0.6} />
      ))}
      {showRooms && floor.rooms.map(r => (
        <RoomTile key={r.id} room={r} n={heat.get(r.id) ?? 0} fault={faultRooms.has(r.id)} interactive={focused}
          selected={selection?.roomId === r.id} onSelect={onSelect} />
      ))}
      {hover && !focused && (
        <Html position={[floor.footprint.reduce((m, p) => Math.max(m, p[0]), -1e9) + 4, 0.5, 0]} center={false} style={{ pointerEvents: 'none' }}>
          <div className="floor-tag">{floor.name}</div>
        </Html>
      )}
    </group>
  );
}

// The opened floor's walls: painted plaster faces with dark cut tops, rising into place.
function FocusedWalls({ geometry }) {
  const ref = useRef();
  const M = interiorMaterials();
  const mats = useMemo(() => [M.frame, M.glass], [M]);
  useFrame((_, dt) => { if (ref.current) ref.current.scale.y += (2.5 - ref.current.scale.y) * (1 - Math.exp(-dt * 5)); });
  return <mesh ref={ref} geometry={geometry} material={mats} position-y={0.36} scale-y={0.4} raycast={() => null} />;
}

const FINISH = { office: ['#6b5640', 0.42], hall: ['#8a8170', 0.3], corridor: ['#3c4856', 0.35], service: ['#2a3542', 0.5] };

function RoomTile({ room, n, fault, interactive, selected, onSelect }) {
  const geo = useMemo(() => flatGeometry(room.polygon), [room]);
  const [hover, setHover] = useState(false);
  if (!interactive && !n) return null;
  // quiet rooms get a floor finish by use; rooms with tickets or a failure take the status colour
  const finish = FINISH[room.type] ?? FINISH.office;
  const color = fault ? COLORS.fault : n ? COLORS.ticket : hover || selected ? '#7fb8e6' : finish[0];
  // on the opened floor the real finishes are drawn by Interior, so quiet rooms stay clear
  const opacity = interactive ? (selected ? 0.16 : hover ? 0.12 : fault ? 0.07 : n ? 0.05 : 0) : (selected ? 0.5 : fault ? 0.34 : n ? 0.26 : finish[1]);
  return (
    <group>
      <mesh geometry={geo} position-y={0.42}
        onPointerOver={interactive ? e => { e.stopPropagation(); setHover(true); } : undefined}
        onPointerOut={interactive ? () => setHover(false) : undefined}
        onClick={interactive ? e => { e.stopPropagation(); onSelect({ type: 'room', roomId: room.id }); } : undefined}
        raycast={interactive ? undefined : () => null}>
        <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
      </mesh>
      {interactive && (fault || n > 0) && (
        <Line points={[...room.polygon, room.polygon[0]].map(([x, z]) => [x, 0.46, z])} color={color} lineWidth={2.2} transparent opacity={0.95} toneMapped={false} raycast={() => null} />
      )}
      {(hover || selected) && (
        <Html position={[room.centroid[0], 3.6, room.centroid[1]]} center style={{ pointerEvents: 'none' }}>
          <div className="room-tag"><b>{room.name}</b><span>{room.type} · {Math.round(room.area)} m²{n ? ` · ${n} open` : ''}</span></div>
        </Html>
      )}
    </group>
  );
}

function TicketMarker({ site, ticket, room, inIncident, selected, onSelect, fresh }) {
  const g = useRef();
  const pulse = useRef();
  const seed = useMemo(() => (ticket.key.charCodeAt(ticket.key.length - 1) % 10) / 10, [ticket.key]);
  const color = inIncident ? COLORS.fault : COLORS.ticket;
  const h = inIncident ? 3.4 : 2.4;
  useFrame(({ clock }) => {
    if (!g.current || !room) return;
    g.current.position.set(room.centroid[0] + (seed - 0.5) * 2.2, yOf(site, room.level) + 0.45, room.centroid[1] + (seed - 0.5) * 1.6);
    g.current.visible = (live.a[room.level] ?? 1) > 0.2;
    g.current.children[1].position.y = h + Math.sin(clock.elapsedTime * 2 + seed * 6) * 0.25;
    if (pulse.current) { const k = (clock.elapsedTime * 0.9 + seed) % 1; pulse.current.scale.setScalar(1 + k * 6); pulse.current.material.opacity = 0.8 * (1 - k); }
  });
  if (!room) return null;
  return (
    <group ref={g} onClick={e => { e.stopPropagation(); onSelect({ type: 'ticket', key: ticket.key, roomId: ticket.pin.roomId }); }}>
      <mesh position-y={h / 2}>
        <cylinderGeometry args={[0.06, 0.06, h, 6]} />
        <meshBasicMaterial color={color} transparent opacity={0.7} toneMapped={false} />
      </mesh>
      <mesh>
        <octahedronGeometry args={[selected ? 0.8 : 0.5]} />
        <meshBasicMaterial color={new THREE.Color(color).multiplyScalar(selected ? 3 : 1.8)} toneMapped={false} />
      </mesh>
      {fresh && (
        <mesh ref={pulse} rotation-x={-Math.PI / 2} position-y={0.05}>
          <ringGeometry args={[0.5, 0.62, 32]} />
          <meshBasicMaterial color={color} transparent toneMapped={false} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

function originOf(site, ix, inc) {
  if (inc.rootCause) { const a = ix.assets.get(inc.rootCause.assetId); return { level: a.level, x: a.position[0], z: a.position[1] }; }
  return { level: Math.round(inc.origin[1] / site.floorHeight) + 1, x: inc.origin[0], z: inc.origin[2] };
}

function IncidentFX({ site, ix, incident, selected, onSelect }) {
  const repeat = incident.rootCause && ix.repeatAssets.get(incident.rootCause.assetId);
  const ring = useRef(), ring2 = useRef(), grp = useRef(), arcs = useRef([]);
  const o = originOf(site, ix, incident);
  const water = incident.category === 'plumbing';
  const color = water ? COLORS.water : COLORS.fault;
  const rooms = incident.arrived.map(k => ix.rooms.get(ix.tickets.get(k)?.pin?.roomId)).filter(Boolean);
  const ends = () => {
    const from = [o.x, yOf(site, o.level) + 1.4, o.z];
    return rooms.map(r => {
      const to = [r.centroid[0], yOf(site, r.level) + 0.6, r.centroid[1]];
      const mid = [(from[0] + to[0]) / 2, Math.max(from[1], to[1]) + 5 + Math.hypot(to[0] - from[0], to[2] - from[2]) * 0.12, (from[2] + to[2]) / 2];
      return [from, to, mid];
    });
  };
  const initial = useMemo(ends, [incident.arrived.length]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (grp.current) grp.current.position.y = yOf(site, o.level);
    if (ring.current) { const s = 1 + ((t * 0.7) % 1) * 5; ring.current.scale.setScalar(s); ring.current.material.opacity = 0.9 * (1 - ((t * 0.7) % 1)); }
    if (ring2.current) ring2.current.rotation.z = t * 0.8;
    const e = ends();
    arcs.current.forEach((a, i) => a && e[i] && a.setPoints(e[i][0], e[i][1], e[i][2]));
  });
  return (
    <group>
      <group ref={grp} position={[o.x, 0, o.z]} onClick={e => { e.stopPropagation(); onSelect({ type: 'incident', id: incident.id }); }}>
        <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.6}>
          <ringGeometry args={[1.6, 1.9, 48]} />
          <meshBasicMaterial color={color} transparent toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        <mesh ref={ring2} rotation-x={-Math.PI / 2} position-y={0.7}>
          <ringGeometry args={[2.4, 2.7, 6, 1, 0, Math.PI * 1.4]} />
          <meshBasicMaterial color={new THREE.Color(color).multiplyScalar(2.2)} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh position-y={1.4}>
          <boxGeometry args={[1.4, 1.4, 1.4]} />
          <meshBasicMaterial color={new THREE.Color(color).multiplyScalar(2.5)} toneMapped={false} />
        </mesh>
        <mesh position-y={3.5}>
          <cylinderGeometry args={[0.1, 0.1, 5, 6]} />
          <meshBasicMaterial color={color} transparent opacity={0.6} toneMapped={false} depthWrite={false} />
        </mesh>
        <Html position={[0, selected ? 9 : 7, 0]} center zIndexRange={[20, 0]}>
          <button className={`callout ${water ? 'water' : ''} ${selected ? 'on' : ''}`} onClick={() => onSelect({ type: 'incident', id: incident.id })}>
            <i />
            <b>{incident.rootCause ? incident.rootCause.key : water ? 'Leak' : 'Cluster'}</b>
            <span>{incident.arrived.length} tickets → 1 cause</span>
            {repeat && <em>{repeat.count}× in 90 days</em>}
          </button>
        </Html>
      </group>
      {initial.map(([from, to, mid], i) => (
        <QuadraticBezierLine key={i} ref={el => (arcs.current[i] = el)} start={from} end={to} mid={mid} color={color} lineWidth={selected ? 1.8 : 1.1} transparent opacity={selected ? 0.95 : 0.55} dashed={water} dashSize={0.8} gapSize={0.5} raycast={() => null} />
      ))}
    </group>
  );
}

function TechRoute({ site, ix, incident }) {
  const tech = ix.techs.get(incident.routing.techId);
  const room = tech && ix.rooms.get(tech.roomId);
  const lineRef = useRef(), head = useRef();
  const o = originOf(site, ix, incident);
  const path = () => {
    const coreA = ix.core.get(room.level), coreB = ix.core.get(o.level);
    const yA = yOf(site, room.level) + 1.2, yB = yOf(site, o.level) + 1.2;
    return [[room.centroid[0], yA, room.centroid[1]], [coreA[0], yA, coreA[1]], [coreB[0], yB, coreB[1]], [o.x, yB, o.z]];
  };
  const initial = useMemo(() => (room ? path() : []), [room]);
  useFrame((_, dt) => {
    if (!room) return;
    const p = path();
    if (lineRef.current) {
      lineRef.current.geometry.setPositions(p.flat());
      lineRef.current.computeLineDistances();
      lineRef.current.material.dashOffset -= dt * 4;
    }
    if (head.current) head.current.position.set(...p[0]);
  });
  if (!room) return null;
  return (
    <group>
      <Line ref={lineRef} points={initial} color={COLORS.tech} lineWidth={2} dashed dashSize={1.2} gapSize={0.8} transparent opacity={0.95} raycast={() => null} />
      <group ref={head} position={initial[0]}>
        <mesh>
          <capsuleGeometry args={[0.55, 1.2, 4, 8]} />
          <meshBasicMaterial color={new THREE.Color(COLORS.tech).multiplyScalar(2)} toneMapped={false} />
        </mesh>
        <Html position={[0, 3, 0]} center style={{ pointerEvents: 'none' }}>
          <div className="tech-tag">{tech.name.split(' ')[0]}</div>
        </Html>
      </group>
    </group>
  );
}

const ASSET_LOOK = {
  switch: { color: '#8FD3FF', geo: () => new THREE.BoxGeometry(1.1, 0.45, 0.7), y: 1.6 },
  ap: { color: '#8FD3FF', geo: () => new THREE.CylinderGeometry(0.45, 0.45, 0.12, 20), y: 2.4 },
  printer: { color: '#C9D4DE', geo: () => new THREE.BoxGeometry(0.9, 0.7, 0.7), y: 0.4 },
  panel: { color: '#FFD27A', geo: () => new THREE.BoxGeometry(0.7, 1.4, 0.25), y: 0.75 },
  vav: { color: '#9EE8C9', geo: () => new THREE.BoxGeometry(1.2, 0.35, 0.6), y: 2.5 },
  ahu: { color: '#9EE8C9', geo: () => new THREE.BoxGeometry(2.6, 1.6, 1.4), y: 0.85 },
};
const assetGeos = {};
const ledGeo = new THREE.SphereGeometry(0.11, 12, 8);

// A small status light: slow green breathing when healthy, fast red blink when this asset is the root cause.
function StatusLed({ y, fault, seed }) {
  const m = useRef();
  useFrame(({ clock }) => {
    if (!m.current) return;
    const t = clock.elapsedTime + seed * 0.37;
    m.current.opacity = fault ? (Math.sin(t * 9) > 0 ? 1 : 0.15) : 0.55 + 0.45 * Math.sin(t * 1.6);
  });
  return (
    <mesh geometry={ledGeo} position-y={y} raycast={() => null}>
      <meshBasicMaterial ref={m} color={fault ? '#ff4a3a' : '#4BE3AC'} transparent toneMapped={false} />
    </mesh>
  );
}

// Everything installed on the floor you're looking at: switches, access points, panels, printers.
function AssetLayer({ site, level, ix, selection, onSelect, faults }) {
  const g = useRef();
  const [hover, setHover] = useState(null);
  const assets = useMemo(() => site.assets.filter(a => a.level === level && ASSET_LOOK[a.type]), [site, level]);
  useFrame(() => { if (g.current) g.current.position.y = yOf(site, level) + 0.4; });
  return (
    <group ref={g}>
      {assets.map(a => {
        const look = ASSET_LOOK[a.type];
        const geo = (assetGeos[a.type] ??= look.geo());
        const fault = faults.has(a.id), on = selection?.assetId === a.id || hover === a.id;
        const color = fault ? COLORS.fault : look.color;
        return (
          <group key={a.id} position={[a.position[0], look.y, a.position[1]]}>
            <mesh geometry={geo} onClick={e => { e.stopPropagation(); onSelect({ type: 'asset', assetId: a.id }); }}
              onPointerOver={e => { e.stopPropagation(); setHover(a.id); }} onPointerOut={() => setHover(null)}>
              <meshStandardMaterial color={on ? '#4a5c70' : '#2a3644'} roughness={0.35} metalness={0.7} envMapIntensity={1.2} />
            </mesh>
            <mesh geometry={geo} scale={[1.02, 0.14, 1.02]} raycast={() => null}>
              <meshBasicMaterial color={color} toneMapped={false} transparent opacity={fault ? 1 : 0.85} />
            </mesh>
            <StatusLed y={(geo.parameters.height ?? 0.4) / 2 + 0.12} fault={fault} seed={a.id.length + a.key.charCodeAt(a.key.length - 1)} />
            {fault && (
              <mesh rotation-x={-Math.PI / 2} position-y={-look.y + 0.05} raycast={() => null}>
                <circleGeometry args={[3.2, 40]} />
                <meshBasicMaterial color={COLORS.fault} transparent opacity={0.22} depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
              </mesh>
            )}
            {on && (
              <Html position={[0, 1.4, 0]} center style={{ pointerEvents: 'none' }}>
                <div className="room-tag"><b className="mono">{a.key}</b><span>{a.name}</span></div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}

function RepeatMarker({ site, asset, info, onSelect }) {
  const g = useRef();
  useFrame(({ clock }) => {
    if (!g.current || !asset) return;
    g.current.position.set(asset.position[0], yOf(site, asset.level) + 0.5, asset.position[1]);
    g.current.rotation.y = clock.elapsedTime * 0.6;
    g.current.visible = (live.a[asset.level] ?? 1) > 0.2;
  });
  if (!asset) return null;
  return (
    <group ref={g} onClick={e => { e.stopPropagation(); onSelect({ type: 'asset', assetId: asset.id }); }}>
      {[0, 1, 2].map(i => (
        <mesh key={i} rotation-x={-Math.PI / 2} position-y={0.2 + i * 0.5}>
          <ringGeometry args={[2.8, 3.0, 4]} />
          <meshBasicMaterial color={COLORS.repeat} transparent opacity={0.8 - i * 0.22} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <Html position={[0, 4.2, 0]} center zIndexRange={[19, 0]}>
        <button className="callout repeat" onClick={() => onSelect({ type: 'asset', assetId: asset.id })}><i /><b>{asset.key}</b><span>{info.count}× in 90 days</span></button>
      </Html>
    </group>
  );
}

function ViewOffset({ right = 80 }) {
  const { camera, size } = useThree();
  useEffect(() => {
    // shift the picture so the building sits between the side panels
    const shift = size.width > 1000 ? -(364 - right) / 2 : 0;
    camera.setViewOffset(size.width, size.height, shift, 0, size.width, size.height);
    camera.updateProjectionMatrix();
  }, [size, camera, right]);
  return null;
}

// Scroll-to-zoom straight into the building: the wheel dollies toward the cursor; once the camera is
// close, the floor under the cursor opens (the floors above lift away) without moving the camera,
// so you keep zooming into its furnished rooms. Zooming well back out closes it again.
function ZoomInto({ site, focus, selection, onFocus }) {
  const { camera, controls, raycaster, pointer, scene } = useThree();
  const last = useRef(0);
  if (import.meta.env.DEV) window.__sm = { camera, controls, scene };
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const gl = useThree(st => st.gl);
  const live = useRef({});
  live.current = { focus, site, controls, camera };
  // Inside an opened floor, scrolling flies like a drone: each step in drops lower and tilts the view up
  // toward the horizon, until you are standing at eye height looking across the office; further scrolls
  // walk forward. Scrolling out reverses it, then hands back to normal orbit zoom (which closes the floor).
  useEffect(() => {
    const host = gl.domElement.parentElement;
    const look = new THREE.Vector3(), pos = new THREE.Vector3();
    const plane = new THREE.Plane(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
    const onWheel = e => {
      const { focus, site, controls: c, camera } = live.current;
      if (focus == null || !c) return;
      const floorY = (focus - 1) * site.floorHeight;
      c.getPosition(pos); c.getTarget(look);
      const h = pos.y - floorY;
      const amt = THREE.MathUtils.clamp(-e.deltaY * (e.ctrlKey ? 0.03 : 0.01), -1.5, 1.5);
      if (amt < 0 && h > 15) return; // high enough: let orbit zoom take over (and close the floor)
      e.preventDefault(); e.stopPropagation();
      // the spot on the floor under the cursor is where we fly toward
      const rect = gl.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      plane.set(new THREE.Vector3(0, 1, 0), -floorY);
      // aim at the spot under the cursor, but keep it inside the floor's outline (its bounding box, pulled in
      // a little), so the camera never flies out past the facade and ends up looking at the outside walls
      const aim = ray.ray.intersectPlane(plane, hit) ? hit.clone() : look.clone();
      const fp = site.floors.find(f => f.level === focus)?.footprint;
      let box = null;
      if (fp?.length) {
        const xs = fp.map(p => p[0]), zs = fp.map(p => p[1]), m = 4;
        box = [Math.min(...xs) + 1, Math.max(...xs) - 1, Math.min(...zs) + 1, Math.max(...zs) - 1];
        aim.x = THREE.MathUtils.clamp(aim.x, Math.min(...xs) + m, Math.max(...xs) - m);
        aim.z = THREE.MathUtils.clamp(aim.z, Math.min(...zs) + m, Math.max(...zs) - m);
      }
      const MIN = 5; // closest view still frames a whole room over the glass partitions, like a low drone, so you look into rooms, not into a wall
      const nh = amt > 0 ? Math.max(MIN, h - amt * (h - MIN) * 0.3) : Math.min(Math.max(22, h), h - amt * h * 0.3);
      const t = THREE.MathUtils.clamp((nh - MIN) / 16, 0, 1);
      const polar = THREE.MathUtils.lerp(1.05, 0.62, t); // radians from straight down
      // stand off from the aim point so it stays in view at this height and tilt
      const back = (nh - 0.9) * Math.tan(polar);
      let dx = pos.x - aim.x, dz = pos.z - aim.z;
      const dl = Math.hypot(dx, dz);
      if (dl < 1e-3) { dx = -Math.sin(c.azimuthAngle) * -1; dz = Math.cos(c.azimuthAngle); } else { dx /= dl; dz /= dl; }
      const k = amt > 0 ? Math.min(0.7, 0.5 * amt) : 0.25 * -amt;
      let px = pos.x + (aim.x + dx * back - pos.x) * k, pz = pos.z + (aim.z + dz * back - pos.z) * k;
      let tx = px - dx * back, tz = pz - dz * back;
      // stay over the floor itself: from outside the building you only see the facades of the floors below
      if (box) {
        const inX = v => THREE.MathUtils.clamp(v, box[0], box[1]), inZ = v => THREE.MathUtils.clamp(v, box[2], box[3]);
        const cx = inX(px), cz = inZ(pz);
        if (cx !== px || cz !== pz) { tx += cx - px; tz += cz - pz; px = cx; pz = cz; }
        tx = inX(tx); tz = inZ(tz);
      }
      c.setLookAt(px, floorY + nh, pz, tx, floorY + 0.9, tz, true);
    };
    host.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => host.removeEventListener('wheel', onWheel, { capture: true });
  }, [gl]);
  useFrame(({ clock }) => {
    if (!controls) return;
    // inside an opened floor, hover like a camera drone just above the partitions (they're 2.2 m),
    // so zooming in brings desks and screens up close instead of burying the view in a wall
    if (focus != null) {
      const floorY = (focus - 1) * site.floorHeight;
      const minY = floorY + 4.6; // just above the partitions
      if (camera.position.y < minY && camera.position.y > floorY - 2) {
        controls.getPosition(tmp);
        controls.setPosition(tmp.x, minY, tmp.z, false);
      }
    }
    if (clock.elapsedTime - last.current < 0.25) return;
    const dist = controls.distance;
    if (focus == null && !selection && dist < 70) {
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(scene.children, true).find(h => h.object.userData.level);
      if (hit) {
        last.current = clock.elapsedTime; zoomDriven.current = true;
        const level = hit.object.userData.level;
        onFocus(level);
        // glide in over that part of the floor: step the aim point inside the outer wall, then look down
        // at it from above and behind, so the next scrolls land on rooms instead of the facade
        // ease in over that part of the floor (one continuous glide, no cut): aim a little inside the
        // outer wall, and come down from the side the user is already looking from
        const y = (level - 1) * site.floorHeight + 0.9;
        // aim at the nearest real room on that floor (not the light court or the facade line)
        const rooms = site.floors.find(f => f.level === level)?.rooms ?? [];
        let best = null, bd = Infinity;
        for (const r of rooms) {
          if (r.area < 12) continue;
          const d = Math.hypot(r.centroid[0] - hit.point.x, r.centroid[1] - hit.point.z) - (r.type === 'office' ? 3 : 0);
          if (d < bd) { bd = d; best = r; }
        }
        const tx = best ? best.centroid[0] : hit.point.x, tz = best ? best.centroid[1] : hit.point.z;
        const dx = camera.position.x - tx, dz = camera.position.z - tz, dl = Math.hypot(dx, dz) || 1;
        controls.smoothTime = 0.9;
        controls.setLookAt(tx + (dx / dl) * 17, y + 20, tz + (dz / dl) * 17, tx, y, tz, true);
        setTimeout(() => { controls.smoothTime = 0.45; }, 1600);
      }
    } else if (focus != null && !selection && dist > 170) {
      last.current = clock.elapsedTime; zoomDriven.current = true; onFocus(null);
    }
  });
  return null;
}

function Rig({ site, focus, selection, ix, analysis }) {
  const ref = useRef();
  const first = useRef(true);
  const top = site.floors.length * site.floorHeight;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    // keep the subject centered in the space between the side panels
    if (first.current) {
      first.current = false;
      // open at street level looking up the facade, then rise and swing out to the full tower
      c.smoothTime = 1.6;
      c.setLookAt(26, 2.5, 56, 0, top * 0.8, 0, false);
      const a = setTimeout(() => c.setLookAt(120, top * 0.55, 150, 0, top * 0.55, 0, true), 400);
      const b = setTimeout(() => c.setLookAt(190, top * 0.95, 215, 0, top * 0.45, 0, true), 2300);
      const d = setTimeout(() => { c.smoothTime = 0.45; }, 4200);
      return () => { clearTimeout(a); clearTimeout(b); clearTimeout(d); c.smoothTime = 0.45; };
    }
    if (selection?.type === 'incident') {
      const inc = analysis.incidents.find(i => i.id === selection.id);
      if (inc) {
        const o = originOf(site, ix, inc);
        const y = (o.level - 1) * site.floorHeight;
        c.setLookAt(o.x * 0.5 + 46, y + 90, o.z * 0.5 + 88, o.x * 0.5, y, o.z * 0.5 + 4, true);
        return;
      }
    }
    if (selection?.type === 'room') {
      const r = ix.rooms.get(selection.roomId);
      if (r) {
        const y = (r.level - 1) * site.floorHeight;
        const [x, z] = r.centroid;
        c.setLookAt(x + 8, y + 10.5, z + 11, x, y + 0.9, z, true);
        return;
      }
    }
    if (zoomDriven.current) { zoomDriven.current = false; return; }
    if (focus != null) {
      const y = (focus - 1) * site.floorHeight;
      c.setLookAt(46, y + 96, 92, 0, y, 6, true);
    } else if (!selection) {
      c.setLookAt(190, top * 0.95, 215, 0, top * 0.45, 0, true);
    }
  }, [focus, selection?.type === 'incident' ? selection.id : null, selection?.type === 'room' ? selection.roomId : null]);
  // idle drift: with nothing open and no input for a while, the camera orbits slowly
  const idle = useRef(0);
  // panning: right-drag (built in), Shift+drag, two-finger drag on touch, and the arrow keys
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ACTION = c.constructor.ACTION;
    const down = e => {
      if (e.key === 'Shift') c.mouseButtons.left = ACTION.TRUCK;
      if (e.target.closest?.('input, textarea, select')) return;
      const step = Math.max(2, c.distance * 0.08);
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      const m = moves[e.key];
      if (m) { e.preventDefault(); if (m[0]) c.truck(m[0], 0, true); else c.forward(m[1], true); idle.current = 0; }
    };
    const up = e => { if (e.key === 'Shift') c.mouseButtons.left = ACTION.ROTATE; };
    addEventListener('keydown', down); addEventListener('keyup', up);
    c.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); };
  }, []);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const wake = () => { idle.current = 0; };
    c.addEventListener('controlstart', wake);
    return () => c.removeEventListener('controlstart', wake);
  }, []);
  useFrame((_, dt) => {
    const c = ref.current;
    if (!c) return;
    idle.current += dt;
    if (focus == null && !selection && idle.current > 9) c.rotate(dt * 0.035 * Math.min(1, (idle.current - 9) / 3), 0, false);
  });
  useEffect(() => { idle.current = 0; }, [focus, selection]);
  return <CameraControls ref={ref} makeDefault smoothTime={0.45} draggingSmoothTime={0.12} minDistance={2} maxDistance={700} dollyToCursor infinityDolly dollySpeed={0.6} maxPolarAngle={Math.PI * 0.49} />;
}
