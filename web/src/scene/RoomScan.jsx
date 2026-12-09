// A phone scan of a real room (Apple RoomPlan USDZ, Polycam / 3D Scanner App GLB, OBJ, PLY)
// dropped into its room on the floor plan. Scans are in meters and Y-up, so they usually fit as-is;
// if not, they are scaled to the room's footprint.
import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { USDLoader } from 'three/examples/jsm/loaders/USDLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';

const cache = new Map();

export function loadScan(scan) {
  const key = scan.url;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    switch (scan.format) {
      case 'glb': case 'gltf': return (await new GLTFLoader().loadAsync(scan.url)).scene;
      case 'usdz': return new USDLoader().loadAsync(scan.url);
      case 'obj': {
        const g = await new OBJLoader().loadAsync(scan.url);
        g.traverse(o => { if (o.isMesh && !o.material?.map) o.material = new THREE.MeshStandardMaterial({ color: '#c9d4de', roughness: 0.8 }); });
        return g;
      }
      case 'ply': {
        const geo = await new PLYLoader().loadAsync(scan.url);
        geo.computeVertexNormals();
        const colors = !!geo.attributes.color;
        return geo.index
          ? new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: colors, color: colors ? '#fff' : '#c9d4de', roughness: 0.9 }))
          : new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.02, vertexColors: colors, color: colors ? '#fff' : '#c9d4de' }));
      }
      default: throw new Error(`Unsupported scan ${scan.format}`);
    }
  })();
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

export function fitInfo(model, room) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const xs = room.polygon.map(p => p[0]), zs = room.polygon.map(p => p[1]);
  const roomDiag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  const modelDiag = Math.hypot(size.x, size.z) || 1;
  const ratio = modelDiag / roomDiag;
  // a real-scale scan of this room is within ~0.4x-2.5x of its footprint; otherwise scale it in
  const auto = ratio > 0.4 && ratio < 2.5 ? 1 : (roomDiag * 0.9) / modelDiag;
  return { box, size, auto, realScale: auto === 1 };
}

export default function RoomScan({ scan, room, opacity = 1 }) {
  const [model, setModel] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let live = true;
    loadScan(scan).then(m => live && setModel(m)).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [scan.url]);

  const placed = useMemo(() => {
    if (!model) return null;
    const inner = model.clone(true);
    const { box, auto } = fitInfo(inner, room);
    const c = box.getCenter(new THREE.Vector3());
    inner.position.set(-c.x, -box.min.y, -c.z);
    inner.traverse(o => { if (o.isMesh) { o.castShadow = false; o.raycast = () => null; } });
    const outer = new THREE.Group();
    outer.add(inner);
    outer.scale.setScalar(scan.scale ?? auto);
    outer.rotation.y = scan.rotationY ?? 0;
    outer.position.set(room.centroid[0] + (scan.offset?.[0] ?? 0), 0.42, room.centroid[1] + (scan.offset?.[1] ?? 0));
    return outer;
  }, [model, room, scan.scale, scan.rotationY, scan.offset?.[0], scan.offset?.[1]]);

  useEffect(() => {
    placed?.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.transparent = opacity < 1; m.opacity = opacity; }); } });
  }, [placed, opacity]);

  if (error) console.warn('scan failed', error);
  return placed ? <primitive object={placed} /> : null;
}
