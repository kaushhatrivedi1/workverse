// Quiet surrounding blocks: dark massing with sparse lit windows so the tower reads in context
// without competing with it. Deterministic, so the skyline is the same on every load.
import { useMemo } from 'react';
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const cityMat = () => {
  const m = new THREE.MeshStandardMaterial({ color: '#121c28', roughness: 0.85, metalness: 0.1 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW; varying vec3 vN;
        float hh(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (abs(vN.y) < 0.5) {
          float u = (abs(vN.x) > 0.5 ? vW.z : vW.x) / 2.2;
          vec2 c = vec2(floor(u), floor(vW.y / 3.6));
          vec2 f = vec2(fract(u), fract(vW.y / 3.6));
          float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.3, f.y) * step(f.y, 0.8);
          float lit = step(0.86, hh(c + floor(vW.xz / 40.0)));
          totalEmissiveRadiance += win * lit * vec3(1.0, 0.8, 0.55) * 0.35;
          diffuseColor.rgb *= 1.0 - 0.35 * win;
        }`);
  };
  return m;
};

export default function City({ footprint }) {
  const { mesh, roads } = useMemo(() => {
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const [x, z] of footprint) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    const pad = 14, road = 18;
    const r = rng(1912);
    const boxes = [];
    // a 7x7 grid of blocks centred on the tower's block; the centre block holds only the tower
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const half = Math.max(maxX - minX, maxZ - minZ) / 2 + pad;
    const block = half * 2, pitch = block + road;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      if (!i && !j) continue;
      const bx = cx + i * pitch, bz = cz + j * pitch;
      const dist = Math.hypot(i, j);
      // two to four lots per block
      const lots = 2 + Math.floor(r() * 3);
      for (let k = 0; k < lots; k++) {
        const w = block / lots - 2;
        const d = block * (0.55 + r() * 0.45);
        // low around the tower so it stays the subject; taller toward the back of the skyline (−x, −z)
        const back = Math.max(0, -(i + j)) / 6;
        const h = dist < 1.5 ? 8 + r() * 14 : (12 + r() ** 2 * 40) * (0.7 + back * 1.6);
        const x = bx - block / 2 + (k + 0.5) * (block / lots);
        const z = bz + (r() - 0.5) * (block - d);
        boxes.push([x, h / 2 - 0.7, z, w, h, d]);
      }
    }
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const m = new THREE.InstancedMesh(geo, cityMat(), boxes.length);
    const o = new THREE.Object3D();
    boxes.forEach(([x, y, z, w, h, d], n) => { o.position.set(x, y, z); o.scale.set(w, h, d); o.updateMatrix(); m.setMatrixAt(n, o.matrix); });
    m.instanceMatrix.needsUpdate = true;
    m.raycast = () => null;
    return { mesh: m, roads: { cx, cz, half, road } };
  }, [footprint]);

  const { cx, cz, half, road } = roads;
  return (
    <group>
      <primitive object={mesh} />
      {/* the tower's own block: a pale sidewalk plinth with a street ring */}
      <mesh rotation-x={-Math.PI / 2} position={[cx, -0.62, cz]} raycast={() => null}>
        <planeGeometry args={[half * 2, half * 2]} />
        <meshStandardMaterial color="#1a2633" roughness={0.9} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[cx, -0.6, cz]} raycast={() => null}>
        <ringGeometry args={[half + road * 0.45, half + road * 0.5, 4, 1, Math.PI / 4]} />
        <meshBasicMaterial color="#3a4c5e" transparent opacity={0.5} />
      </mesh>
    </group>
  );
}
