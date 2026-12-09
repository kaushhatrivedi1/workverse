// Realistic office workers: Microsoft Rocketbox avatars (MIT licence) in business clothes, with
// motion-captured walk and seated-at-desk clips from the same library. Files live in public/models/people.
// The FBX files point at the original .tga textures; we ship web-sized .jpg/.png copies and remap names.
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export const AVATARS = [
  { id: 'Business_Male_01', sex: 'm' },
  { id: 'Business_Female_01', sex: 'f' },
  { id: 'Business_Male_02', sex: 'm' },
  { id: 'Business_Female_02', sex: 'f' },
  { id: 'Business_Male_04', sex: 'm' },
  { id: 'Business_Female_03', sex: 'f' },
];
const BASE = 'models/people/';

const manager = new THREE.LoadingManager();
manager.setURLModifier(url => {
  if (!/\.tga$/i.test(url)) return url;
  const name = url.split(/[\\/]/).pop().replace(/\.tga$/i, '');
  const dir = url.slice(0, url.lastIndexOf('/') + 1);
  return dir + name + (/opacity/i.test(name) ? '.png' : '.jpg');
});
const progress = { loaded: 0, total: 0 };
manager.onProgress = (_, loaded, total) => { progress.loaded = loaded; progress.total = total; };
const settled = () => new Promise(res => { const tick = () => (progress.loaded >= progress.total ? res() : setTimeout(tick, 60)); tick(); });
const loader = new FBXLoader(manager);
const load = url => new Promise((res, rej) => loader.load(url, res, undefined, rej));

let library;
// Loads every avatar and clip once; resolves to { avatars: [{id, sex, model, height}], clips }.
export function loadHumans() {
  library ??= (async () => {
    const [avatars, clips] = await Promise.all([
      Promise.all(AVATARS.map(async a => {
        const model = await load(`${BASE}${a.id}/${a.id}.fbx`);
        await settled(); // textures finish loading after the FBX itself; we need their URLs below
        // the FBX files carry their own ambient lights; drop them or every avatar brightens the scene
        const junk = [];
        model.traverse(o => { if (o.isLight || o.isCamera) junk.push(o); });
        junk.forEach(o => o.parent.remove(o));
        model.traverse(o => {
          if (!o.isMesh) return;
          o.frustumCulled = false;
          o.castShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const src = m => m.map?.image?.src ?? m.map?.source?.data?.src ?? '';
          const isMask = m => /opacity/i.test(src(m)) || /opacity/i.test(m.map?.name ?? '');
          const head = mats.find(m => /head_color/i.test(src(m)))?.map ?? mats.find(m => !isMask(m))?.map ?? null;
          o.material = mats.map(m => {
            // FBX Phong -> PBR with the photographed colour maps. Hair, lashes and glasses are cards whose
            // texture is an opacity mask: colour them from the head map and cut them out with the mask.
            if (isMask(m)) {
              return new THREE.MeshStandardMaterial({ map: head, alphaMap: m.map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7 });
            }
            const std = new THREE.MeshStandardMaterial({ map: m.map ?? null, color: m.map ? '#ffffff' : m.color, roughness: 0.78, metalness: 0 });
            if (std.map) std.map.colorSpace = THREE.SRGBColorSpace;
            return std;
          });
          if (o.material.length === 1) o.material = o.material[0];
        });
        const box = new THREE.Box3().setFromObject(model);
        return { ...a, model, height: box.max.y - box.min.y, minY: box.min.y };
      })),
      Promise.all(['m_walk_neutral', 'f_walk_neutral', 'm_sit_table_breathe_01', 'f_sit_table_breathe_01'].map(async n => {
        const f = await load(`${BASE}anim/${n}.fbx`);
        const clip = f.animations[0];
        // walk clips carry root motion; keep the bob but drop travel, since we move people ourselves
        if (/walk/.test(n)) {
          for (const t of clip.tracks) {
            if (/Bip01\.position$/.test(t.name) || /^Bip01\.position/.test(t.name)) {
              const v = t.values, x0 = v[0], z0 = v[2];
              for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
            }
          }
        }
        return [n, clip];
      })),
    ]);
    return { avatars, clips: Object.fromEntries(clips) };
  })();
  return library;
}

// A fresh, independently animated copy of an avatar, scaled to `height` metres with feet at y=0.
export function makeHuman(avatar, height) {
  const obj = cloneSkinned(avatar.model);
  const s = height / avatar.height;
  const g = new THREE.Group();
  obj.scale.multiplyScalar(s);
  obj.position.y = -avatar.minY * s;
  g.add(obj);
  g.userData.mixer = new THREE.AnimationMixer(obj);
  return g;
}
