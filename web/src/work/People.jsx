// The roster every other part reads: roles, skills, capacity, workload, leave, and the two moments that
// change a team: someone joins (onboarding) and someone leaves (offboarding, with every ticket handed over).
import { useMemo, useState } from 'react';
import { offboard, searchPeople, workload } from '../../../brain/planner.js';
import { addDays } from '../../../brain/company.js';
import { Shell, Avatar } from './Shell.jsx';
import { company, useCompany } from './store.js';
import { staffedBy } from './projects.js';
import { inForge, openLink } from '../api.js';

// inside Jira a save writes to Jira and Confluence first; the modal stays open with the reason if it fails
function useSave(onClose) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (inJira, locally) => {
    if (!inForge) { locally(); onClose(); return; }
    setBusy(true); setError(null);
    try { await inJira(); onClose(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

const fmt = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export default function PeoplePage() {
  return <Shell active="people"><Roster /></Shell>;
}

function Roster() {
  const c = useCompany();
  const [modal, setModal] = useState(null);
  const load = workload(c);
  const days = 42;
  const active = c.people.filter(p => p.active);
  const [q, setQ] = useState('');
  const hits = useMemo(() => searchPeople(c, q), [c, q]);
  return (
    <div className="people-page">
      <div className="page-head">
        <div>
          <p className="eyebrow">People</p>
          <h2 className="serif">{active.length} people {inForge ? (c.teams.length === 1 ? `on ${c.teams[0].name}` : `on ${c.name}'s ${c.teams.length} projects`) : `in ${c.teams.length} teams`}</h2>
          <p className="dim">The planner reads this roster for every assignment: skills, capacity per sprint, open work and leave.{inForge ? ' Each project keeps its own team page in Confluence, and edits there show up here.' : ''}</p>
        </div>
        <button className="btn" onClick={() => setModal({ type: 'onboard' })}>Onboard someone</button>
      </div>
      <div className="people-search">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Who knows… kubernetes, payments, ios" aria-label="Search people by skill" />
        {hits && <span className="muted small">{hits.size ? `${hits.size} match${hits.size === 1 ? '' : 'es'}, best first` : 'Nobody matches'}</span>}
        {q && <button className="btn ghost sm" onClick={() => setQ('')}>Clear</button>}
      </div>
      <div className="teams">
        {c.teams.map(t => (
          <section key={t.id} className="team" style={{ '--t': t.color }}>
            <h3><i />{t.name}<span className="muted">{c.epics.filter(e => e.team === t.id).length} features{t.checking ? ' · Drift is still checking this project' : ''}</span>
              {c.source?.teamPages?.[t.key] && <button className="link-btn small" onClick={() => openLink(c.source.teamPages[t.key])}>Team page ↗</button>}
            </h3>
            {c.people.filter(p => p.team === t.id && p.active).map(p => {
              const l = load[p.id] ?? 0, pct = Math.min(100, Math.round((100 * l) / p.capacity));
              const drifted = c.open.filter(x => x.assignee === p.id && x.gaps);
              return (
                <div key={p.id} className={`person ${p.fresh ? 'fresh' : ''} ${hits ? (hits.has(p.id) ? 'hit' : 'miss') : ''}`} style={hits?.has(p.id) ? { order: hits.get(p.id).rank } : hits ? { order: 99 } : undefined}>
                  {hits?.get(p.id)?.rank === 1 && <span className="best">Best match</span>}
                  <div className="p-top">
                    <Avatar name={p.name} team={t} size={34} />
                    <div className="p-name"><b>{p.name}</b><span>{p.role}</span></div>
                    <div className="p-actions">
                      <button title="Add leave" onClick={() => setModal({ type: 'leave', p })}>Leave</button>
                      <button title="Offboard" onClick={() => setModal({ type: 'offboard', p })}>Offboard</button>
                    </div>
                  </div>
                  <div className="skills">
                    {Object.entries(p.skills).sort((a, b) => b[1] - a[1]).map(([s, v]) => <span key={s} className="skill">{s}<i>{'●'.repeat(v)}<em>{'●'.repeat(5 - v)}</em></i></span>)}
                  </div>
                  <div className="load" title={`${l} points of open work in Jira. Capacity: ${p.capacity} points a sprint`}>
                    <span className="lbl">Load</span><div className="bar"><i style={{ width: `${pct}%`, background: pct > 85 ? 'var(--fault)' : pct > 60 ? 'var(--ticket)' : 'var(--tech)' }} /></div><span className="mono">{l}/{p.capacity}</span>
                  </div>
                  {drifted.length > 0 && <a className="drifted small" href={`#spec/${t.key}`} title={drifted.map(x => `${x.id} ${x.title}`).join('\n')}>{drifted.length} of their tickets {drifted.length === 1 ? 'has' : 'have'} drifted from the spec</a>}
                  <LeaveStrip p={p} from={c.now} days={days} />
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {c.people.some(p => !p.active) && <p className="muted small left-list">Left the company: {c.people.filter(p => !p.active).map(p => p.name).join(', ')}</p>}
      {modal?.type === 'onboard' && <Onboard c={c} onClose={() => setModal(null)} />}
      {modal?.type === 'offboard' && <Offboard c={c} p={modal.p} onClose={() => setModal(null)} />}
      {modal?.type === 'leave' && <Leave p={modal.p} c={c} onClose={() => setModal(null)} />}
    </div>
  );
}

function LeaveStrip({ p, from, days }) {
  return (
    <div className="leave">
      <span className="lbl">Next 6 weeks</span>
      <div className="strip">
        {Array.from({ length: days }, (_, i) => {
          const d = addDays(from, i), dow = new Date(d).getUTCDay();
          const off = p.leave.find(l => l.from <= d && d <= l.to);
          return <i key={i} className={`${dow === 0 || dow === 6 ? 'we' : ''} ${off ? 'off' : ''}`} title={off ? `${off.why} ${fmt(off.from)}–${fmt(off.to)}` : fmt(d)} />;
        })}
      </div>
      {p.leave.length > 0 && <span className="small">{p.leave.map(l => `${l.why} ${fmt(l.from)}–${fmt(l.to)}`).join(' · ')}</span>}
    </div>
  );
}

function Modal({ title, children, onClose }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head"><b>{title}</b><button onClick={onClose} aria-label="Close">✕</button></div>
        {children}
      </div>
    </div>
  );
}

function Onboard({ c, onClose }) {
  const [f, setF] = useState({ name: 'Marcus Lee', role: 'Backend engineer', team: c.teams[0]?.id, skills: 'node:3, api:3, postgres:2', capacity: 12 });
  const { busy, error, run } = useSave(onClose);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const team = c.teams.find(t => t.id === f.team);
  const save = () => {
    const skills = Object.fromEntries(f.skills.split(',').map(s => s.trim().split(':')).filter(([k]) => k).map(([k, v]) => [k.trim().toLowerCase(), Math.max(1, Math.min(5, +v || 2))]));
    run(
      () => company.onboard({ name: f.name.trim(), role: f.role, team: f.team, skills, capacity: +f.capacity || 12 }),
      () => company.update(s => {
        s.people.push({ id: `p${s.people.length + 1}`, name: f.name.trim(), role: f.role, team: f.team, skills, capacity: +f.capacity || 12, tz: 'UTC', joined: s.now, active: true, leave: [], fresh: true });
        return s;
      }),
    );
  };
  const past = c.epics.filter(e => e.team === f.team).slice(-4);
  return (
    <Modal title="Onboard someone" onClose={onClose}>
      <div className="form">
        <label>Name<input value={f.name} onChange={set('name')} /></label>
        <label>Role<input value={f.role} onChange={set('role')} /></label>
        <label>Team<select value={f.team} onChange={set('team')}>{c.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>Skills (name:level 1–5)<input value={f.skills} onChange={set('skills')} /></label>
        <label>Capacity (points per sprint, ramping up)<input type="number" value={f.capacity} onChange={set('capacity')} /></label>
      </div>
      <div className="note">
        <b>{inForge ? 'On save, Workverse writes' : 'On save, Workverse prepares'}</b>
        <ul>
          <li>A Jira onboarding checklist for {f.name.split(' ')[0]}</li>
          <li>A Confluence welcome page listing {team.name}'s past features and who to ask: {past.map(e => e.title).join(', ')}</li>
          <li>A place in the roster{inForge ? ' page in Confluence' : ''}, so the planner can assign to them from the next plan</li>
        </ul>
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className="modal-foot"><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} disabled={!f.name.trim() || busy}>{busy ? 'Writing…' : `Add to ${team.name}`}</button></div>
    </Modal>
  );
}

function Offboard({ c, p, onClose }) {
  const near = staffedBy(c, p.team, p.id); // their work stays on the project
  const o = offboard(near, p.id);
  const [to, setTo] = useState(Object.fromEntries(o.tickets.map(t => [t.id, t.to])));
  const name = id => c.people.find(x => x.id === id)?.name ?? 'nobody yet';
  const { busy, error, run } = useSave(onClose);
  const save = () => run(
    () => company.offboard(p.id, { tickets: to, leads: Object.fromEntries(o.pointOfContactFor.filter(h => h.to).map(h => [h.epic, h.to])) }),
    () => company.update(s => {
      s.people.find(x => x.id === p.id).active = false;
      for (const t of s.open) if (t.assignee === p.id) t.assignee = to[t.id];
      for (const h of o.pointOfContactFor) if (h.to) s.epics.find(e => e.id === h.epic).poc = h.to;
      return s;
    }),
  );
  return (
    <Modal title={`Offboard ${p.name}`} onClose={onClose}>
      <p className="dim">{o.tickets.length ? `${p.name.split(' ')[0]} has ${o.tickets.length} open tickets. Each goes to the best-placed person still here; change any of them.` : 'No open tickets to hand over.'}</p>
      <div className="handover">
        {o.tickets.map(t => (
          <div key={t.id} className="ho-row">
            <span className="key">{t.id}</span><span className="ho-title">{t.title}</span>
            <select value={to[t.id]} onChange={e => setTo({ ...to, [t.id]: e.target.value })}>{near.people.filter(x => x.active && x.id !== p.id).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <span className="why">{to[t.id] === t.to ? t.reason : 'Changed by you'}</span>
          </div>
        ))}
      </div>
      {o.pointOfContactFor.length > 0 && (
        <div className="note"><b>Point of contact handover</b><ul>{o.pointOfContactFor.map(h => <li key={h.epic}>{h.title}: {name(h.to)}</li>)}</ul></div>
      )}
      {error && <p className="error-text">{error}</p>}
      <div className="modal-foot"><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn danger" onClick={save} disabled={busy}>{busy ? 'Writing…' : 'Offboard and reassign'}</button></div>
    </Modal>
  );
}

function Leave({ c, p, onClose }) {
  const [f, setF] = useState({ from: addDays(c.now, 7), to: addDays(c.now, 11), why: 'Vacation' });
  const { busy, error, run } = useSave(onClose);
  const save = () => run(
    () => company.addLeave({ person: p.id, ...f }),
    () => company.update(s => { s.people.find(x => x.id === p.id).leave.push({ ...f }); return s; }),
  );
  return (
    <Modal title={`Leave for ${p.name}`} onClose={onClose}>
      <div className="form">
        <label>From<input type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></label>
        <label>To<input type="date" value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></label>
        <label>Reason<input value={f.why} onChange={e => setF({ ...f, why: e.target.value })} /></label>
      </div>
      <p className="muted small">The next plan will route around these dates and say so.{inForge ? ' Saved to the leave table in Confluence.' : ''}</p>
      {error && <p className="error-text">{error}</p>}
      <div className="modal-foot"><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save} disabled={busy}>{busy ? 'Writing…' : 'Save leave'}</button></div>
    </Modal>
  );
}
