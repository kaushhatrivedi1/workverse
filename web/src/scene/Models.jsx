// Photo-scanned furniture from Poly Haven (CC0), shipped as compact GLBs in public/models/furniture.
// Each model is drawn as InstancedMeshes (one per sub-mesh), so a floor full of plants is a few draw calls.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

export const MODELS = {
  plant: 'models/furniture/potted_plant_02.glb',
  desk: 'models/furniture/metal_office_desk.glb',
  cabinet: 'models/furniture/modern_wooden_cabinet.glb',
  sofa: 'models/furniture/Sofa_01.glb',
  armchair: 'models/furniture/modern_arm_chair_01.glb',
  coffee: 'models/furniture/coffee_table_round_01.glb',
  clock: 'models/furniture/wall_clock.glb',
};

// Flatten a glTF scene into [geometry, material] parts with transforms baked in, sitting on y=0 and
// centred in x/z. Poly Haven models are modelled at real-world scale, so no resizing is needed.
function parts(scene) {
  scene.updateMatrixWorld(true);
  const out = [];
  const box = new THREE.Box3();
  scene.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    g.computeBoundingBox();
    box.union(g.boundingBox);
    out.push([g, o.material]);
  });
  const c = box.getCenter(new THREE.Vector3());
  for (const [g] of out) g.translate(-c.x, -box.min.y, -c.z);
  return { parts: out, size: box.getSize(new THREE.Vector3()) };
}

function Instanced({ geometry, material, items, y, scale }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    items.forEach(([x, z, rot, s = 1], i) => {
      o.position.set(x, y, z); o.rotation.set(0, rot, 0); o.scale.setScalar(s * scale); o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items, y, scale]);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow receiveShadow raycast={() => null} />;
}

// items: [x, z, rotation, scale?]; `turn` corrects the model's own facing so +z faces into the room.
export function ModelSet({ kind, items, y = 0, turn = 0, scale = 1 }) {
  const { scene } = useGLTF(MODELS[kind]);
  const p = useMemo(() => parts(scene), [scene]);
  const placed = useMemo(() => items.map(([x, z, r, s]) => [x, z, r + turn, s]), [items, turn]);
  if (!items.length) return null;
  return p.parts.map(([g, m], i) => <Instanced key={i} geometry={g} material={m} items={placed} y={y} scale={scale} />);
}

export function preloadModels() { for (const k of ['plant', 'cabinet', 'sofa', 'coffee']) useGLTF.preload(MODELS[k]); }
