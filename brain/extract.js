// Floor plan extraction: raster image -> walls, rooms and footprint.
// Pure JS so it runs the same in the browser (on an upload) and in Node (tests, seeding).
// Input: { width, height, gray } where gray is a Uint8Array of 0..255 luminance.

export function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

// Label connected components of mask==value. Returns { labels, comps:[{id,area,minX,minY,maxX,maxY,sx,sy}] }
export function label(mask, w, h, value = 1, conn8 = false) {
  const labels = new Int32Array(w * h).fill(-1);
  const comps = [];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (mask[start] !== value || labels[start] !== -1) continue;
    const id = comps.length;
    const c = { id, area: 0, minX: w, minY: h, maxX: 0, maxY: 0, sx: 0, sy: 0 };
    let sp = 0;
    stack[sp++] = start;
    labels[start] = id;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p / w) | 0;
      c.area++; c.sx += x; c.sy += y;
      if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        if (!conn8 && dx && dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (mask[q] === value && labels[q] === -1) { labels[q] = id; stack[sp++] = q; }
      }
    }
    comps.push(c);
  }
  return { labels, comps };
}

export function dilate(mask, w, h, r) {
  if (r <= 0) return mask.slice();
  // separable square dilation
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let run = -1e9;
    for (let x = 0; x < w; x++) { if (mask[y * w + x]) run = x; if (x - run <= r) tmp[y * w + x] = 1; }
    run = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (mask[y * w + x]) run = x; if (run - x <= r) tmp[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let run = -1e9;
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) run = y; if (y - run <= r) out[y * w + x] = 1; }
    run = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) run = y; if (run - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

export function erode(mask, w, h, r) {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
  const d = dilate(inv, w, h, r);
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

// Trace the pixel-edge boundary of the component `id` in labels, keeping the inside on the right.
export function traceCrack(labels, w, h, id, startX, startY) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === id;
  let vx = startX, vy = startY, dx = 1, dy = 0;
  const pts = [[vx, vy]];
  const maxSteps = 4 * w * h;
  for (let i = 0; i < maxSteps; i++) {
    const lx = dy, ly = -dx;
    const aL = inside(Math.floor(vx + 0.5 * (dx + lx)), Math.floor(vy + 0.5 * (dy + ly)));
    const aR = inside(Math.floor(vx + 0.5 * (dx - lx)), Math.floor(vy + 0.5 * (dy - ly)));
    let ndx = dx, ndy = dy;
    if (aL) { ndx = lx; ndy = ly; } else if (!aR) { ndx = -lx; ndy = -ly; }
    if (ndx !== dx || ndy !== dy) pts.push([vx, vy]);
    dx = ndx; dy = ndy;
    vx += dx; vy += dy;
    if (vx === startX && vy === startY) break;
  }
  // first point duplicated at index 0 and maybe 1
  const out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p); }
  return out;
}

function perpDist(p, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const len = Math.hypot(vx, vy) || 1e-9;
  return Math.abs(vx * (a[1] - p[1]) - vy * (a[0] - p[0])) / len;
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  let idx = 0, max = 0;
  for (let i = 1; i < pts.length - 1; i++) { const d = perpDist(pts[i], pts[0], pts[pts.length - 1]); if (d > max) { max = d; idx = i; } }
  if (max <= eps) return [pts[0], pts[pts.length - 1]];
  return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
}
export function simplifyClosed(pts, eps) {
  if (pts.length < 4) return pts;
  // split at the point farthest from the first so RDP has two open chains
  let far = 0, fd = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
  const a = rdp(pts.slice(0, far + 1), eps);
  const b = rdp(pts.slice(far).concat([pts[0]]), eps);
  return a.slice(0, -1).concat(b.slice(0, -1));
}

export function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

