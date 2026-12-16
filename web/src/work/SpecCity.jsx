// The Spec City page: Drift's findings as a city. Score and rework at stake on the left, the chosen ticket's gaps and
// the quotes behind them in a card, and a button that replays the moment a meeting edit lights up new gaps.
import { useEffect, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Shell } from './Shell.jsx';
import { api } from '../api.js';
import SpecScene, { STATE, specLayout } from './SpecScene.jsx';

const KIND = { meeting_change: 'Changed in a meeting', contract_mismatch: 'Differs from API', spec_mismatch: 'Differs from spec', demo_gap: 'Not built', unknown: 'Not answered' };
const money = n => `$${Math.round(n).toLocaleString('en-US')}`;

export default function SpecCityPage({ focus }) {
  return <Shell active="spec" wide standalone><SpecCity focus={focus} /></Shell>;
}

function SpecCity({ focus }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [after, setAfter] = useState(false);
  const [sel, setSel] = useState(focus ?? null);
  const [hover, setHover] = useState(null);
  const [only, setOnly] = useState(null);
  useEffect(() => { api.driftCity().then(setData, e => setError(e.message)); }, []);
  useEffect(() => {
    const onKey = ev => { if (ev.key === 'Escape') setSel(null); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const city = data && (after && data.after ? data.after : data.before ?? data.after);
  const layout = useMemo(() => city && specLayout(city), [city]);
  // tickets with more open gaps after the edit than before
  const fresh = useMemo(() => {
    if (!after || !data?.before || !data?.after) return new Set();
    const count = c => new Map(c.sections.flatMap(s => s.tickets).map(t => [t.key, t.gaps.length]));
    const was = count(data.before);
    return new Set([...count(data.after)].filter(([k, n]) => n > (was.get(k) ?? 0)).map(([k]) => k));
  }, [after, data]);

  if (error) return <div className="city"><aside className="rail left city-intro"><p className="eyebrow">Spec City</p><h2 className="serif">Couldn't load the findings</h2><p className="dim">{error}</p></aside></div>;
  if (!city) return <div className="city" />;
  const ticket = sel && layout.lots.get(sel)?.e;
  const counts = Object.fromEntries(Object.keys(STATE).map(s => [s, city.sections.flatMap(x => x.tickets).filter(t => t.state === s).length]));

  return (
    <div className="city">
      <Canvas shadows dpr={[1, 2]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 30, position: [118, 92, 150], near: 1, far: 2000 }} onPointerMissed={() => setSel(null)}>
        <SpecScene lots={layout.lots} districts={layout.districts} sel={sel} hover={hover} only={only} fresh={fresh} onSelect={setSel} onHover={setHover} />
      </Canvas>

      <div className="city-legend">
        {Object.entries(STATE).map(([k, [col, label]]) => <span key={k}><i style={{ background: col }} />{label}</span>)}
        <span className="lit"><i />Beam height = rework at stake</span>
      </div>

      {ticket ? <TicketCard t={ticket} project={data.project} onClose={() => setSel(null)} /> : (
        <aside className="rail left city-intro spec-intro">
          <p className="eyebrow">Spec City · {data.project}</p>
          <div className="score-big"><b>{city.score.score ?? '–'}%</b><span>sprint alignment</span></div>
          <p className="dim">{city.score.aligned} of {city.score.tickets} linked tickets match their spec, meeting notes and API file. Each district is a spec section; each building is a ticket.</p>
          <div className="f-stats">
            <span><b>{city.totals.gaps}</b>open gaps</span>
            <span><b>{city.savings.hours} h</b>rework at stake</span>
            <span><b>{money(city.savings.dollars)}</b>at ${city.savings.rate}/h</span>
          </div>
          <div className="team-keys">{Object.entries(STATE).map(([k, [col, label]]) => (
            <button key={k} className={only === k ? 'on' : only ? 'off' : ''} aria-pressed={only === k} onClick={() => setOnly(x => (x === k ? null : k))}>
              <i style={{ background: col }} />{label}<em>{counts[k]}</em>
            </button>
          ))}</div>
          {data.before && data.after && (
            <div className="replay">
              <button className="btn" onClick={() => setAfter(a => !a)}>{after ? 'Show before the meeting' : 'Replay the meeting edit'}</button>
              <p className="muted small">{after
                ? `The notes now say customers want CSV as well as PDF. ${fresh.size} ${fresh.size === 1 ? 'ticket' : 'tickets'} lit up within minutes.`
                : 'Someone edits the meeting notes. Watch which tickets it changes.'}</p>
            </div>
          )}
          <p className="muted small">Estimate: a requirement fixed at acceptance testing costs at least {city.savings.lateFactor}× as much as one fixed before the sprint.</p>
        </aside>
      )}
    </div>
  );
}

function TicketCard({ t, onClose }) {
  const [col, label] = STATE[t.state];
  return (
    <aside className="rail left feature">
      <div className="f-head">
        <span className="eyebrow" style={{ color: col }}>{label}</span>
        <button onClick={onClose} aria-label="Close">✕</button>
      </div>
      <h2><span className="key">{t.key}</span>{t.summary}</h2>
      {t.gaps.length === 0 ? <p className="dim">No open gaps. This ticket agrees with its spec, the meeting notes and the API file.</p> : (
        <>
          <div className="f-stats"><span><b>{t.gaps.length}</b>open gaps</span><span><b>{t.hours} h</b>rework at stake</span></div>
          {t.gaps.map(g => (
            <div key={g.id} className="f-block gap">
              <span className="lbl">{KIND[g.type]}{g.confidence !== 'high' ? ` · ${g.confidence} confidence` : ''}{g.answered ? ' · client answered' : ''}</span>
              <b>{g.summary}</b>
              {g.quote && <blockquote>“{g.quote}”{g.source && <> <a href={g.source} target="_blank" rel="noreferrer">Source</a></>}</blockquote>}
              <span className="muted small">Saves about {g.hours} h if settled now</span>
            </div>
          ))}
        </>
      )}
      <p className="muted small">Review and approve fixes in the Drift inbox in Jira. Nothing changes a ticket without your approval.</p>
    </aside>
  );
}
