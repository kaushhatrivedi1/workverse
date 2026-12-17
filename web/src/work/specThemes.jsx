// Looks for the Spec City. A theme sets the place (sky, light, ground and what grows around the city); a style sets
// how it is built (realistic, or out of blocks). Any theme works with any style. The default, "Tempe × Sydney", is where
// the team lives: desert sunset and red rock to the west, harbour water to the east. Every landmark is drawn here from
// simple shapes; there are no outside 3D assets.
// The three sources keep their meaning in every theme: the spec is the red-rock butte, the meeting notes the hall
// with sail roofs, and the API file the bridge, since it joins two systems.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export const THEMES = {
  fusion: {
    label: 'Tempe × Sydney', note: 'Desert sunset meets the harbour', night: 0.85,
    sky: ['#1b2a58', '#ff8f5e', '#3b2330'], sun: [-0.75, 0.1, -0.65], sunColor: '#ffb070',
    fog: ['#6d4b5a', 300, 1100], hemi: ['#ffd8b8', '#3a2a2a', 0.6], key: ['#ffb27a', 1.9], fill: ['#7aa8ff', 0.45],
    ground: { color: '#271d24', mirror: 0.3 }, grid: ['#3f2f39', '#5c414b'], water: '#1f5f7c', bloom: 0.86,
    biomes: { west: 'desert', backW: 'desert', front: 'desert', backE: 'harbour', east: 'harbour' }, landmarks: 'place',
  },
  us: {
    label: 'Tempe, US', note: 'Golden hour in the Arizona desert', city: 'us', night: 0.4,
    sky: ['#3b6fb8', '#ffd194', '#a36f48'], sun: [-0.6, 0.22, -0.7], sunColor: '#ffe0a8',
    fog: ['#d6a57c', 320, 1150], hemi: ['#e6f1ff', '#8a5a3a', 0.75], key: ['#ffe2b6', 2.3], fill: ['#9ec3ff', 0.35],
    ground: { color: '#b4805a', mirror: 0 }, grid: ['#a2704c', '#8f5f3e'], water: '#2a7090', bloom: 0.95,
    biomes: { west: 'desert', backW: 'desert', front: 'desert', backE: 'desert', east: 'desert' }, landmarks: 'place',
  },
  au: {
    label: 'Sydney, AU', note: 'Twilight on the harbour', city: 'au', night: 0.9,
    sky: ['#0e2252', '#f1917d', '#132c48'], sun: [0.7, 0.07, -0.65], sunColor: '#ffa182',
    fog: ['#3e4e6c', 300, 1100], hemi: ['#c9d9ff', '#1a2a3a', 0.55], key: ['#ffb38c', 1.5], fill: ['#7fb0ff', 0.5],
    ground: { color: '#1a2834', mirror: 0.45 }, grid: ['#253747', '#2f4a62'], water: '#1d4f6e', bloom: 0.8,
    biomes: { west: 'park', backW: 'harbour', front: 'park', backE: 'harbour', east: 'harbour' }, landmarks: 'place',
  },
  night: {
    label: 'Night', note: 'The original dark city', night: 1,
    sky: ['#05080e', '#162235', '#05070b'], sun: [-0.5, 0.3, 0.6], sunColor: '#9ab8ff',
    fog: ['#0a1018', 190, 560], hemi: ['#a9c3e6', '#0d1218', 0.32], key: ['#c9dcff', 1.1], fill: ['#ff9a7a', 0.5],
    ground: { color: '#0b1119', mirror: 0.45 }, grid: ['#1a2634', '#22364d'], water: '#10283a', bloom: 0.72,
    biomes: {}, landmarks: 'abstract',
  },
};
export const STYLES = { real: 'Realistic', blocks: 'Blocks' };
export const pickTheme = id => THEMES[id] ?? THEMES.fusion;