// Decompose a binary mask into axis-aligned rectangles (greedy run merging), at `cell` px per grid cell.
export function rectangles(mask, w, h, cell = 2) {
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const g = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) g[((y / cell) | 0) * gw + ((x / cell) | 0)] = 1;
  const open = new Map(); // key "x0,x1" -> rect
  const rects = [];
  for (let y = 0; y <= gh; y++) {
    const runs = new Set();
    if (y < gh) {
      let x = 0;
      while (x < gw) {
        if (!g[y * gw + x]) { x++; continue; }
        const x0 = x; while (x < gw && g[y * gw + x]) x++;
        runs.add(x0 + ',' + x);
      }
    }
    for (const [k, r] of open) if (!runs.has(k)) { rects.push(r); open.delete(k); }
    for (const k of runs) {
      if (open.has(k)) open.get(k)[3] += cell;
      else { const [x0, x1] = k.split(',').map(Number); open.set(k, [x0 * cell, y * cell, (x1 - x0) * cell, cell]); }
    }
  }
  return rects;
}

export function extractPlan({ width: w, height: h, gray }, opts = {}) {
  const t = opts.threshold ?? Math.min(otsu(gray), 200);
  const gap = opts.gap ?? 2;
  const minStroke = opts.minStroke ?? Math.max(14, Math.round(Math.min(w, h) * 0.03));

  // 1. ink mask
  let ink = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) ink[i] = gray[i] <= t ? 1 : 0;

  // 2. drop text and specks: ink components whose bounding box is small
  const inkL = label(ink, w, h, 1, true);
  const keep = inkL.comps.map(c => Math.max(c.maxX - c.minX, c.maxY - c.minY) >= minStroke);
  const walls = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) if (ink[i] && keep[inkL.labels[i]]) walls[i] = 1;

  // optional crop: the reviewer drags a box around the building to drop site lines (sidewalks, title blocks)
  if (opts.crop) {
    const [cx, cy, cw, ch] = opts.crop;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < cx || y < cy || x >= cx + cw || y >= cy + ch) walls[y * w + x] = 0;
  }

  // 3. close door gaps
  const closed = dilate(walls, w, h, gap);

  // 4. footprint: close bigger gaps (windows, entrances) so rooms cannot leak outside,
  //    then everything not reachable from the image border is the building.
  const outerGap = opts.outerGap ?? Math.max(gap * 3, 5);
  // only thick strokes (structural walls) define the outline; thin site lines like sidewalks do not
  const thick = !opts.thickOnly ? walls : dilate(erode(walls, w, h, opts.thickness ?? 1), w, h, opts.thickness ?? 1);
  const sealed = dilate(thick, w, h, outerGap);
  const outside = new Uint8Array(w * h);
  for (let i = 0; i < outside.length; i++) outside[i] = sealed[i] ? 0 : 1;
  const outL = label(outside, w, h, 1, false);
  const border = new Set();
  for (let x = 0; x < w; x++) { border.add(outL.labels[x]); border.add(outL.labels[(h - 1) * w + x]); }
  for (let y = 0; y < h; y++) { border.add(outL.labels[y * w]); border.add(outL.labels[y * w + w - 1]); }
  border.delete(-1);
  let foot = new Uint8Array(w * h);
  for (let i = 0; i < foot.length; i++) foot[i] = border.has(outL.labels[i]) ? 0 : 1;
  foot = erode(foot, w, h, outerGap); // closing: undo the growth from sealing
  const footL = label(foot, w, h, 1, false);
  const mainFoot = footL.comps.reduce((a, b) => (b.area > a.area ? b : a), { area: 0 });
  const fstart = mainFoot.area ? findTopLeft(footL.labels, w, mainFoot) : [0, 0];
  const fpts = mainFoot.area ? traceCrack(footL.labels, w, h, mainFoot.id, fstart[0], fstart[1]) : [];
  const footprint = simplifyClosed(fpts, 2.5);
  const footArea = mainFoot.area || w * h;

  // 5. free space inside the footprint, with small door gaps closed
  const free = new Uint8Array(w * h);
  for (let i = 0; i < free.length; i++) free[i] = !closed[i] && footL.labels[i] === mainFoot.id ? 1 : 0;
  const freeL = label(free, w, h, 1, false);
  const exterior = new Set();

  // 6. rooms
  const minRoom = opts.minRoomPx ?? Math.max(60, footArea * 0.0012);
  const maxRoom = footArea * (opts.maxRoomFrac ?? 0.6);
  const rooms = [];
  for (const c of freeL.comps) {
    if (exterior.has(c.id) || c.area < minRoom || c.area > maxRoom) continue;
    const [sx, sy] = findTopLeft(freeL.labels, w, c);
    const raw = traceCrack(freeL.labels, w, h, c.id, sx, sy);
    const poly = simplifyClosed(raw, 1.6);
    if (poly.length < 3) continue;
    const bw = c.maxX - c.minX + 1, bh = c.maxY - c.minY + 1;
    rooms.push({
      id: 'r' + rooms.length,
      comp: c.id,
      polygon: poly,
      areaPx: c.area,
      bbox: [c.minX, c.minY, bw, bh],
      centroid: [c.sx / c.area, c.sy / c.area],
      fill: c.area / (bw * bh),
      aspect: Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)),
    });
  }

  const result = {
    width: w, height: h, threshold: t,
    footprint,
    footBBox: [mainFoot.minX, mainFoot.minY, mainFoot.maxX - mainFoot.minX + 1, mainFoot.maxY - mainFoot.minY + 1],
    walls: rectangles(walls, w, h, opts.cell ?? 2),
    rooms,
  };
  // kept off the serialized result: lets the review step merge rooms at pixel level
  Object.defineProperty(result, 'labels', { value: freeL.labels, enumerable: false });
  Object.defineProperty(result, 'gap', { value: gap, enumerable: false });
  return result;
}

