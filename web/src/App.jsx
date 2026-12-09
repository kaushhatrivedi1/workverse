import { useEffect, useMemo, useState } from 'react';
import Scene from './scene/Scene.jsx';
import Timeline from './ui/Timeline.jsx';
import Inspector from './ui/Inspector.jsx';
import Incidents from './ui/Incidents.jsx';
import FloorStrip from './ui/FloorStrip.jsx';
import Builder from './builder/Builder.jsx';
import Search from './ui/Search.jsx';
import { api } from './api.js';
import { indexAnalysis, stateAt } from './model.js';

export default function App() {
  const [route, setRoute] = useState(() => location.hash.slice(1) || 'site/dime');
  useEffect(() => { const f = () => setRoute(location.hash.slice(1) || 'site/dime'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  if (route === 'build') return <Builder />;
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

  useEffect(() => {
    setSite(null); setAnalysis(null); setFocus(null); setSelection(null);
    Promise.all([api.site(id), api.analysis(id), api.sites()])
      .then(([s, a, list]) => { setSite(s); setAnalysis(a); setTime(a.now); setSites(list); })
      .catch(e => setError(e.message));
  }, [id]);

  const ix = useMemo(() => site && analysis && indexAnalysis(site, analysis), [site, analysis]);
  const state = useMemo(() => analysis && time && stateAt(analysis, time), [analysis, time]);

  useEffect(() => {
    const k = e => { if (e.key === 'Escape') { if (selection) setSelection(null); else setFocus(null); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [selection]);

  if (error) return <div className="boot"><b>Couldn’t load this building</b><span>{error}</span><a className="btn" href="#build">Add a building</a></div>;
  if (!site || !state) return <div className="boot"><div className="boot-mark" /><span>Loading building…</span></div>;

  const select = s => {
    setSelection(s);
    if (s?.roomId) setFocus(ix.rooms.get(s.roomId)?.level ?? focus);
    if (s?.type === 'asset') setFocus(ix.assets.get(s.assetId)?.level ?? focus);
    if (s?.type === 'incident') {
      const inc = analysis.incidents.find(i => i.id === s.id);
      setFocus(inc.rootCause ? ix.assets.get(inc.rootCause.assetId).level : Math.round(inc.origin[1] / site.floorHeight) + 1);
    }
  };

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
          {sites.length > 1 && (
            <select className="site-pick" value={id} onChange={e => (location.hash = `site/${e.target.value}`)}>
              {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <span className={`chip ${analysis.source}`}>{analysis.source === 'jsm' ? 'Live from Jira Service Management' : 'Demo tickets'}</span>
          <a className="btn ghost" href="#build">Add a building</a>
        </div>
      </header>
      <Incidents site={site} ix={ix} analysis={analysis} state={state} time={time} selection={selection} onSelect={select} />
      <FloorStrip site={site} ix={ix} state={state} focus={focus} onFocus={l => { setFocus(l); setSelection(null); }} />
      <Inspector site={site} ix={ix} analysis={analysis} state={state} time={time} selection={selection} onSelect={select} onClose={() => setSelection(null)} onScans={scans => setSite(s => ({ ...s, scans }))} />
      {focus != null && !selection && (
        <div className="focus-hint">
          <b>{site.floors.find(f => f.level === focus)?.name}</b> · click a room to see its tickets · <kbd>Esc</kbd> to see the whole building
        </div>
      )}
      <Timeline analysis={analysis} time={time} onTime={setTime} />
      <footer className="credit">{site.source}</footer>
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