// ---------- sky: a gradient dome with a low sun ----------
export function SpecSky({ theme }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, sunC: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sun; uniform vec3 sunC; varying vec3 vD;
      void main() {
        float y = vD.y;
        vec3 c = y > 0.0 ? mix(mid, top, pow(smoothstep(0.0, 0.6, y), 0.7)) : mix(mid, bot, smoothstep(0.0, 0.25, -y));
        float d = max(dot(normalize(vD), normalize(sun)), 0.0);
        c += sunC * (pow(d, 600.0) * 2.5 + pow(d, 12.0) * 0.35 + pow(d, 3.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }), []);
  useLayoutEffect(() => {
    const u = mat.uniforms;
    u.top.value.set(theme.sky[0]); u.mid.value.set(theme.sky[1]); u.bot.value.set(theme.sky[2]);
    u.sun.value.set(...theme.sun); u.sunC.value.set(theme.sunColor);
  }, [theme, mat]);
  return <mesh material={mat} raycast={() => null}><sphereGeometry args={[950, 32, 16]} /></mesh>;
}

// ---------- tiny helpers ----------
const rng = seed => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const noRay = () => null;

// many cubes in one draw call
export function Voxels({ cells, size = 2, color, emissive, intensity = 0, jitter = 0.1, cast = true }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), c = new THREE.Color(), base = new THREE.Color(color), r = rng(cells.length * 7 + 3);
    cells.forEach(([x, y, z], i) => {
      ref.current.setMatrixAt(i, m.makeTranslation(x, y, z));
      ref.current.setColorAt(i, c.copy(base).multiplyScalar(1 - jitter + r() * jitter * 2));
    });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [cells, color, jitter]);
  return (
    <instancedMesh ref={ref} args={[null, null, cells.length]} castShadow={cast} receiveShadow raycast={noRay}>
      <boxGeometry args={[size, size, size]} />
      <meshStandardMaterial roughness={0.85} metalness={0} emissive={emissive ?? '#000000'} emissiveIntensity={intensity} toneMapped={!intensity} />
    </instancedMesh>
  );
}

// ---------- the three landmarks ----------
// The spec: a red-rock butte with the spec's pages glowing on its flat top
export function Butte({ color, blocky }) {
  const cells = useMemo(() => {
    if (!blocky) return [];
    const out = [];
    for (let y = 1; y <= 21; y += 2) {
      const r = y < 15 ? 16 - y * 0.32 : 11 - (y - 15) * 0.15;
      for (let x = -r; x <= r; x += 2) for (let z = -r * 0.8; z <= r * 0.8; z += 2) if (x * x + (z / 0.8) ** 2 <= r * r) out.push([x, y, z]);
    }
    return out;
  }, [blocky]);
  if (blocky) return (
    <group>
      <Voxels cells={cells} color="#b5573a" jitter={0.14} />
      <Voxels cells={[[-2, 23, 0], [0, 23, 0], [2, 23, 0], [-2, 25, 0], [0, 25, 0], [2, 25, 0]]} color={color} emissive={color} intensity={2} jitter={0} />
    </group>
  );
  return (
    <group>
      <mesh position-y={7} castShadow receiveShadow><cylinderGeometry args={[12, 17, 14, 8]} /><meshStandardMaterial color="#b3563a" roughness={0.95} flatShading /></mesh>
      <mesh position-y={17.5} castShadow receiveShadow><cylinderGeometry args={[10, 12, 7, 8]} /><meshStandardMaterial color="#c0643f" roughness={0.95} flatShading /></mesh>
      <mesh position-y={13.6} raycast={noRay}><cylinderGeometry args={[12.1, 12.1, 0.5, 8]} /><meshStandardMaterial color="#8e4128" roughness={1} flatShading /></mesh>
      {[0, 1, 2].map(i => (
        <mesh key={i} position-y={21.4 + i * 1.3} rotation-y={i * 0.18}><boxGeometry args={[8 - i, 0.35, 6 - i * 0.6]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.8} toneMapped={false} /></mesh>
      ))}
    </group>
  );
}