// Merge rooms the extractor split (e.g. by a dimension line): grow their union across the thin wall, retrace.
export function mergeRooms(ex, ids) {
  const { width: w, height: h, labels } = ex;
  const picked = ex.rooms.filter(r => ids.includes(r.id));
  if (picked.length < 2 || !labels) return ex;
  const comps = new Set(picked.map(r => r.comp));
  const m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) if (comps.has(labels[i])) m[i] = 1;
  const grown = erode(dilate(m, w, h, ex.gap + 3), w, h, ex.gap + 1);
  const L = label(grown, w, h, 1, false);
  const big = L.comps.reduce((a, b) => (b.area > a.area ? b : a));
  const [sx, sy] = findTopLeft(L.labels, w, big);
  const poly = simplifyClosed(traceCrack(L.labels, w, h, big.id, sx, sy), 1.6);
  const area = picked.reduce((n, r) => n + r.areaPx, 0);
  const merged = {
    ...picked[0], polygon: poly, areaPx: area,
    bbox: [big.minX, big.minY, big.maxX - big.minX + 1, big.maxY - big.minY + 1],
    centroid: [big.sx / big.area, big.sy / big.area],
    aspect: Math.max(big.maxX - big.minX, big.maxY - big.minY) / Math.max(1, Math.min(big.maxX - big.minX, big.maxY - big.minY)),
    mergedFrom: picked.map(r => r.id),
  };
  // relabel so later merges with this room work
  for (let i = 0; i < labels.length; i++) if (comps.has(labels[i])) labels[i] = picked[0].comp;
  const out = { ...ex, rooms: ex.rooms.filter(r => !ids.includes(r.id) || r.id === picked[0].id).map(r => (r.id === picked[0].id ? merged : r)) };
  Object.defineProperty(out, 'labels', { value: labels, enumerable: false });
  Object.defineProperty(out, 'gap', { value: ex.gap, enumerable: false });
  return out;
}

function findTopLeft(labels, w, c) {
  for (let y = c.minY; y <= c.maxY; y++) for (let x = c.minX; x <= c.maxX; x++) if (labels[y * w + x] === c.id) return [x, y];
  return [c.minX, c.minY];
}
function firstPixel(labels, w, c) { const [x, y] = findTopLeft(labels, w, c); return y * w + x; }

// RGBA -> gray helper (works on ImageData.data or a pngjs buffer)
export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const l = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    g[i] = Math.round(l * a + 255 * (1 - a));
  }
  return g;
}
