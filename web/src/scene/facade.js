// The building's skin: stone piers and spandrels with window bays, generated from each floor's footprint.
// Windows double as a health readout: offices with open tickets glow amber, rooms hit by a failure glow coral.
import * as THREE from 'three';

function perpDist(p, a, b) {
  const vx = b[0] - a[0], vz = b[1] - a[1];
  const len = Math.hypot(vx, vz) || 1e-9;
  return Math.abs(vx * (a[1] - p[1]) - vz * (a[0] - p[0])) / len;
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  let idx = 0, max = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = perpDist(pts[i], pts[0], pts.at(-1)); if (d > max) { max = d; idx = i; } }
  if (max <= eps) return [pts[0], pts.at(-1)];
  return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
}
export function simplifyLoop(poly, eps = 0.6) {
  let far = 0, fd = 0;
  for (let i = 1; i < poly.length; i++) { const d = Math.hypot(poly[i][0] - poly[0][0], poly[i][1] - poly[0][1]); if (d > fd) { fd = d; far = i; } }
  const a = rdp(poly.slice(0, far + 1), eps), b = rdp(poly.slice(far).concat([poly[0]]), eps);
  // snap near-axis edges to the axis: old masonry buildings are orthogonal
  const out = a.slice(0, -1).concat(b.slice(0, -1));
  return out.filter((p, i) => Math.hypot(p[0] - out[(i + 1) % out.length][0], p[1] - out[(i + 1) % out.length][1]) > 0.3);
}

export function signedArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

// Vertical walls along the outline, unit height (scale y), with (perimeter meters, 0..1 height) in `fuv`.
export function facadeGeometry(footprint) {
  const poly = simplifyLoop(footprint, 1.1);
  const sign = Math.sign(signedArea(poly)) || 1;
  const pos = [], nor = [], fuv = [], idx = [];
  let run = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) continue;
    // outward normal in XZ (y-down plan coordinates flip the usual sense)
    const nx = (sign * (z1 - z0)) / len, nz = (-sign * (x1 - x0)) / len;
    const o = pos.length / 3;
    pos.push(x0, 0, z0, x1, 0, z1, x1, 1, z1, x0, 1, z0);
    for (let k = 0; k < 4; k++) nor.push(nx, 0, nz);
    // whole bays per edge, centred, so windows line up floor to floor; short returns are solid piers
    const bays = len < 1.4 ? 0 : Math.max(1, Math.round(len / 1.62));
    const u0 = run, u1 = bays ? run + bays : run + 0.0001;
    fuv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    run += bays + 1; // the +1 leaves a solid pier at each corner
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('fuv', new THREE.Float32BufferAttribute(fuv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.userData.outline = poly;
  return g;
}

// MeshStandardMaterial with a procedural facade painted in.
export function facadeMaterial({ level, heat = 0, fault = 0 }) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0.05, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.userData.uniforms = {
    uLevel: { value: level }, uHeat: { value: heat }, uFault: { value: fault }, uTime: { value: 0 }, uFade: { value: 1 }, uCut: { value: 1 },
  };
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, m.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 fuv;\nvarying vec2 vF;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvF = fuv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vF;
        uniform float uLevel, uHeat, uFault, uTime, uFade, uCut;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float winMask, litMask, cell;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (vF.y > uCut) discard;
        float bay = 1.0;
        cell = floor(vF.x / bay);
        float fx = fract(vF.x / bay);
        float pier = step(0.5, fract(cell / 4.0)) * 0.0;
        float mull = step(0.11, fx) * step(fx, 0.89);
        float midMull = 1.0 - step(0.485, fx) * step(fx, 0.515);
        winMask = mull * midMull * step(0.27, vF.y) * step(vF.y, 0.84);
        float transom = step(0.66, vF.y) * step(vF.y, 0.68);
        winMask *= 1.0 - transom;
        // stone: warm terracotta with a soft course line every floor
        vec3 stone = vec3(0.80, 0.76, 0.69) * (0.92 + 0.08 * h21(vec2(cell, uLevel)));
        stone *= 1.0 - 0.25 * step(vF.y, 0.04) - 0.12 * step(0.94, vF.y);
        vec3 glass = mix(vec3(0.025, 0.04, 0.06), vec3(0.10, 0.15, 0.22), vF.y);
        diffuseColor.rgb = mix(stone, glass, winMask);
        diffuseColor.a *= mix(1.0, 0.62, winMask) * uFade;
        float r = h21(vec2(cell, uLevel * 7.0));
        litMask = winMask * step(0.52, r);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float isFault = winMask * step(r, uFault);
        float isHot = winMask * step(r, uHeat) * (1.0 - isFault);
        vec3 warm = vec3(1.0, 0.86, 0.66) * (0.5 + 0.5 * h21(vec2(cell, uLevel * 3.0)));
        totalEmissiveRadiance += litMask * (1.0 - isHot) * (1.0 - isFault) * warm * 0.45;
        totalEmissiveRadiance += isHot * vec3(1.0, 0.55, 0.08) * 1.1;
        float pulse = 0.7 + 0.3 * sin(uTime * 3.0 + cell * 0.7);
        totalEmissiveRadiance += isFault * pulse * vec3(1.0, 0.16, 0.10) * 1.5;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.02, 0.0), isFault * 0.6);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.08, winMask);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.6, winMask);');
  };
  return m;
}