// The meeting notes: a hall roofed with white sails, lit from inside
export function SailHall({ color, blocky }) {
  const shells = [[-6, 15, 0.0], [-1, 12, 0.35], [4, 9, 0.7], [8.5, 6.5, 1]];
  const cells = useMemo(() => {
    if (!blocky) return [];
    const out = [];
    shells.forEach(([x0, H, k]) => {
      for (let y = 4; y <= 4 + H; y += 1.5) {
        const t = (y - 4) / H, half = 5 * (1 - t ** 1.6);
        for (let z = -half; z <= half; z += 1.5) out.push([x0 + t * 3.5 - k, y, z]);
      }
    });
    return out;
  }, [blocky]);
  const podium = blocky
    ? <Voxels cells={Array.from({ length: 16 * 8 }, (_, i) => [-14 + (i % 16) * 2, 1, -7 + Math.floor(i / 16) * 2])} color="#d9cfc0" jitter={0.05} />
    : <mesh position-y={1.6} castShadow receiveShadow><boxGeometry args={[30, 3.2, 16]} /><meshStandardMaterial color="#d8cfc2" roughness={0.7} /></mesh>;
  return (
    <group>
      {podium}
      <mesh position={[0, 3.3, 8.1]} raycast={noRay}><boxGeometry args={[30, 0.25, 0.25]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      {blocky ? <Voxels cells={cells} size={1.5} color="#f4efe6" jitter={0.04} /> : shells.map(([x, H], i) => (
        <group key={i} position={[x, 3.2, 0]}>
          {/* each sail is a thin slice of a sphere, two facing back to back */}
          {[1, -1].map(side => (
            <mesh key={side} rotation={[0, side > 0 ? 0 : Math.PI, 0]} scale={[0.45, H / 7, 1]} castShadow>
              <sphereGeometry args={[7, 24, 12, Math.PI / 2, Math.PI, 0, Math.PI / 2]} />
              <meshStandardMaterial color="#f5f0e8" roughness={0.35} metalness={0.05} side={THREE.DoubleSide} />
            </mesh>
          ))}
        </group>
      ))}
      <pointLight position={[0, 6, 0]} color={color} intensity={120} distance={30} decay={2} />
    </group>
  );
}

// The API file: a steel arch bridge over the water
export function ArchBridge({ color, blocky }) {
  const R = 26;
  const cells = useMemo(() => {
    if (!blocky) return [];
    const out = [];
    for (let a = 0; a <= Math.PI; a += 0.05) { const x = Math.round(Math.cos(a) * R / 1.5) * 1.5, y = Math.round(Math.sin(a) * R * 0.75 / 1.5) * 1.5 + 2; out.push([x, y, -2], [x, y, 2]); }
    for (let x = -33; x <= 33; x += 1.5) out.push([x, 9, -1.5], [x, 9, 0], [x, 9, 1.5]);
    for (const px of [-33, 33]) for (let y = 0; y <= 15; y += 1.5) for (const pz of [-1.5, 1.5]) out.push([px, y, pz]);
    return [...new Map(out.map(c => [c.join(','), c])).values()];
  }, [blocky]);
  if (blocky) return (
    <group>
      <Voxels cells={cells} size={1.5} color="#8f9aa6" jitter={0.06} />
      <Voxels cells={Array.from({ length: 45 }, (_, i) => [-33 + i * 1.5, 10, 0])} size={1} color={color} emissive={color} intensity={2} jitter={0} cast={false} />
    </group>
  );
  return (
    <group>
      {[-2, 2].map(z => (
        <mesh key={z} position={[0, 2, z]} scale={[1, 0.75, 1]} castShadow><torusGeometry args={[R, 0.9, 10, 72, Math.PI]} /><meshStandardMaterial color="#9aa5b1" metalness={0.8} roughness={0.35} /></mesh>
      ))}
      <mesh position-y={9} castShadow receiveShadow><boxGeometry args={[68, 1.2, 6]} /><meshStandardMaterial color="#5d6772" metalness={0.5} roughness={0.5} /></mesh>
      <mesh position={[0, 9.7, 3.05]} raycast={noRay}><boxGeometry args={[68, 0.2, 0.2]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
      {[-14, -7, 7, 14].map(x => {
        const top = 2 + Math.sqrt(R * R - x * x) * 0.75;
        return [-2, 2].map(z => <mesh key={`${x}${z}`} position={[x, (top + 9) / 2, z]} raycast={noRay}><cylinderGeometry args={[0.12, 0.12, top - 9, 6]} /><meshStandardMaterial color="#c3ccd6" metalness={0.8} /></mesh>);
      })}
      {[-34, 34].map(x => <mesh key={x} position={[x, 7.5, 0]} castShadow><boxGeometry args={[4, 15, 7]} /><meshStandardMaterial color="#c9b79c" roughness={0.9} /></mesh>)}
    </group>
  );
}

// ---------- what grows around the city ----------
const REGIONS = {
  west: [-330, -140, -320, 220], east: [140, 330, -320, 220],
  backW: [-140, 0, -330, -100], backE: [0, 140, -330, -100], front: [-140, 140, 90, 240],
};

function Saguaro({ p, s, blocky }) {
  const green = '#4b7a45';
  if (blocky) return <group position={p} scale={s}><Voxels cells={[[0, 1, 0], [0, 3, 0], [0, 5, 0], [0, 7, 0], [2, 4, 0], [2, 6, 0], [-2, 5, 0], [-2, 7, 0]]} color={green} jitter={0.08} /></group>;
  return (
    <group position={p} scale={s}>
      <mesh position-y={4} castShadow><capsuleGeometry args={[0.7, 7, 4, 8]} /><meshStandardMaterial color={green} roughness={0.9} /></mesh>
      <mesh position={[1.4, 4, 0]} rotation-z={-Math.PI / 2} castShadow><capsuleGeometry args={[0.45, 1.4, 4, 6]} /><meshStandardMaterial color={green} roughness={0.9} /></mesh>
      <mesh position={[2.1, 5.6, 0]} castShadow><capsuleGeometry args={[0.45, 2.6, 4, 6]} /><meshStandardMaterial color={green} roughness={0.9} /></mesh>
      <mesh position={[-1.2, 5.4, 0]} rotation-z={Math.PI / 2} castShadow><capsuleGeometry args={[0.4, 1, 4, 6]} /><meshStandardMaterial color={green} roughness={0.9} /></mesh>
      <mesh position={[-1.8, 6.6, 0]} castShadow><capsuleGeometry args={[0.4, 2, 4, 6]} /><meshStandardMaterial color={green} roughness={0.9} /></mesh>
    </group>
  );
}

function Palm({ p, s, r, blocky }) {
  if (blocky) {
    const trunk = Array.from({ length: 6 }, (_, i) => [0, 1 + i * 2, 0]);
    const leaves = [[2, 12, 0], [-2, 12, 0], [0, 12, 2], [0, 12, -2], [4, 11, 0], [-4, 11, 0], [0, 11, 4], [0, 11, -4], [0, 13, 0]];
    return <group position={p} scale={s}><Voxels cells={trunk} color="#8a6a48" /><Voxels cells={leaves} color="#3f7d3a" jitter={0.15} /></group>;
  }
  return (
    <group position={p} scale={s} rotation-y={r * 6}>
      {[0, 1, 2, 3].map(i => <mesh key={i} position={[i * 0.25, 1.6 + i * 3, 0]} rotation-z={-0.08} castShadow><cylinderGeometry args={[0.32 - i * 0.03, 0.4 - i * 0.03, 3.3, 7]} /><meshStandardMaterial color="#8d6c4b" roughness={1} /></mesh>)}
      {[0, 1, 2, 3, 4, 5, 6].map(i => (
        <mesh key={`f${i}`} position={[1, 12.6, 0]} rotation={[0, (i / 7) * Math.PI * 2, 0.9]} castShadow>
          <coneGeometry args={[0.9, 6.5, 4, 1]} /><meshStandardMaterial color="#3e7b3a" roughness={0.8} flatShading />
        </mesh>
      ))}
    </group>
  );
}

function Rock({ p, s, r, blocky }) {
  if (blocky) return <group position={p} scale={s}><Voxels cells={[[0, 1, 0], [2, 1, 0], [0, 1, 2], [0, 3, 0], [2, 3, 2]]} color="#a64f33" jitter={0.12} /></group>;
  return <mesh position={[p[0], p[1] + s * 2, p[2]]} rotation={[r, r * 3, r * 2]} scale={[s * 3, s * 2.2, s * 2.6]} castShadow receiveShadow><dodecahedronGeometry args={[1, 0]} /><meshStandardMaterial color="#a8502f" roughness={1} flatShading /></mesh>;
}

function Mesa({ p, s, r }) {
  return (
    <group position={p} scale={s} rotation-y={r * 6}>
      <mesh position-y={5} castShadow receiveShadow><cylinderGeometry args={[7, 11, 10, 7]} /><meshStandardMaterial color="#a64d31" roughness={1} flatShading /></mesh>
      <mesh position-y={11} castShadow><cylinderGeometry args={[5, 7, 2.4, 7]} /><meshStandardMaterial color="#bb5f3b" roughness={1} flatShading /></mesh>
    </group>
  );
}

function Boat({ p, r, blocky }) {
  if (blocky) return <group position={p} rotation-y={r * 6}><Voxels cells={[[-1.5, 0.5, 0], [0, 0.5, 0], [1.5, 0.5, 0]]} size={1.5} color="#eeeeee" jitter={0} /><Voxels cells={[[0, 2, 0], [0, 3.5, 0], [0.75, 2, 0], [0, 5, 0]]} size={1.5} color="#ffffff" jitter={0.02} /></group>;
  return (
    <group position={p} rotation-y={r * 6}>
      <mesh position-y={0.4} castShadow><boxGeometry args={[5, 0.8, 1.6]} /><meshStandardMaterial color="#f2f2f2" roughness={0.5} /></mesh>
      <mesh position={[0.4, 3.6, 0]} castShadow><coneGeometry args={[1.6, 5.6, 3]} /><meshStandardMaterial color="#ffffff" roughness={0.6} /></mesh>
    </group>
  );
}

function Water({ box, color }) {
  const [x0, x1, z0, z1] = box;
  const mat = useRef();
  useFrame(st => { if (mat.current) mat.current.emissiveIntensity = 0.12 + Math.sin(st.clock.elapsedTime * 0.6) * 0.03; });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, 0.12, (z0 + z1) / 2]} receiveShadow raycast={noRay}>
      <planeGeometry args={[x1 - x0, z1 - z0]} />
      <meshStandardMaterial ref={mat} color={color} emissive={color} emissiveIntensity={0.12} metalness={0.7} roughness={0.12} transparent opacity={0.9} />
    </mesh>
  );
}

