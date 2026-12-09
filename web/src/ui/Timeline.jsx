import { useEffect, useMemo, useRef, useState } from 'react';
import { HOUR, DAY, clock, day } from '../model.js';

const RANGES = { '36h': 36 * HOUR, '14d': 14 * DAY, '90d': 90 * DAY };

export default function Timeline({ analysis, time, onTime }) {
  const [range, setRange] = useState('36h');
  const [playing, setPlaying] = useState(false);
  const svg = useRef();
  const end = analysis.now, span = RANGES[range], start = end - span;
  const W = 1000, H = 54;
  const x = t => ((t - start) / span) * W;

  const bins = useMemo(() => {
    const n = 90, b = new Array(n).fill(0);
    for (const t of analysis.tickets) { const c = Date.parse(t.created); if (c >= start && c <= end) b[Math.min(n - 1, Math.floor(((c - start) / span) * n))]++; }
    return b;
  }, [analysis, range]);
  const max = Math.max(1, ...bins);

  useEffect(() => {
    if (!playing) return;
    let raf, last = performance.now();
    const dur = 22000; // play the whole range in 22 s
    const step = now => {
      const dt = now - last; last = now;
      onTime(t => {
        const nt = (t >= end ? start : t) + (span * dt) / dur;
        if (nt >= end) { setPlaying(false); return end; }
        return nt;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, range]);

  const scrub = e => {
    const r = svg.current.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    onTime(start + f * span);
  };
  const drag = e => { setPlaying(false); scrub(e); const mv = ev => scrub(ev); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); };
  const atNow = Math.abs(time - end) < 60e3;
  const ticks = range === '36h' ? 6 : range === '14d' ? 7 : 9;

  return (
    <div className="timeline">
      <div className="tl-controls">
        <button className="play" onClick={() => { if (!playing && time >= end - 1000) onTime(start); setPlaying(p => !p); }} aria-label={playing ? 'Pause' : 'Replay'}>
          {playing ? <svg viewBox="0 0 16 16"><rect x="3" y="2" width="3.5" height="12" /><rect x="9.5" y="2" width="3.5" height="12" /></svg> : <svg viewBox="0 0 16 16"><path d="M3 2 14 8 3 14Z" /></svg>}
        </button>
        <div className="tl-time">
          <b>{clock(time)}</b>
          <span>{atNow ? 'live' : <button className="link" onClick={() => { setPlaying(false); onTime(end); }}>back to now</button>}</span>
        </div>
      </div>
      <svg ref={svg} className="tl-svg" viewBox={`0 0 ${W} ${H + 22}`} preserveAspectRatio="none" onPointerDown={drag}>
        {bins.map((v, i) => <rect key={i} x={(i / bins.length) * W + 1} width={W / bins.length - 2} y={H - (v / max) * (H - 18)} height={(v / max) * (H - 18)} className="bin" />)}
        {analysis.incidents.filter(i => Date.parse(i.end) >= start).map(i => {
          const a = Math.max(0, x(Date.parse(i.start))), b = Math.min(W, x(i.resolvedAt ? Date.parse(i.resolvedAt) : end));
          return <rect key={i.id} x={a} width={Math.max(3, b - a)} y={4} height={5} rx={2.5} className={`span ${i.category}`} />;
        })}
        {Array.from({ length: ticks + 1 }, (_, i) => start + (i / ticks) * span).map((t, i) => (
          <text key={i} x={x(t)} y={H + 16} className="tick" textAnchor={i === 0 ? 'start' : i === ticks ? 'end' : 'middle'}>{range === '36h' ? new Date(t).toLocaleTimeString([], { hour: 'numeric' }) : day(t)}</text>
        ))}
        <line x1={x(time)} x2={x(time)} y1={0} y2={H} className="head" />
        <circle cx={x(time)} cy={H} r={4} className="head-dot" />
      </svg>
      <div className="tl-range">
        {Object.keys(RANGES).map(k => <button key={k} className={k === range ? 'on' : ''} onClick={() => { setRange(k); setPlaying(false); }}>{k}</button>)}
      </div>
    </div>
  );
}
