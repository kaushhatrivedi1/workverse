// Procedural PBR materials for interiors. Everything is drawn on canvases at load, so there are no
// texture downloads (keeps the Forge bundle self-contained and CSP-safe) and nothing to license.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function canvasTex(size, draw, { repeat = 1, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// light oak: long grain lines with slow colour drift
function wood(ctx, n) {
  const r = rng(7);
  ctx.fillStyle = '#b8895a';
  ctx.fillRect(0, 0, n, n);
  for (let y = 0; y < n; y++) {
    const v = Math.sin(y * 0.09 + Math.sin(y * 0.013) * 6) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(${90 + v * 40},${58 + v * 26},${30 + v * 14},${0.12 + r() * 0.12})`;
    ctx.fillRect(0, y, n, 1);
  }
  for (let i = 0; i < 260; i++) {
    const y = r() * n, len = 40 + r() * 200, x = r() * n;
    ctx.strokeStyle = `rgba(70,42,20,${0.08 + r() * 0.18})`;
    ctx.lineWidth = 0.6 + r();
    ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + len / 3, y + r() * 3 - 1.5, x + (2 * len) / 3, y + r() * 3 - 1.5, x + len, y); ctx.stroke();
  }
}
// commercial carpet tile: speckled loop pile in 50 cm squares, alternate tiles turned
function carpet(ctx, n) {
  const r = rng(11);
  ctx.fillStyle = '#4a5260';
  ctx.fillRect(0, 0, n, n);
  const img = ctx.getImageData(0, 0, n, n), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (r() - 0.5) * 38;
    d[i] += k; d[i + 1] += k; d[i + 2] += k * 1.1;
  }
  ctx.putImageData(img, 0, 0);
  const q = n / 2;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = (i + j) % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(i * q, j * q, q, q);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0, 0, q, q); ctx.strokeRect(q, q, q, q);
}
// polished terrazzo for halls and lobbies
function terrazzo(ctx, n) {
  const r = rng(19);
  ctx.fillStyle = '#d8d2c6';
  ctx.fillRect(0, 0, n, n);
  const chips = ['#8f8576', '#b9ae9c', '#6f6a62', '#e9e4da', '#a4876a'];
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = chips[Math.floor(r() * chips.length)];
    const s = 1 + r() * 4;
    ctx.beginPath(); ctx.ellipse(r() * n, r() * n, s, s * (0.5 + r() * 0.5), r() * 3, 0, 7); ctx.fill();
  }
}
// grey sheet vinyl for back-of-house rooms and corridors
function vinyl(ctx, n) {
  const r = rng(23);
  ctx.fillStyle = '#7d848c';
  ctx.fillRect(0, 0, n, n);
  for (let i = 0; i < 1800; i++) { ctx.fillStyle = `rgba(255,255,255,${r() * 0.12})`; ctx.fillRect(r() * n, r() * n, 2, 2); }
}
// fabric weave
function fabric(ctx, n) {
  const r = rng(29);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, n, n);
  for (let y = 0; y < n; y += 2) { ctx.fillStyle = `rgba(0,0,0,${0.06 + r() * 0.06})`; ctx.fillRect(0, y, n, 1); }
  for (let x = 0; x < n; x += 2) { ctx.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.04})`; ctx.fillRect(x, 0, 1, n); }
}
// what's on the monitors: a plausible work app, or an "offline" state for rooms hit by a failure
function screen(fault) {
  return (ctx, n) => {
    const h = n * 0.58;
    ctx.fillStyle = fault ? '#1a0606' : '#0d1620';
    ctx.fillRect(0, 0, n, n);
    if (fault) {
      ctx.fillStyle = '#ff5b4a';
      ctx.fillRect(n * 0.1, h * 0.4, n * 0.8, h * 0.2);
      ctx.fillStyle = '#1a0606';
      ctx.font = `bold ${h * 0.12}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('NO CONNECTION', n / 2, h * 0.54);
      return;
    }
    ctx.fillStyle = '#16324a'; ctx.fillRect(0, 0, n * 0.2, h);
    ctx.fillStyle = '#e8f1f8'; ctx.fillRect(n * 0.24, h * 0.06, n * 0.72, h * 0.9);
    const r = rng(31);
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i % 4 === 0 ? '#3b82c4' : '#b9c6d2';
      ctx.fillRect(n * 0.28, h * (0.12 + i * 0.09), n * (0.2 + r() * 0.45), h * 0.035);
    }
    for (let i = 0; i < 5; i++) { ctx.fillStyle = '#5c8fbd'; ctx.fillRect(n * 0.03, h * (0.1 + i * 0.12), n * 0.14, h * 0.05); }
  };
}
// a soft warm pool of light under each ceiling fitting
function glow(ctx, n) {
  const g = ctx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, 'rgba(255,236,205,0.9)');
  g.addColorStop(0.35, 'rgba(255,226,186,0.35)');
  g.addColorStop(1, 'rgba(255,220,180,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
}

// abstract print for the walls: soft colour fields, the kind of art offices actually hang
function print(ctx, n) {
  const r = rng(41);
  const bg = ['#e9e1d3', '#dfe6e8', '#efe6dc'][Math.floor(r() * 3)];
  ctx.fillStyle = bg; ctx.fillRect(0, 0, n, n);
  const cs = ['#c4673f', '#2f5d7c', '#d9b25f', '#6f8f6a', '#9a3d4f', '#3c3f46'];
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = cs[Math.floor(r() * cs.length)];
    ctx.globalAlpha = 0.65 + r() * 0.35;
    const x = r() * n * 0.8, y = r() * n * 0.8, w = n * (0.15 + r() * 0.4), h = n * (0.1 + r() * 0.35);
    if (r() > 0.5) ctx.fillRect(x, y, w, h); else { ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}
// whiteboard with a meeting's leftovers
function board(ctx, n) {
  ctx.fillStyle = '#f7f8f8'; ctx.fillRect(0, 0, n, n);
  ctx.strokeStyle = '#2f6fb3'; ctx.lineWidth = 3;
  ctx.strokeRect(n * 0.08, n * 0.2, n * 0.25, n * 0.18);
  ctx.strokeRect(n * 0.45, n * 0.2, n * 0.25, n * 0.18);
  ctx.beginPath(); ctx.moveTo(n * 0.33, n * 0.29); ctx.lineTo(n * 0.45, n * 0.29); ctx.stroke();
  ctx.strokeStyle = '#c23b3b';
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(n * 0.1, n * (0.55 + i * 0.09)); ctx.lineTo(n * (0.4 + (i % 2) * 0.2), n * (0.55 + i * 0.09)); ctx.stroke(); }
}
// woven rug
function rug(ctx, n) {
  const r = rng(47);
  ctx.fillStyle = '#8a7a66'; ctx.fillRect(0, 0, n, n);
  ctx.strokeStyle = '#c8b89c'; ctx.lineWidth = n * 0.03;
  ctx.strokeRect(n * 0.06, n * 0.06, n * 0.88, n * 0.88);
  for (let i = 0; i < 4000; i++) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.08})`; ctx.fillRect(r() * n, r() * n, 2, 2); }
}

let cache;
export function interiorMaterials() {
  if (cache) return cache;
  const fab = canvasTex(256, fabric, { repeat: 2 });
  const mk = (o) => new THREE.MeshStandardMaterial(o);
  cache = {
    floors: {
      office: mk({ map: canvasTex(512, carpet), roughness: 0.96 }),
      hall: mk({ map: canvasTex(512, terrazzo), roughness: 0.22, metalness: 0.0, envMapIntensity: 0.9 }),
      corridor: mk({ map: canvasTex(512, terrazzo), roughness: 0.3, color: '#cfc9be' }),
      service: mk({ map: canvasTex(256, vinyl), roughness: 0.6 }),
    },
    wood: mk({ map: canvasTex(512, wood), roughness: 0.48 }),
    white: mk({ color: '#eeeeea', roughness: 0.42, metalness: 0.15 }),
    steel: mk({ color: '#9aa2ab', roughness: 0.28, metalness: 0.9 }),
    black: mk({ color: '#1d2024', roughness: 0.45, metalness: 0.5 }),
    chair: mk({ color: '#2d3238', map: fab, roughness: 0.92 }),
    sofa: mk({ color: '#7a8f8c', map: fab, roughness: 0.95 }),
    ceramic: mk({ color: '#f1efe9', roughness: 0.3 }),
    leaf: mk({ color: '#3f7d3a', roughness: 0.75, flatShading: true }),
    leaf2: mk({ color: '#5a9a45', roughness: 0.75, flatShading: true }),
    cardboard: mk({ color: '#b48c5e', roughness: 0.9 }),
    keys: mk({ color: '#d6d9dc', roughness: 0.6 }),
    screenOk: new THREE.MeshBasicMaterial({ map: canvasTex(256, screen(false)), toneMapped: false }),
    screenBad: new THREE.MeshBasicMaterial({ map: canvasTex(256, screen(true)), toneMapped: false }),
    glow: new THREE.MeshBasicMaterial({ map: canvasTex(128, glow), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, toneMapped: false }),
    tint: mk({ color: '#ffffff', roughness: 0.8 }),
    canvas: mk({ map: canvasTex(256, print), roughness: 0.8 }),
    board: mk({ map: canvasTex(256, board), roughness: 0.25 }),
    rug: mk({ map: canvasTex(256, rug), roughness: 1 }),
    plaster: mk({ color: '#e7e3db', roughness: 0.92 }),
    cap: mk({ color: '#2c3138', roughness: 0.8 }),
    // modern office fit-out: glass partitions in thin anodised frames
    glass: new THREE.MeshStandardMaterial({ color: '#d8eef2', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.5 }),
    frame: mk({ color: '#b8bdc2', roughness: 0.35, metalness: 0.7 }),
  };
  return cache;
}
