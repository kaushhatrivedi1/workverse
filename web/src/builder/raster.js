// Turn an uploaded floor plan (image or PDF) into a normalized canvas + grayscale pixels.
import * as pdfjs from 'pdfjs-dist';
import { toGray } from '../../../brain/extract.js';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

const MAX = 1100; // extraction is tuned for plans around 600-1100 px across

export async function rasterize(file) {
  let source;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const page = await pdf.getPage(1);
    const vp0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: MAX / Math.max(vp0.width, vp0.height) });
    source = document.createElement('canvas');
    source.width = vp.width; source.height = vp.height;
    const ctx = source.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, source.width, source.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas: source }).promise;
  } else {
    source = await loadImage(typeof file === 'string' ? file : URL.createObjectURL(file));
  }
  return normalize(source);
}

export function loadImage(url) {
  return new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
}

function normalize(src) {
  const w0 = src.width, h0 = src.height;
  const k = Math.min(1, MAX / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { canvas: c, width: c.width, height: c.height, gray: toGray(d.data, c.width, c.height), dataUrl: c.toDataURL('image/png') };
}

// The plan with room ids drawn on, for the AI labelling pass.
export function annotated(raster, rooms) {
  const c = document.createElement('canvas');
  c.width = raster.width; c.height = raster.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(raster.canvas, 0, 0);
  ctx.font = `bold ${Math.max(10, Math.round(raster.width / 70))}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const r of rooms) {
    ctx.strokeStyle = 'rgba(0,120,255,.7)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); r.polygon.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
    const [x, y] = r.centroid, label = r.id.slice(1);
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(x - 12, y - 8, 24, 16);
    ctx.fillStyle = '#0050c8'; ctx.fillText(label, x, y);
  }
  return c.toDataURL('image/jpeg', 0.85);
}
