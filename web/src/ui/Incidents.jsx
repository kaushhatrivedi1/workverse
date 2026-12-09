import { CATEGORY_ICON, ago } from '../model.js';

export default function Incidents({ ix, analysis, state, time, selection, onSelect, touring, onTour }) {
  const loose = state.tickets.filter(t => !state.incidents.some(i => i.tickets.includes(t.key)));
  const inIncidents = state.tickets.length - loose.length;
  return (
    <aside className="rail left">
      <div className="now">
        <div className="eyebrow">{Math.abs(time - analysis.now) < 60e3 ? 'Right now' : 'At this moment'}</div>
        <div className="equation">
          <span><b>{state.tickets.length}</b> open tickets</span>
          <span className="arrow">→</span>
          <span><b className="hot">{state.incidents.length}</b> root {state.incidents.length === 1 ? 'cause' : 'causes'}</span>
        </div>
        <p className="sub">{inIncidents} tickets explained by {state.incidents.length} failures · {loose.length} standalone</p>
        {state.incidents.length > 0 && (
          <button className={`tour-btn ${touring ? 'on' : ''}`} onClick={onTour}>
            {touring ? <><span className="sq" />Stop the walkthrough</> : <><span className="tri" />Walk me through what's failing</>}
          </button>
        )}
      </div>
      <div className="list">
        {state.incidents.length === 0 && <div className="empty">No clusters at this moment. Drag the timeline or press play.</div>}
        {state.incidents.map(i => {
          const tech = i.routing?.techId && ix.techs.get(i.routing.techId);
          const on = selection?.type === 'incident' && selection.id === i.id;
          return (
            <button key={i.id} className={`card ${i.category} ${on ? 'on' : ''}`} onClick={() => onSelect(on ? null : { type: 'incident', id: i.id })}>
              <div className="card-top">
                <span className="cat">{CATEGORY_ICON[i.category]}</span>
                <span className="when">since {ago(time - Date.parse(i.start))}</span>
              </div>
              <div className="card-title">{i.rootCause ? ix.assets.get(i.rootCause.assetId)?.name : i.title}</div>
              <Spark incident={i} analysis={analysis} time={time} />
              <div className="card-meta">
                <span className="count"><b>{i.arrived.length}</b> tickets</span>
                <span>{i.levels.length > 1 ? `floors ${i.levels[0]}–${i.levels.at(-1)}` : `floor ${i.levels[0]}`}</span>
                {i.rootCause && <span className="mono">{i.rootCause.key}</span>}
              </div>
              {tech && <div className="card-tech"><i />{tech.name} <span>· {i.routing.why.split(', ').slice(1, 2).join('')}</span></div>}
              {ix.repeatAssets.has(i.rootCause?.assetId) && <div className="card-repeat">Failed {ix.repeatAssets.get(i.rootCause.assetId).count}× in 90 days</div>}
            </button>
          );
        })}
      </div>
      {loose.length > 0 && (
        <details className="loose">
          <summary>{loose.length} standalone tickets</summary>
          {loose.slice(0, 40).map(t => (
            <button key={t.key} className="loose-row" onClick={() => onSelect({ type: 'ticket', key: t.key, roomId: t.pin?.roomId })}>
              <span className="mono">{t.key}</span><span>{t.summary}</span>
            </button>
          ))}
        </details>
      )}
    </aside>
  );
}

// How the complaints piled up: one tick per ticket across the incident's life so far.
function Spark({ incident, analysis, time }) {
  const t0 = Date.parse(incident.start), t1 = Math.max(t0 + 60e3, Math.min(time, Date.parse(incident.end ?? time) || time));
  const times = incident.arrived.map(k => Date.parse(analysis.tickets.find(t => t.key === k)?.created)).filter(Boolean).sort((a, b) => a - b);
  const W = 120, H = 22;
  const pts = times.map((t, n) => [((t - t0) / (t1 - t0)) * W, H - 2 - ((n + 1) / times.length) * (H - 4)]);
  const path = pts.length ? `M0 ${H - 2} ` + pts.map(([x, y], n) => `L${x.toFixed(1)} ${(n ? pts[n - 1][1] : H - 2).toFixed(1)} L${x.toFixed(1)} ${y.toFixed(1)}`).join(' ') + ` L${W} ${pts.at(-1)[1].toFixed(1)}` : '';
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <path d={path} />
      {pts.map(([x, y], n) => <circle key={n} cx={x} cy={y} r="1.6" />)}
    </svg>
  );
}
