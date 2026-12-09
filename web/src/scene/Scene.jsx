import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CameraControls, Html, Line, QuadraticBezierLine } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { blueprintTexture, flatGeometry, planUVs, slabGeometry, outlineWallGeometry } from './geo.js';
import { COLORS } from '../model.js';

const LIFT = 46;
// Animated per-floor state shared by everything that sits on a floor.
const live = { y: {}, a: {} };
const yOf = (site, level) => (level - 1) * site.floorHeight + (live.y[level] ?? 0);

export default function Scene(props) {
  return (
    <Canvas dpr={[1, 2]} camera={{ fov: 32, near: 1, far: 2000, position: [260, 190, 300] }} gl={{ antialias: true, powerPreference: 'high-performance' }} onPointerMissed={() => props.onSelect(null)}>
      <color attach="background" args={[COLORS.ink]} />
      <fog attach="fog" args={[COLORS.ink, 220, 620]} />
      <ambientLight intensity={0.5} color="#9fbad6" />
      <directionalLight position={[-80, 160, 60]} intensity={1.4} color="#dceaff" />
      <directionalLight position={[120, 40, -100]} intensity={0.5} color="#ffb98a" />
      <World {...props} />
      <EffectComposer multisampling={4}>
        <Bloom intensity={0.85} luminanceThreshold={0.55} luminanceSmoothing={0.2} mipmapBlur />
        <Vignette offset={0.25} darkness={0.75} />
      </EffectComposer>
    </Canvas>
  );
}

