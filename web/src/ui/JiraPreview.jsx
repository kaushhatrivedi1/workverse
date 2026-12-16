// What "Link duplicates and assign in Jira" will do, drawn as the Jira issue will look afterwards: the first report
// with its new assignee, the duplicates linked to it, and the comment Workverse adds. On demo tickets, "Apply in the
// demo" plays it out here without writing anywhere; inside Jira the same button writes to the real tickets.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export const commentText = (incident, techName) =>
  `Workverse: ${incident.tickets.length} tickets share one root cause: ${incident.title}. ${incident.why}.${techName ? ` Routed to ${techName}.` : ''}`;

export default function JiraPreview({ incident, ix, techName, onApply, onClose }) {
  const [step, setStep] = useState(0); // 0 preview, 1..3 applying, 4 done
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => {
    if (step < 1 || step > 3) return;
    const t = setTimeout(() => setStep(s => s + 1), 550);
    return () => clearTimeout(t);
  }, [step]);
  useEffect(() => { if (step === 4) onApply(); }, [step]);
  const primary = ix.tickets.get(incident.primary);
  const dups = incident.duplicates.map(k => ix.tickets.get(k)).filter(Boolean);
  const done = n => step > n;
  const initials = (techName ?? '?').split(' ').map(w => w[0]).join('').slice(0, 2);
  // drawn on the page itself: the side panel's blur would otherwise trap it inside the panel
  return createPortal(
    <div className="jp-scrim" onClick={onClose}>
      <div className="jp" role="dialog" aria-modal="true" aria-label="Preview of the Jira changes" onClick={e => e.stopPropagation()}>
        <header>
          <span className="jp-badge">Demo tickets · nothing is sent to Jira</span>
          <button className="close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="jp-issue">
          <p className="jp-crumb">Service desk / <b>{incident.primary}</b></p>
          <h3>{primary?.summary ?? incident.title}</h3>
          <div className="jp-grid">
            <div>
              <h4>Linked work items <em className={done(1) ? 'ok' : 'new'}>{done(1) ? 'linked' : `+${dups.length}`}</em></h4>
              <p className="jp-sub">is duplicated by</p>
              <ul className="jp-links">
                {dups.slice(0, 6).map(t => <li key={t.key} className={done(1) ? 'ok' : ''}><span className="mono">{t.key}</span>{t.summary}</li>)}
                {dups.length > 6 && <li className="more">and {dups.length - 6} more</li>}
              </ul>
              <h4>Activity <em className={done(2) ? 'ok' : 'new'}>{done(2) ? 'posted' : 'new comment'}</em></h4>
              <div className={`jp-comment ${done(2) ? 'ok' : ''}`}>
                <i>W</i>
                <div><b>Workverse</b><span>just now</span><p>{commentText(incident, techName)}</p></div>
              </div>
            </div>
            <aside>
              <h4>Assignee <em className={done(3) ? 'ok' : 'new'}>{done(3) ? 'assigned' : 'change'}</em></h4>
              <div className="jp-person">{techName ? <><i>{initials}</i>{techName}</> : <span className="muted">Nobody routed</span>}</div>
              <h4>Status</h4>
              <div className="jp-status">Open</div>
              <h4>Reports</h4>
              <p className="jp-sub">{incident.tickets.length} tickets → 1 cause</p>
            </aside>
          </div>
        </div>
        <footer>
          {step === 0 && <>
            <span className="muted">Inside Jira, this button writes these three changes to the real tickets.</span>
            <button className="btn ghost" onClick={onClose}>Close</button>
            <button className="btn" onClick={() => setStep(1)}>Apply in the demo</button>
          </>}
          {step > 0 && step < 4 && <span className="jp-run">{['', 'Linking duplicates…', 'Posting the comment…', 'Assigning…'][step]}</span>}
          {step === 4 && <>
            <span className="jp-ok">✓ Done in the demo: {dups.length} linked, comment posted{techName ? `, assigned to ${techName}` : ''}.</span>
            <button className="btn" onClick={onClose}>Close</button>
          </>}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
