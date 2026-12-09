import { useEffect, useMemo, useRef, useState } from 'react';
import { extractPlan, mergeRooms } from '../../../brain/extract.js';
import { buildSite } from '../../../brain/site.js';
import { seedAssets, seedTechnicians } from '../../../brain/demo.js';
import { rasterize, annotated } from './raster.js';
import { api } from '../api.js';
import { Mark } from '../App.jsx';

const TYPES = ['office', 'corridor', 'hall', 'service', 'toilet', 'stair', 'elevator', 'storage'];
const TYPE_COLOR = { office: '#7C8CFF', corridor: '#4BE3AC', hall: '#FFB547', service: '#9AA9B8', toilet: '#4C9BFF', stair: '#E28BFF', elevator: '#E28BFF', storage: '#9AA9B8' };

let keySeq = 1;

export default function Builder() {
  const [meta, setMeta] = useState({ name: '', address: '', widthM: 60 });
  const [plans, setPlans] = useState([]);
  const [active, setActive] = useState(0);
  const [sel, setSel] = useState([]);
  const [mode, setMode] = useState('select');
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [vision, setVision] = useState(false);
  useEffect(() => { api.health().then(h => setVision(h.vision)).catch(() => {}); }, []);

  const plan = plans[active];
  const update = (i, patch) => setPlans(ps => ps.map((p, j) => (j === i ? { ...p, ...(typeof patch === 'function' ? patch(p) : patch) } : p)));

  const addFiles = async files => {
    setBusy('Reading plans…');
    try {
      const added = [];
      for (const file of files) {
        const raster = await rasterize(file);
        added.push(makePlan(file.name ?? 'plan', raster, {}));
      }
      setPlans(ps => {
        const start = ps.reduce((m, p) => Math.max(m, p.to), 0);
        return [...ps, ...added.map((p, i) => ({ ...p, from: start + i + 1, to: start + i + 1 }))];
      });
      setActive(plans.length);
    } catch (e) { setNote(`Couldn’t read that file: ${e.message}`); }
    setBusy(null);
  };

  const loadSample = async () => {
    setBusy('Loading the Dime Building plans…');
    const first = makePlan('dime-1st.png', await rasterize('plans/dime-1st.png'), { crop: [105, 40, 430, 470], outerGap: 9, gap: 2 });
    const typ = makePlan('dime-typical.png', await rasterize('plans/dime-typical.png'), { gap: 2 });
    setMeta({ name: 'Dime Building (rebuilt)', address: '719 Griswold St, Detroit', widthM: 60 });
    setPlans([{ ...first, from: 1, to: 1, widthM: 56 }, { ...typ, from: 2, to: 23 }]);
    setActive(1);
    setBusy(null);
  };

  const reextract = (i, opts) => update(i, p => {
    const o = { ...p.opts, ...opts };
    return { opts: o, extraction: extractPlan(p.raster, o), overrides: {}, deleted: [] };
  });

  const rooms = plan ? plan.extraction.rooms.filter(r => !plan.deleted.includes(r.id)) : [];
  const selRooms = rooms.filter(r => sel.includes(r.id));

  const setOverride = (patch) => update(active, p => {
    const o = { ...p.overrides };
    for (const id of sel) o[id] = { ...o[id], ...patch };
    return { overrides: o };
  });

  const merge = () => { update(active, p => ({ extraction: mergeRooms(p.extraction, sel) })); setSel(sel.slice(0, 1)); };
  const remove = () => { update(active, p => ({ deleted: [...p.deleted, ...sel] })); setSel([]); };

  const readLabels = async () => {
    setBusy('Reading labels on the plan…');
    try {
      const r = await api.label({ image: annotated(plan.raster, rooms), rooms: rooms.map(r => ({ id: r.id })) });
      update(active, p => {
        const o = { ...p.overrides };
        for (const l of r.labels) if (l.id) o[l.id] = { ...o[l.id], ...(l.label ? { label: l.label } : {}), ...(l.type && TYPES.includes(l.type) ? { type: l.type } : {}) };
        return { overrides: o };
      });
      setNote(`Named ${r.labels.filter(l => l.label).length} rooms from the plan’s own labels (${r.model}). Check them below.`);
    } catch (e) { setNote(e.message); }
    setBusy(null);
  };

  const build = async () => {
    setBusy('Building in 3D…');
    try {
      const id = (meta.name || 'building').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'building';
      const floors = [];
      for (const p of plans) {
        const ex = { ...p.extraction, rooms: p.extraction.rooms.filter(r => !p.deleted.includes(r.id)).map(r => ({ ...r, ...p.overrides[r.id] })) };
        for (let l = p.from; l <= p.to; l++) floors.push({ level: l, name: `Level ${l}`, extraction: ex, planUrl: `plan:${p.key}`, widthM: p.widthM ?? Number(meta.widthM) });
      }
      floors.sort((a, b) => a.level - b.level);
      const site = buildSite({ id, name: meta.name || 'Untitled building', address: meta.address, widthM: Number(meta.widthM), floors });
      site.assets = seedAssets(site);
      site.technicians = seedTechnicians(site);
      site.source = `Built from ${plans.length} uploaded plan${plans.length > 1 ? 's' : ''} · assets are suggested until synced with JSM Assets`;
      site.planImages = Object.fromEntries(plans.map(p => [p.key, p.raster.dataUrl]));
      await api.saveSite(site);
      location.hash = `site/${id}`;
    } catch (e) { setNote(`Build failed: ${e.message}`); setBusy(null); }
  };

  const totalFloors = plans.reduce((n, p) => n + (p.to - p.from + 1), 0);
  const totalRooms = plans.reduce((n, p) => n + (p.extraction.rooms.length - p.deleted.length) * (p.to - p.from + 1), 0);

  return (
    <div className="builder">
      <header className="b-top">
        <a className="brand" href="#site/dime"><Mark /><div><h1>Add a building</h1><p>Floor plans in, a live 3D model out</p></div></a>
        <a className="btn ghost" href="#site/dime">Back to the 3D view</a>
      </header>

      <aside className="b-steps">
        <section>
          <div className="step-n">1</div>
          <h3>The building</h3>
          <label>Name<input value={meta.name} onChange={e => setMeta({ ...meta, name: e.target.value })} placeholder="e.g. HQ, 400 Market St" /></label>
          <label>Address<input value={meta.address} onChange={e => setMeta({ ...meta, address: e.target.value })} placeholder="Optional" /></label>
          <label>Width of the building (m)<input type="number" value={meta.widthM} onChange={e => setMeta({ ...meta, widthM: e.target.value })} /><small>Sets the scale. Measure the longest outside wall, or read it off the plan.</small></label>
        </section>
        <section>
          <div className="step-n">2</div>
          <h3>Floor plans</h3>
          <p className="muted">One image or PDF per distinct floor layout. Scans, photos of printed plans and CAD exports all work.</p>
          <Drop onFiles={addFiles} />
          {!plans.length && <button className="link sample" onClick={loadSample}>Or try it with the real Dime Building plans (1912)</button>}
          <div className="plan-list">
            {plans.map((p, i) => (
              <div key={p.key} className={`plan-item ${i === active ? 'on' : ''}`} onClick={() => { setActive(i); setSel([]); }}>
                <img src={p.raster.dataUrl} alt="" />
                <div>
                  <b>{p.name}</b>
                  <span>{p.extraction.rooms.length - p.deleted.length} rooms</span>
                  <div className="range" onClick={e => e.stopPropagation()}>
                    Levels <input type="number" min="1" value={p.from} onChange={e => update(i, { from: +e.target.value, to: Math.max(+e.target.value, p.to) })} /> to <input type="number" min={p.from} value={p.to} onChange={e => update(i, { to: +e.target.value })} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
        <section>
          <div className="step-n">3</div>
          <h3>Build</h3>
          <p className="muted">{plans.length ? `${totalFloors} floors · about ${totalRooms} rooms` : 'Add a plan first.'}</p>
          <button className="btn wide" disabled={!plans.length || busy} onClick={build}>Build the 3D model</button>
        </section>
      </aside>

      <main className="b-canvas">
        {plan ? (
          <>
            <div className="b-tools">
              <div className="seg">
                <button className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')}>Select rooms</button>
                <button className={mode === 'crop' ? 'on' : ''} onClick={() => setMode('crop')}>Crop to building</button>
              </div>
              <label className="slider">Door gaps <input type="range" min="1" max="6" value={plan.opts.gap ?? 2} onChange={e => reextract(active, { gap: +e.target.value })} /><span>{plan.opts.gap ?? 2}px</span></label>
              {plan.opts.crop && <button className="link" onClick={() => reextract(active, { crop: undefined })}>Clear crop</button>}
              <span className="spacer" />
              <button className="btn ghost" onClick={readLabels} disabled={!vision || busy} title={vision ? '' : 'Add GEMINI_API_KEY to .env (free tier) to turn this on'}>Name rooms from plan labels (AI)</button>
            </div>
            <PlanCanvas plan={plan} rooms={rooms} sel={sel} mode={mode}
              onPick={(id, add) => setSel(s => (id == null ? [] : add ? (s.includes(id) ? s.filter(x => x !== id) : [...s, id]) : [id]))}
              onCrop={crop => { reextract(active, { crop }); setMode('select'); }} />
            <div className="b-legend">Click a room to name it · Shift-click to pick several, then merge rooms the scan split apart · Drag in crop mode to drop street lines and title blocks</div>
          </>
        ) : (
          <div className="b-empty">
            <Mark />
            <h2>Start from the drawings you already have</h2>
            <p>Workverse traces walls and rooms from each floor plan, stacks the floors, and pins every ticket to its room. You review the rooms before anything goes live.</p>
          </div>
        )}
        {busy && <div className="b-busy"><div className="boot-mark" />{busy}</div>}
      </main>

      <aside className="b-side">
        {plan && !selRooms.length && (
          <>
            <h3>Detected on this plan</h3>
            <div className="stats">
              <div><b>{rooms.length}</b><span>rooms</span></div>
              <div><b>{rooms.filter(r => (plan.overrides[r.id]?.label)).length}</b><span>named</span></div>
              <div><b>{plan.to - plan.from + 1}</b><span>floors use it</span></div>
            </div>
            <p className="muted">Office numbers are given automatically (level × 100 + sequence, e.g. 712). Name the rooms people actually call by name: corridors, halls, kitchens, closets.</p>
          </>
        )}
        {selRooms.length > 0 && (
          <>
            <h3>{selRooms.length === 1 ? `Room ${selRooms[0].id.slice(1)}` : `${selRooms.length} rooms selected`}</h3>
            <label>Name<input value={selRooms.length === 1 ? plan.overrides[sel[0]]?.label ?? '' : ''} placeholder={selRooms.length === 1 ? 'Auto-numbered if empty' : 'Name all selected'} onChange={e => setOverride({ label: e.target.value || undefined })} /></label>
            <label>Type
              <select value={selRooms.length === 1 ? plan.overrides[sel[0]]?.type ?? '' : ''} onChange={e => setOverride({ type: e.target.value || undefined })}>
                <option value="">Auto</option>
                {TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </label>
            <div className="row">
              <button className="btn ghost" disabled={selRooms.length < 2} onClick={merge}>Merge</button>
              <button className="btn ghost danger" onClick={remove}>Not a room</button>
            </div>
          </>
        )}
        {note && <p className="b-note">{note}</p>}
        <div className="b-how">
          <h4>How this becomes real</h4>
          <ol>
            <li>Walls and rooms are traced on your machine. No upload is needed to extract.</li>
            <li>Optional: an AI pass reads the labels printed on the plan to name rooms.</li>
            <li>On build, rooms sync to JSM Assets as Room objects so tickets, agents and reports share one map.</li>
          </ol>
        </div>
      </aside>
    </div>
  );
}

function makePlan(name, raster, opts) {
  return { key: `p${keySeq++}`, name, raster, opts, extraction: extractPlan(raster, opts), overrides: {}, deleted: [], from: 1, to: 1 };
}

function Drop({ onFiles }) {
  const [over, setOver] = useState(false);
  const input = useRef();
  return (
    <div className={`drop ${over ? 'over' : ''}`} onClick={() => input.current.click()}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]); }}>
      <svg viewBox="0 0 24 24"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
      <b>Drop floor plans</b><span>PNG, JPG or PDF</span>
      <input ref={input} type="file" accept="image/*,application/pdf" multiple hidden onChange={e => onFiles([...e.target.files])} />
    </div>
  );
}