function World({ site, ix, state, focus, onFocus, selection, onSelect, analysis }) {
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
  const hotFloors = useMemo(() => new Set([...state.roomHeat.keys()].map(id => ix.rooms.get(id)?.level)), [state, ix]);
  const shown = selection?.type === 'incident' ? state.incidents.filter(i => i.id === selection.id) : state.incidents;
  const faultRooms = useMemo(() => new Set(state.incidents.flatMap(i => i.rooms)), [state]);

  return (
    <group>
      <Ground site={site} />
      {site.floors.map(f => (
        <Floor key={f.id} site={site} floor={f} walls={walls[f.wallsRef]} focused={focus === f.level} anyFocus={focus != null}
          showRooms={focus === f.level || hotFloors.has(f.level)} heat={state.roomHeat} faultRooms={faultRooms}
          onFocus={onFocus} selection={selection} onSelect={onSelect} />
      ))}
      {state.tickets.filter(t => t.pin?.roomId).map(t => (
        <TicketMarker key={t.key} site={site} ticket={t} room={ix.rooms.get(t.pin.roomId)} inIncident={state.incidents.some(i => i.tickets.includes(t.key))}
          selected={selection?.key === t.key} onSelect={onSelect} />
      ))}
      {shown.map(i => <IncidentFX key={i.id} site={site} ix={ix} incident={i} selected={selection?.id === i.id} onSelect={onSelect} />)}
      {shown.filter(i => i.routing?.techId).map(i => <TechRoute key={i.id} site={site} ix={ix} incident={i} />)}
      {analysis.repeats.filter(r => !state.incidents.some(i => i.rootCause?.assetId === r.assetId)).map(r => <RepeatMarker key={r.assetId} site={site} asset={ix.assets.get(r.assetId)} info={r} onSelect={onSelect} />)}
      <ViewOffset right={selection ? 440 : 80} />
      <Rig site={site} focus={focus} selection={selection} ix={ix} analysis={analysis} />
    </group>
  );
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

function Floor({ site, floor, walls, focused, anyFocus, showRooms, heat, faultRooms, onFocus, selection, onSelect }) {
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
      const target = focused ? 2.6 : anyFocus ? 0.3 : 0.5;
      wallRef.current.scale.y += (target - wallRef.current.scale.y) * (1 - Math.exp(-dt * 6));
    }
  });
  const reg = base => m => { if (m) { m.userData.base = base; mats.current.push(m); } };

  return (
    <group ref={g}>
      <mesh geometry={slab} onClick={e => { e.stopPropagation(); onFocus(floor.level); }}
        onPointerOver={e => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}>
        <meshStandardMaterial ref={reg(0.92)} color={hover && !focused ? '#16263a' : '#0c141e'} roughness={0.55} metalness={0.25} transparent />
      </mesh>
      <mesh geometry={top} position-y={0.37} raycast={() => null}>
        <meshBasicMaterial ref={reg(focused ? 0.95 : 0.55)} map={tex} transparent depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <Line points={outline} color={hover || focused ? '#cfeaff' : '#4d7a9c'} lineWidth={hover || focused ? 1.6 : 1} transparent opacity={0.9} raycast={() => null} />
      {walls && (
        <mesh ref={wallRef} geometry={walls} position-y={0.36} scale-y={0.55} raycast={() => null}>
          <meshStandardMaterial ref={reg(focused ? 0.92 : 0.75)} color={focused ? '#b7c9da' : '#46637e'} roughness={0.7} metalness={0.1} transparent side={THREE.DoubleSide} />
        </mesh>
      )}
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

function RoomTile({ room, n, fault, interactive, selected, onSelect }) {
  const geo = useMemo(() => flatGeometry(room.polygon), [room]);
  const [hover, setHover] = useState(false);
  if (!interactive && !n) return null;
  const color = fault ? COLORS.fault : n ? COLORS.ticket : '#2b4660';
  const opacity = selected ? 0.75 : hover ? 0.55 : fault ? 0.42 : n ? 0.3 : 0.08;
  return (
    <group>
      <mesh geometry={geo} position-y={0.42}
        onPointerOver={interactive ? e => { e.stopPropagation(); setHover(true); } : undefined}
        onPointerOut={interactive ? () => setHover(false) : undefined}
        onClick={interactive ? e => { e.stopPropagation(); onSelect({ type: 'room', roomId: room.id }); } : undefined}
        raycast={interactive ? undefined : () => null}>
        <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
      </mesh>
      {(hover || selected) && (
        <Html position={[room.centroid[0], 3.6, room.centroid[1]]} center style={{ pointerEvents: 'none' }}>
          <div className="room-tag"><b>{room.name}</b><span>{room.type} · {Math.round(room.area)} m²{n ? ` · ${n} open` : ''}</span></div>
        </Html>
      )}
    </group>
  );
}

function TicketMarker({ site, ticket, room, inIncident, selected, onSelect }) {
  const g = useRef();
  const seed = useMemo(() => (ticket.key.charCodeAt(ticket.key.length - 1) % 10) / 10, [ticket.key]);
  const color = inIncident ? COLORS.fault : COLORS.ticket;
  const h = inIncident ? 3.4 : 2.4;
  useFrame(({ clock }) => {
    if (!g.current || !room) return;
    g.current.position.set(room.centroid[0] + (seed - 0.5) * 2.2, yOf(site, room.level) + 0.45, room.centroid[1] + (seed - 0.5) * 1.6);
    g.current.visible = (live.a[room.level] ?? 1) > 0.2;
    g.current.children[1].position.y = h + Math.sin(clock.elapsedTime * 2 + seed * 6) * 0.25;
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
      c.setLookAt(330, 260, 380, 0, top * 0.4, 0, false);
      const id = setTimeout(() => c.setLookAt(190, top * 0.95, 215, 0, top * 0.45, 0, true), 250);
      return () => clearTimeout(id);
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
    if (focus != null) {
      const y = (focus - 1) * site.floorHeight;
      c.setLookAt(46, y + 96, 92, 0, y, 6, true);
    } else if (!selection) {
      c.setLookAt(190, top * 0.95, 215, 0, top * 0.45, 0, true);
    }
  }, [focus, selection?.type === 'incident' ? selection.id : null]);
  return <CameraControls ref={ref} makeDefault smoothTime={0.7} minDistance={20} maxDistance={700} maxPolarAngle={Math.PI * 0.49} />;
}
