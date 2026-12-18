// The City page: the 3D history city (CityScene.jsx) with its side card, legend and time slider.
import { useEffect, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Shell, Avatar } from './Shell.jsx';
import { useCompany } from './store.js';
import { inForge, openLink } from '../api.js';
import CityScene, { OUTCOME, cityLayout } from './CityScene.jsx';
import { CITY_STEPS, Guide, GuideButton, useGuide } from './HowToRead.jsx';
import { pickTheme } from './specThemes.jsx';

// the same place as the Spec City: Tempe, Sydney, both, or the original night city
const savedTheme = () => { try { return pickTheme(JSON.parse(localStorage.getItem('drift:city-look'))?.theme ?? 'fusion'); } catch { return pickTheme('fusion'); } };

const day = 864e5;
const fmt = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export default function CityPage({ focusId }) {
  return <Shell active="city" wide><CityView focusId={focusId} /></Shell>;
}

function CityView({ focusId }) {
  const c = useCompany();
  const { lots, districts, parks } = useMemo(() => cityLayout(c), [c]);
  const t0 = useMemo(() => Math.min(...c.epics.map(e => Date.parse(e.start))), [c]);
  const t1 = Date.parse(c.now) + 14 * day;
  const [t, setT] = useState(t1);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState(focusId ?? null);
  const [hover, setHover] = useState(null);
  const [onlyTeam, setOnlyTeam] = useState(null);
  const [guide, openGuide, closeGuide] = useGuide('team-city');
  const theme = useMemo(savedTheme, []);
  useEffect(() => { if (focusId) setSel(focusId); }, [focusId]);
  useEffect(() => {
    const onKey = ev => { if (ev.key === 'Escape') setSel(null); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!playing) return;
    let raf, last = performance.now();
    const step = now => {
      const dt = now - last; last = now;
      setT(x => { const n = x + dt * ((t1 - t0) / 14000); if (n >= t1) { setPlaying(false); return t1; } return n; });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const e = sel && c.epics.find(x => x.id === sel);
  const visible = c.epics.filter(x => Date.parse(x.start) <= t).length;

  return (
    <div className="city">
      <Canvas shadows dpr={[1, 2]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 30, position: [118, 92, 150], near: 1, far: 2000 }} onPointerMissed={() => setSel(null)}>
        <CityScene c={c} lots={lots} districts={districts} parks={parks} t={t} sel={sel} hover={hover} onlyTeam={onlyTeam} onSelect={setSel} onHover={setHover} theme={theme} />
      </Canvas>

      <div className="city-legend">
        {Object.entries(OUTCOME).map(([k, [col, label]]) => <span key={k}><i style={{ background: col }} />{label}</span>)}
        <span className="lit"><i />Lit window = closed ticket</span>
      </div>

      {e ? <FeatureCard c={c} e={e} onClose={() => setSel(null)} /> : (
        <aside className="rail left city-intro">
          <p className="eyebrow">Feature history</p>
          <h2 className="serif">{c.epics.length} features, {c.teams.length} {inForge ? 'projects' : 'teams'}, one year</h2>
          <p className="dim">Each district is {inForge ? `one of ${c.name}'s projects` : 'a team'}. Each building is a feature: wider for more stories, taller for more effort. Click one to see who led it, its GitHub release branch and its Confluence spec.</p>
          <GuideButton onClick={openGuide} />
          <FindFeature c={c} onPick={setSel} />
          <div className="team-keys">{districts.map(d => (
            <button key={d.team.id} className={onlyTeam === d.team.id ? 'on' : onlyTeam ? 'off' : ''} aria-pressed={onlyTeam === d.team.id}
              onClick={() => setOnlyTeam(x => (x === d.team.id ? null : d.team.id))}>
              <i style={{ background: d.team.color }} />{d.team.name}<em>{c.epics.filter(x => x.team === d.team.id).length}</em>
            </button>
          ))}</div>
          <p className="muted small">{onlyTeam ? `Click the ${inForge ? 'project' : 'team'} again to show everyone.` : `Click a ${inForge ? 'project' : 'team'} to light only its district.`}</p>
          <p className="muted small">When the planner finds a precedent, its building lights up here.</p>
        </aside>
      )}

      {guide && <Guide title="Reading the City" steps={CITY_STEPS} onClose={closeGuide} />}
      <div className="city-time">
        <button className="play" onClick={() => { if (t >= t1) setT(t0); setPlaying(p => !p); }} aria-label={playing ? 'Pause' : 'Replay the year'}>{playing ? '❚❚' : '▶'}</button>
        <div className="t-text"><b>{fmt(Math.min(t, Date.parse(c.now)))}</b><span>{visible} of {c.epics.length} features started</span></div>
        <input type="range" min={t0} max={t1} step={day} value={t} onChange={ev => { setPlaying(false); setT(+ev.target.value); }} />
      </div>
    </div>
  );
}

// type to find a past feature by title, key, person or keyword; Enter or click flies to it
export function findFeatures(c, q) {
  const w = q.trim().toLowerCase();
  if (w.length < 2) return [];
  const who = id => c.people.find(p => p.id === id)?.name.toLowerCase() ?? '';
  return c.epics.map(e => {
    let s = 0;
    if (e.key.toLowerCase() === w) s += 10;
    if (e.title.toLowerCase().includes(w)) s += 5;
    if (e.key.toLowerCase().includes(w)) s += 3;
    if (who(e.poc).includes(w)) s += 3;
    if ((e.keywords ?? []).some(k => k.includes(w))) s += 2;
    return { e, s };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 6).map(x => x.e);
}

function FindFeature({ c, onPick }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const list = useMemo(() => findFeatures(c, q), [c, q]);
  const pick = e => { onPick(e.id); setQ(''); };
  return (
    <div className="find">
      <input value={q} placeholder="Find a feature, key or person" aria-label="Find a feature"
        onChange={ev => { setQ(ev.target.value); setI(0); }}
        onKeyDown={ev => {
          if (ev.key === 'ArrowDown') { ev.preventDefault(); setI(x => Math.min(list.length - 1, x + 1)); }
          if (ev.key === 'ArrowUp') { ev.preventDefault(); setI(x => Math.max(0, x - 1)); }
          if (ev.key === 'Enter' && list[i]) pick(list[i]);
        }} />
      {list.length > 0 && (
        <ul>{list.map((e, k) => (
          <li key={e.id} className={k === i ? 'on' : ''} onMouseEnter={() => setI(k)} onClick={() => pick(e)}>
            <span className="mono">{e.key}</span>{e.title}
          </li>
        ))}</ul>
      )}
      {q.trim().length >= 2 && !list.length && <p className="muted small">No feature matches.</p>}
    </div>
  );
}

function FeatureCard({ c, e, onClose }) {
  const team = c.teams.find(t => t.id === e.team);
  const poc = c.people.find(p => p.id === e.poc);
  const members = e.members.map(id => c.people.find(p => p.id === id)).filter(Boolean);
  const deps = (e.dependsOn ?? []).map(id => c.epics.find(x => x.id === id)).filter(Boolean);
  const gapped = c.open.filter(t => t.epic === e.id && t.gaps);
  return (
    <aside className="rail left feature">
      <div className="f-head">
        <span className="eyebrow" style={{ color: team.color }}>{team.name}</span>
        <button onClick={onClose} aria-label="Close">✕</button>
      </div>
      <h2>{e.url ? <a className="key" href={e.url} onClick={ev => { ev.preventDefault(); openLink(e.url); }} title="Open the epic in Jira">{e.key}</a> : <span className="key">{e.key}</span>}{e.title}</h2>
      <p className="outcome" style={{ '--o': OUTCOME[e.outcome][0] }}><i />{OUTCOME[e.outcome][1]} · {fmt(Date.parse(e.start))} – {e.end ? fmt(Date.parse(e.end)) : 'now'}</p>
      <div className="f-stats"><span><b>{e.done}/{e.stories}</b>stories done</span><span><b>{e.points}</b>points</span><span><b>{e.prs}</b>pull requests</span></div>
      {team.checking && <div className="f-block"><span className="lbl">Drift</span><div className="muted small">Still checking this project. What no longer matches its specs is counted here when that has finished.</div><a href={`#spec/${team.key}`}>See what it found so far in Spec City →</a></div>}
      {gapped.length > 0 && (
        <div className="f-block gaps"><span className="lbl">Drift</span>
          <b>{gapped.reduce((a, t) => a + t.gaps, 0)} open gaps on {gapped.length} {gapped.length === 1 ? 'ticket' : 'tickets'}</b>
          <div className="muted small">Tickets that no longer match the spec, the API file or a meeting.</div>
          <a href={`#spec/${team.key}`}>See them in Spec City →</a>
        </div>
      )}
      {poc && <div className="f-block"><span className="lbl">Point of contact</span><div className="row"><Avatar name={poc.name} team={team} size={30} /><div><b>{poc.name}</b><div className="muted small">{poc.role}{!poc.active ? ' · has left' : ''}</div></div></div></div>}
      <div className="f-block"><span className="lbl">Team on it</span><div className="row wrap">{members.map(m => <span key={m.id} className="person-chip"><Avatar name={m.name} team={team} size={20} />{m.name}</span>)}</div></div>
      <div className="f-block"><span className="lbl">GitHub</span>
        {e.github.url ? <a className="mono" href={e.github.url} target="_blank" rel="noreferrer">{e.github.repo}#{e.github.issue}</a> : e.github.issue ? <span className="mono" title="Demo company: not a real repository">{e.github.repo}#{e.github.issue}</span> : <span className="muted">{inForge ? 'No GitHub link yet' : 'Created on approve'}</span>}
        <div className="muted small">{e.github.title}</div>
        <div className="branch mono">{e.branch}</div>
      </div>
      <div className="f-block"><span className="lbl">Confluence</span>{e.confluence.url ? <a href={e.confluence.url} onClick={ev => { ev.preventDefault(); openLink(e.confluence.url); }}><b>{e.confluence.title}</b></a> : <b>{e.confluence.title}</b>}<div className="muted small">{e.confluence.headings.join(' · ')}</div></div>
      {deps.length > 0 && <div className="f-block"><span className="lbl">Built on</span>{deps.map(d => <a key={d.id} href={`#city/${d.id}`}>{d.key} {d.title}{d.team !== e.team ? ` (${c.teams.find(t => t.id === d.team)?.name ?? d.team})` : ''}</a>)}</div>}
      {e.url && <button className="btn ghost" onClick={() => openLink(e.url)}>Open the epic in Jira</button>}
      <a className="btn ghost" href="#plan">Plan something like this</a>
    </aside>
  );
}
