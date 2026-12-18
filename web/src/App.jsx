import { useEffect, useMemo, useState } from 'react';
import Scene from './scene/Scene.jsx';
import Timeline from './ui/Timeline.jsx';
import Inspector from './ui/Inspector.jsx';
import Incidents from './ui/Incidents.jsx';
import FloorStrip from './ui/FloorStrip.jsx';
import Builder from './builder/Builder.jsx';
import Search from './ui/Search.jsx';
import { api, inForge, startRoute } from './api.js';
import { indexAnalysis, stateAt } from './model.js';
import PlanPage from './work/Plan.jsx';
import PeoplePage from './work/People.jsx';
import CityPage from './work/City.jsx';
import SpecCityPage from './work/SpecCity.jsx';
import SiteLoader from './work/SiteLoader.jsx';
import { Nav } from './work/Shell.jsx';

const HOME = 'plan';

export default function App() {
  const [route, setRoute] = useState(() => location.hash.slice(1) || HOME);
  const [ready, setReady] = useState(!inForge);
  useEffect(() => { const f = () => setRoute(location.hash.slice(1) || HOME); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  // opened at a sub-path inside Jira (e.g. /spec/DD): start there
  useEffect(() => {
    if (!inForge) return;
    startRoute().then(r => { if (r && !location.hash) { location.hash = r; setRoute(r); } }, () => {}).finally(() => setReady(true));
  }, []);
  if (!ready) return <div className="boot"><div className="boot-mark" /><span>Loading…</span></div>;
  if (route === 'build') return <Builder />;
  if (route === 'plan') return <PlanPage />;
  if (route === 'people') return <PeoplePage />;
  if (route.startsWith('city')) return <CityPage focusId={route.split('/')[1]} />;
  if (route.startsWith('spec')) return <SpecCityPage focus={route.split('/')[1]} />;
  return <SiteView id={route.split('/')[1] ?? 'dime'} />;
}

function SiteView({ id }) {
  const [site, setSite] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [sites, setSites] = useState([]);
  const [error, setError] = useState(null);
  const [time, setTime] = useState(null);
  const [focus, setFocus] = useState(null);
  const [selection, setSelection] = useState(null);
  const [again, setAgain] = useState(0); // bumped to read the building afresh
  const [tour, setTour] = useState(null); // index into the live incidents while the guided tour runs

  useEffect(() => {
    setSite(null); setAnalysis(null); setFocus(null); setSelection(null); setError(null);
    Promise.all([api.site(id), api.analysis(id), api.sites()])
      .then(([s, a, list]) => { setSite(s); setAnalysis(a); setTime(a.now); setSites(list); })
      .catch(e => setError(e.message));
  }, [id, again]);

  const ix = useMemo(() => site && analysis && indexAnalysis(site, analysis), [site, analysis]);
  const state = useMemo(() => analysis && time && stateAt(analysis, time), [analysis, time]);

  useEffect(() => {
    const k = e => { if (e.key === 'Escape') { setTour(null); if (selection) setSelection(null); else setFocus(null); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [selection]);

  // guided tour: visit each live root cause for a few seconds, then pull back to the whole tower
  useEffect(() => {
    if (tour == null || !state) return;
    const list = state.incidents;
    if (tour >= list.length) { setTour(null); setSelection(null); setFocus(null); return; }
    pick({ type: 'incident', id: list[tour].id });
    const t = setTimeout(() => setTour(n => (n == null ? n : n + 1)), 7000);
    return () => clearTimeout(t);
  }, [tour]);

  if (error && inForge) return <SiteLoader reason={error} onLoaded={() => setAgain(n => n + 1)} />;
  if (error) return <div className="boot"><b>Couldn’t load this building</b><span>{error}</span><a className="btn" href="#build">Add a building</a></div>;
  if (!site || !state) return <div className="boot"><div className="boot-mark" /><span>Loading building…</span></div>;

  const select = s => { setTour(null); pick(s); };
  function pick(s) {
    setSelection(s);
    if (s?.roomId) setFocus(ix.rooms.get(s.roomId)?.level ?? focus);
    if (s?.type === 'asset') setFocus(ix.assets.get(s.assetId)?.level ?? focus);
    if (s?.type === 'incident') {
      const inc = analysis.incidents.find(i => i.id === s.id);
      setFocus(inc.rootCause ? ix.assets.get(inc.rootCause.assetId).level : Math.round(inc.origin[1] / site.floorHeight) + 1);
    }
  }
  const tourInc = tour != null && state.incidents[tour];

  return (
    <div className="app">
      <Scene site={site} ix={ix} analysis={analysis} state={state} time={time} focus={focus} onFocus={l => { setFocus(l); setSelection(null); }} selection={selection} onSelect={select} />
      <header className="top">
        <div className="brand">
          <Mark />
          <div>
            <h1>{site.name}</h1>
            <p>{site.address}</p>
          </div>
        </div>
        <Search ix={ix} onSelect={select} onFocus={l => { setFocus(l); setSelection(null); }} />
        <div className="top-right">
          <Nav active="site" />
          {sites.length > 1 && (
            <select className="site-pick" value={id} onChange={e => (location.hash = `site/${e.target.value}`)}>
              {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <span className={`chip ${analysis.source}`}>{analysis.source === 'jsm' ? 'Live from Jira Service Management' : 'Demo tickets'}</span>
          <a className="btn ghost" href="#build">Add a building</a>
        </div>
      </header>
      <Incidents site={site} ix={ix} analysis={analysis} state={state} time={time} selection={selection} onSelect={select}
        touring={tour != null} onTour={() => (tour == null ? setTour(0) : (setTour(null), setSelection(null), setFocus(null)))} />
      <FloorStrip site={site} ix={ix} state={state} focus={focus} onFocus={l => { setFocus(l); setSelection(null); }} />
      <Inspector site={site} ix={ix} analysis={analysis} state={state} time={time} selection={selection} onSelect={select} onClose={() => setSelection(null)} onScans={scans => setSite(s => ({ ...s, scans }))} />
      {tourInc && (
        <div className="tour-caption" key={tourInc.id}>
          <div className="tour-step">{tour + 1} <span>of {state.incidents.length}</span></div>
          <div className="tour-text">{tourInc.story ?? tourInc.why}</div>
          <div className="tour-bar"><i /></div>
        </div>
      )}
      {focus != null && !selection && (
        <div className="focus-hint">
          <b>{site.floors.find(f => f.level === focus)?.name}</b> · click a room to see its tickets · <kbd>Esc</kbd> to see the whole building
        </div>
      )}
      <Timeline analysis={analysis} time={time} onTime={setTime} />
      <Legend />
      <div className="nav-hint" aria-hidden><span><kbd>Scroll</kbd> zoom</span><span><kbd>Drag</kbd> rotate</span><span><kbd>Right-drag</kbd> or <kbd>Shift</kbd>+drag move</span><span><kbd>←</kbd><kbd>→</kbd> pan</span></div>
      <footer className="credit">{site.source}</footer>
    </div>
  );
}

function Legend() {
  const items = [['ticket', 'Open ticket'], ['fault', 'Root cause'], ['water', 'Water'], ['tech', 'Technician'], ['repeat', 'Repeat failure']];
  return (
    <div className="legend" aria-label="Legend">
      {items.map(([k, label]) => <span key={k}><i style={{ background: `var(--${k})`, color: `var(--${k})` }} />{label}</span>)}
      <span className="lit"><i />Lit window = occupied office</span>
    </div>
  );
}

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden>
      <path d="M6 22 16 27 26 22 16 17Z" fill="none" stroke="currentColor" strokeWidth="1.4" opacity=".45" />
      <path d="M6 16 16 21 26 16 16 11Z" fill="none" stroke="currentColor" strokeWidth="1.4" opacity=".7" />
      <path d="M6 10 16 15 26 10 16 5Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="19" cy="10" r="2.2" fill="#FF5B4A" />
    </svg>
  );
}