function SandPatch({ box, color }) {
  const [x0, x1, z0, z1] = box;
  return (
    <mesh rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, 0.06, (z0 + z1) / 2]} receiveShadow raycast={noRay}>
      <planeGeometry args={[x1 - x0, z1 - z0]} /><meshStandardMaterial color={color} roughness={1} />
    </mesh>
  );
}

// Places props in each region by theme. Positions come from a fixed seed, so the city looks the same every visit.
export function Scenery({ theme, blocky }) {
  const items = useMemo(() => {
    const out = [];
    Object.entries(theme.biomes).forEach(([region, biome], ri) => {
      const [x0, x1, z0, z1] = REGIONS[region], r = rng(ri * 101 + biome.length);
      const n = biome === 'desert' ? 26 : biome === 'park' ? 18 : 10;
      for (let i = 0; i < n; i++) {
        const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), k = r();
        if (Math.abs(x) < 130 && z > -110 && z < 85) continue; // keep the city clear
        if (biome === 'harbour') out.push({ kind: 'boat', p: [x, 0.15, z], r: k });
        else if (biome === 'park') out.push({ kind: 'palm', p: [x, 0, z], s: 0.8 + k * 0.6, r: k });
        else out.push({ kind: k < 0.35 ? 'saguaro' : k < 0.55 ? 'palm' : k < 0.8 ? 'rock' : 'mesa', p: [x, 0, z], s: k < 0.8 ? 0.8 + r() * 0.7 : 1.2 + r() * 1.4, r: r() });
      }
      // a line of palms along every shore
      if (biome === 'harbour') for (let i = 0; i < 7; i++) out.push({ kind: 'palm', p: [x0 + ((i + 0.5) / 7) * (x1 - x0), 0, region === 'east' ? z1 - 6 : z1 + 6], s: 0.9, r: r() });
    });
    return out;
  }, [theme]);
  const ground = theme.ground.mirror ? null : null;
  return (
    <group>
      {ground}
      {Object.entries(theme.biomes).map(([region, biome]) => biome === 'harbour'
        ? <Water key={region} box={REGIONS[region]} color={theme.water} />
        : biome === 'desert' && theme.ground.mirror ? <SandPatch key={region} box={REGIONS[region]} color="#5a3a2c" /> : null)}
      {items.map((it, i) => {
        const P = { saguaro: Saguaro, palm: Palm, rock: Rock, mesa: blocky ? Rock : Mesa, boat: Boat }[it.kind];
        return <P key={i} {...it} blocky={blocky} />;
      })}
    </group>
  );
}