function PlanCanvas({ plan, rooms, sel, mode, onPick, onCrop }) {
  const ref = useRef();
  const wrap = useRef();
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [hover, setHover] = useState(null);
  const [drag, setDrag] = useState(null);
  const { raster, extraction } = plan;
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);
  const k = Math.min(size.w / raster.width, size.h / raster.height) * 0.96;
  const ox = (size.w - raster.width * k) / 2, oy = (size.h - raster.height * k) / 2;
  const toPx = e => { const r = ref.current.getBoundingClientRect(); return [(e.clientX - r.left - ox) / k, (e.clientY - r.top - oy) / k]; };
  const hit = ([x, y]) => rooms.find(r => inside(r.polygon, x, y))?.id ?? null;

  useEffect(() => {
    const c = ref.current, dpr = devicePixelRatio;
    c.width = size.w * dpr; c.height = size.h * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.save();
    ctx.translate(ox, oy); ctx.scale(k, k);
    // paper becomes transparent, linework glows
    ctx.globalAlpha = 0.8;
    ctx.drawImage(inkOf(raster), 0, 0);
    ctx.globalAlpha = 1;
    for (const r of rooms) {
      const type = plan.overrides[r.id]?.type ?? autoType(r);
      const col = TYPE_COLOR[type] ?? '#8FD3FF';
      const on = sel.includes(r.id), hv = hover === r.id;
      path(ctx, r.polygon);
      ctx.fillStyle = hexA(col, on ? 0.55 : hv ? 0.38 : 0.2); ctx.fill();
      ctx.lineWidth = (on ? 2 : 1) / k; ctx.strokeStyle = hexA(col, on ? 1 : 0.65); ctx.stroke();
      const label = plan.overrides[r.id]?.label;
      if (label || on || hv) {
        ctx.font = `600 ${11 / k}px Manrope Variable, sans-serif`; ctx.textAlign = 'center'; ctx.fillStyle = '#e8f1f8';
        ctx.fillText(label ?? r.id.slice(1), r.centroid[0], r.centroid[1] + 4 / k);
      }
    }
    if (extraction.footprint.length) { path(ctx, extraction.footprint); ctx.lineWidth = 1.5 / k; ctx.strokeStyle = '#FF5B4A'; ctx.setLineDash([6 / k, 4 / k]); ctx.stroke(); ctx.setLineDash([]); }
    if (plan.opts.crop) { const [x, y, w, h] = plan.opts.crop; ctx.strokeStyle = '#FFB547'; ctx.lineWidth = 1 / k; ctx.strokeRect(x, y, w, h); }
    if (drag) { const [x0, y0] = drag.a, [x1, y1] = drag.b; ctx.fillStyle = 'rgba(255,181,71,.12)'; ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); ctx.strokeStyle = '#FFB547'; ctx.lineWidth = 1.5 / k; ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); }
    ctx.restore();
  }, [plan, rooms, sel, hover, drag, size]);

  return (
    <div ref={wrap} className={`plan-wrap ${mode}`}>
      <canvas ref={ref} style={{ width: size.w, height: size.h }}
        onPointerMove={e => { const p = toPx(e); if (drag) setDrag({ ...drag, b: p }); else if (mode === 'select') setHover(hit(p)); }}
        onPointerDown={e => { const p = toPx(e); if (mode === 'crop') setDrag({ a: p, b: p }); else onPick(hit(p), e.shiftKey || e.metaKey); }}
        onPointerUp={() => {
          if (!drag) return;
          const [x0, y0] = drag.a, [x1, y1] = drag.b;
          setDrag(null);
          if (Math.abs(x1 - x0) > 20 && Math.abs(y1 - y0) > 20) onCrop([Math.round(Math.min(x0, x1)), Math.round(Math.min(y0, y1)), Math.round(Math.abs(x1 - x0)), Math.round(Math.abs(y1 - y0))]);
        }}
        onPointerLeave={() => setHover(null)} />
    </div>
  );
}

function inkOf(raster) {
  if (raster.ink) return raster.ink;
  const c = document.createElement('canvas');
  c.width = raster.width; c.height = raster.height;
  const ctx = c.getContext('2d');
  const d = ctx.createImageData(c.width, c.height);
  for (let i = 0; i < raster.gray.length; i++) {
    d.data[i * 4] = 143; d.data[i * 4 + 1] = 211; d.data[i * 4 + 2] = 255;
    d.data[i * 4 + 3] = Math.max(0, Math.min(255, (215 - raster.gray[i]) * 1.8));
  }
  ctx.putImageData(d, 0, 0);
  return (raster.ink = c);
}

function autoType(r) { return r.aspect > 4.5 ? 'corridor' : r.areaPx < 400 ? 'service' : 'office'; }
function path(ctx, poly) { ctx.beginPath(); poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
