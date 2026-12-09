import * as THREE from 'three';
import { planSrc } from '../api.js';

// Shape in the XZ plane: we build in XY with y = -z, then rotate -90° about X.
export function shapeOf(poly) {
  const s = new THREE.Shape();
  poly.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  s.closePath();
  return s;
}

export function flatGeometry(poly) {
  const g = new THREE.ShapeGeometry(shapeOf(poly));
  g.rotateX(-Math.PI / 2);
  return g;
}

export function slabGeometry(poly, depth = 0.3) {
  const g = new THREE.ExtrudeGeometry(shapeOf(poly), { depth, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); // extrudes along +y after rotation
  return g;
}

// UVs that place the source plan image under the floor: world meters -> plan pixels.
export function planUVs(geometry, plan) {
  const pos = geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const px = (x - plan.offset[0]) / plan.metersPerPx + plan.origin[0];
    const py = (z - plan.offset[1]) / plan.metersPerPx + plan.origin[1];
    uv[i * 2] = px / plan.width;
    uv[i * 2 + 1] = 1 - py / plan.height;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

// All wall rectangles of a plan as one unit-height mesh (scale y to raise walls).
export function wallGeometry(rects) {
  const n = rects.length;
  const pos = new Float32Array(n * 20 * 3), nor = new Float32Array(n * 20 * 3), idx = new Uint32Array(n * 30);
  let v = 0, k = 0;
  const quad = (a, b, c, d, nx, ny, nz) => {
    for (const p of [a, b, c, d]) { pos.set(p, v * 3); nor.set([nx, ny, nz], v * 3); v++; }
    const o = v - 4;
    idx.set([o, o + 1, o + 2, o, o + 2, o + 3], k); k += 6;
  };
  for (const [x, z, w, d] of rects) {
    const x1 = x + w, z1 = z + d;
    quad([x, 1, z], [x, 1, z1], [x1, 1, z1], [x1, 1, z], 0, 1, 0);
    quad([x, 0, z], [x, 1, z], [x1, 1, z], [x1, 0, z], 0, 0, -1);
    quad([x1, 0, z1], [x1, 1, z1], [x, 1, z1], [x, 0, z1], 0, 0, 1);
    quad([x, 0, z1], [x, 1, z1], [x, 1, z], [x, 0, z], -1, 0, 0);
    quad([x1, 0, z], [x1, 1, z], [x1, 1, z1], [x1, 0, z1], 1, 0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// The scanned drawing turned into glowing linework on a transparent background.
const texCache = new Map();
export function blueprintTexture(url, color = [143, 211, 255]) {
  if (texCache.has(url)) return texCache.get(url);
  const tex = new THREE.CanvasTexture(document.createElement('canvas'));
  texCache.set(url, tex);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    const scale = Math.min(2, 2048 / Math.max(img.width, img.height));
    c.width = img.width * scale; c.height = img.height * scale;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) {
      const l = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2];
      const a = Math.max(0, Math.min(1, (215 - l) / 140)) * (d.data[i + 3] / 255);
      d.data[i] = color[0]; d.data[i + 1] = color[1]; d.data[i + 2] = color[2]; d.data[i + 3] = a * 255;
    }
    ctx.putImageData(d, 0, 0);
    tex.image = c;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
  };
  planSrc(url).then(src => { if (src) img.src = src; });
  return tex;
}

export function polygonCentroid(poly) {
  let x = 0, z = 0;
  for (const p of poly) { x += p[0]; z += p[1]; }
  return [x / poly.length, z / poly.length];
}

// Clean walls traced along room outlines (and a thicker shell along the footprint).
export function outlineWallGeometry(rooms, footprint, thin = 0.18, thick = 0.45) {
  const segs = [];
  for (const r of rooms) for (let i = 0; i < r.polygon.length; i++) segs.push([r.polygon[i], r.polygon[(i + 1) % r.polygon.length], thin]);
  for (let i = 0; i < footprint.length; i++) segs.push([footprint[i], footprint[(i + 1) % footprint.length], thick]);
  const pos = [], nor = [], tops = [], sides = [];
  let idx = sides;
  const quad = (a, b, c, d, n) => { const o = pos.length / 3; for (const p of [a, b, c, d]) { pos.push(...p); nor.push(...n); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (const [[x0, z0], [x1, z1], t] of segs) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.15) continue;
    const dx = (x1 - x0) / len, dz = (z1 - z0) / len, nx = -dz * t / 2, nz = dx * t / 2;
    const A = [x0 + nx, z0 + nz], B = [x1 + nx, z1 + nz], C = [x1 - nx, z1 - nz], D = [x0 - nx, z0 - nz];
    const v = (p, y) => [p[0], y, p[1]];
    idx = tops; quad(v(A, 1), v(B, 1), v(C, 1), v(D, 1), [0, 1, 0]); idx = sides;
    quad(v(A, 0), v(B, 0), v(B, 1), v(A, 1), [-dz, 0, dx]);
    quad(v(C, 0), v(D, 0), v(D, 1), v(C, 1), [dz, 0, -dx]);
    quad(v(B, 0), v(C, 0), v(C, 1), v(B, 1), [dx, 0, dz]);
    quad(v(D, 0), v(A, 0), v(A, 1), v(D, 1), [-dx, 0, -dz]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  // group 0: the cut tops (drawn dark, like a section), group 1: the wall faces
  g.setIndex([...tops, ...sides]);
  g.addGroup(0, tops.length, 0);
  g.addGroup(tops.length, sides.length, 1);
  g.computeBoundingSphere();
  return g;
}
