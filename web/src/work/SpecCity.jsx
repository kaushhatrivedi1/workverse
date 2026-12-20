// The Spec City page: Drift's findings as a city. A score ring and rework at stake on the left, the chosen ticket's
// gaps with the quotes behind them in a card, and a reader that opens the spec, meeting notes or API file at the
// quoted passage. Inside Jira the links open the real Confluence pages and Jira tickets instead.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Shell } from './Shell.jsx';
import { api, inForge, openLink } from '../api.js';
import SpecScene, { SOURCES, STATE, sourceOf, specLayout } from './SpecScene.jsx';
import { STYLES, THEMES, pickTheme } from './specThemes.jsx';
import { Guide, GuideButton, SPEC_STEPS, useGuide } from './HowToRead.jsx';

const KIND = { meeting_change: 'Changed in a meeting', contract_mismatch: 'Differs from the API file', spec_mismatch: 'Differs from the spec', demo_gap: 'Not built', unknown: 'Not answered anywhere' };
const FROM = { spec: 'Spec', meeting: 'Meeting notes', ticket: 'Ticket', contract: 'API file', live: 'Meeting notes' };
const DOC = { spec: 'spec', meeting: 'meeting', live: 'meeting', contract: 'contract' };
const money = n => `$${Math.round(n).toLocaleString('en-US')}`;

// "#spec/DD" opens project DD; "#spec/DD-12" opens ticket DD-12 in its project
const TICKET = /^[A-Z][A-Z0-9_]*-\d+$/;

export default function SpecCityPage({ focus: param }) {
  const ticket = param && TICKET.test(param) ? param : null;
  const project = ticket ? ticket.slice(0, ticket.lastIndexOf('-')) : param || undefined;
  return <Shell active="spec" wide standalone><SpecCity focus={ticket} project={project} /></Shell>;
}

function SpecCity({ focus, project }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [after, setAfter] = useState(false);
  const [sel, setSel] = useState(focus ?? null);
  const [hover, setHover] = useState(null);
  const [hoverBand, setHoverBand] = useState(-1);
  // the look: an admin's default from Drift settings, which anyone can change for themselves here
  const [look, setLook] = useState(() => { try { return JSON.parse(localStorage.getItem('drift:city-look')) ?? {}; } catch { return {}; } });
  const themeId = look.theme ?? data?.look?.theme ?? 'fusion', styleId = look.style ?? data?.look?.style ?? 'real';
  const choose = next => { const v = { theme: themeId, style: styleId, ...next }; setLook(v); try { localStorage.setItem('drift:city-look', JSON.stringify(v)); } catch { /* private mode */ } };
  const [only, setOnly] = useState(null);
  const [reading, setReading] = useState(null); // { doc, quote }
  const [guide, openGuide, closeGuide] = useGuide('spec-city');
  // the city on screen stays until the next project's is here; a slower answer for an earlier choice is ignored
  useEffect(() => {
    let current = true;
    setError(null); setReading(null); setOnly(null); setSel(focus ?? null);
    api.driftCity(project).then(d => { if (current) setData(d); }, e => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [project]);
  // Drift checks in the background, so inside Jira keep reading: often during a project's first check, otherwise now and
  // then. The city is drawn again only when something changed.
  useEffect(() => {
    if (!inForge || !data) return undefined;
    let current = true, timer;
    const wait = () => { timer = setTimeout(read, data.pending ? 10_000 : 60_000); };
    const read = async () => {
      const d = document.hidden ? null : await api.driftCity(project).catch(() => null);
      if (!current) return;
      if (d && JSON.stringify(d) !== JSON.stringify(data)) setData(d); else wait();
    };
    wait();
    return () => { current = false; clearTimeout(timer); };
  }, [data, project]);
  useEffect(() => { if (focus) setSel(focus); }, [focus]);
  useEffect(() => {
    const onKey = ev => { if (ev.key === 'Escape') { if (reading) setReading(null); else setSel(null); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [reading]);

  const city = data && (after && data.after ? data.after : data.before ?? data.after);
  const layout = useMemo(() => city && specLayout(city), [city]);
  const fresh = useMemo(() => {
    if (!after || !data?.before || !data?.after) return new Set();
    const count = c => new Map(c.sections.flatMap(s => s.tickets).map(t => [t.key, t.gaps.length]));
    const was = count(data.before);
    return new Set([...count(data.after)].filter(([k, n]) => n > (was.get(k) ?? 0)).map(([k]) => k));
  }, [after, data]);

  // a quote opens the passage it came from: the local reader for the demo, the real page inside Jira
  const open = (from, quote, url) => {
    const doc = DOC[from];
    if (data?.sources && doc) setReading({ doc: doc === 'meeting' && after ? 'meetingAfter' : doc, quote });
    else if (url) openLink(url);
  };
  // a landmark opens its whole document: the local copy in the demo, the real page inside Jira
  const openSource = id => {
    const doc = id === 'api' ? 'contract' : id;
    if (data?.sources) setReading({ doc: doc === 'meeting' && after ? 'meetingAfter' : doc, quote: null });
    else if (data?.links?.[doc]) openLink(data.links[doc]);
  };

  if (error) {
    return (
      <div className="city"><aside className="rail left city-intro">
        <p className="eyebrow">Spec City</p><h2 className="serif">Nothing to show yet</h2><p className="dim">{error}</p>
      </aside></div>
    );
  }
  if (!city) return <div className="city"><div className="spec-loading"><i />Raising the city…</div></div>;
  const ticket = sel && layout.lots.get(sel)?.e;
  const all = city.sections.flatMap(x => x.tickets);
  const partly = all.filter(t => t.partly).length;
  const counts = Object.fromEntries(Object.keys(STATE).map(s => [s, all.filter(t => t.state === s).length]));

  return (
    <div className="city">
      <Canvas shadows dpr={[1, 2]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ fov: 30, position: [104, 86, 138], near: 1, far: 2000 }} onPointerMissed={() => setSel(null)}>
        <SpecScene lots={layout.lots} districts={layout.districts} sel={sel} hover={hover} only={only} fresh={fresh} onSelect={(key, band) => {
          const gap = layout.lots.get(key).e.gaps[band >= 0 ? band : 0];
          const ev = gap?.evidence?.find(x => x.from !== 'ticket');
          // a click on a band of windows opens that gap's source; a click elsewhere on a picked ticket opens its first
          if (ev && (band >= 0 || key === sel)) open(ev.from, ev.quote, ev.url);
          else if (!ev && band >= 0 && inForge) openLink(`/browse/${key}`); // a gap only the ticket shows: open the ticket
          setSel(key);
        }} onHover={(key, band) => { setHover(key); setHoverBand(band ?? -1); }} hoverBand={hoverBand} theme={pickTheme(themeId)} blocky={styleId === 'blocks'} onSource={openSource} />
      </Canvas>

      <div className="city-legend spec-legend">
        {Object.entries(STATE).map(([k, [col]]) => <span key={k}><i style={{ background: col }} />{stateLabel(k, data.pending)}</span>)}
        <span><i className="arc" style={{ background: 'linear-gradient(90deg,#5b9dff,#ffb547,#35d6c6)' }} />Line = which document</span>
      </div>

      {ticket ? <TicketCard t={ticket} pending={data.pending} onClose={() => setSel(null)} onQuote={open} inJira={inForge} /> : (
        <aside className="rail left city-intro spec-intro">
          <p className="eyebrow">Spec City{data.client && data.projects?.find(x => x.key === data.project)?.client ? ` · ${data.client}` : ''} · {data.projects?.find?.(x => x.key === data.project)?.name ?? data.project}</p>
          {data.projects?.length > 1 && data.projects[0].key && (
            <div className="project-tabs" role="group" aria-label="Project">
              {data.projects.map(x => <a key={x.key} href={`#spec/${x.key}`} className={x.key === data.project ? 'on' : ''} title={`${x.name} (${x.key})`}>{x.name}</a>)}
            </div>
          )}
          <ScoreRing score={city.score} pending={data.pending} />
          {!data.pending && <div className="f-stats">
            <span><b>{city.totals.gaps}</b>open gaps</span>
            <span><b>{city.savings.hours} h</b>rework at stake</span>
            <span><b>{money(city.savings.dollars)}</b>at {money(city.savings.rate)}/h</span>
          </div>}
          {data.pending ? <p className="lead">{PENDING[data.pending.state][1]} The score, totals, hours and costs appear when every page has been read. Until then, a coloured building is a gap Drift has already found: click it to see the exact words. Green can also mean "not checked yet".</p>
            : <p className="lead">{city.score.tickets - city.score.aligned} of {city.score.tickets} tickets disagree with the spec, the meeting notes or the API file. Each building is a ticket: click one to see the exact words.</p>}
          {data.hidden > 0 && <p className="muted small">{data.hidden} {data.hidden === 1 ? 'ticket is' : 'tickets are'} left out, because {data.hidden === 1 ? 'its' : 'their'} spec in Confluence can't be opened.</p>}
          {partly > 0 && <p className="muted small">{partly} {partly === 1 ? 'ticket also answers' : 'tickets also answer'} to pages you can't open. Anything Drift found there isn't shown or counted here.</p>}
          <GuideButton onClick={openGuide} />
          {!data.pending && <FixFirst tickets={all} onPick={setSel} />}
          <div className="team-keys">{Object.entries(STATE).map(([k, [col]]) => (
            <button key={k} className={only === k ? 'on' : only ? 'off' : ''} aria-pressed={only === k} onClick={() => setOnly(x => (x === k ? null : k))}>
              <i style={{ background: col }} />{stateLabel(k, data.pending)}{!data.pending && <em>{counts[k]}</em>}
            </button>
          ))}</div>
          {data.before && data.after && (
            <div className={`replay ${after ? 'on' : ''}`}>
              <button className="btn" onClick={() => { setSel(null); setAfter(a => !a); }}>{after ? '↺ Back to before the meeting' : '▶ Replay the meeting edit'}</button>
              <p className="muted small">{after
                ? <>Someone added to the notes: <q>Customers want CSV export as well as PDF…</q> Drift flagged {fresh.size} {fresh.size === 1 ? 'ticket' : 'tickets'} within minutes. {fresh.size > 0 && <a href="#" onClick={ev => { ev.preventDefault(); setSel([...fresh][0]); }}>Show {[...fresh][0]}</a>}</>
                : 'Watch what happens when someone edits the meeting notes after the tickets were written.'}</p>
            </div>
          )}
          <div className="look">
            <span className="lbl">Look</span>
            <div className="seg">{Object.entries(THEMES).map(([id, t]) => <button key={id} className={themeId === id ? 'on' : ''} aria-pressed={themeId === id} title={t.note} onClick={() => choose({ theme: id })}>{t.label}</button>)}</div>
            <div className="seg">{Object.entries(STYLES).map(([id, label]) => <button key={id} className={styleId === id ? 'on' : ''} aria-pressed={styleId === id} onClick={() => choose({ style: id })}>{label}</button>)}</div>
          </div>
          {!data.pending && <p className="muted small">Estimate: a requirement fixed at acceptance testing costs at least {city.savings.lateFactor}× as much as one fixed before the sprint.</p>}
        </aside>
      )}

      {guide && <Guide title="Reading Spec City" steps={SPEC_STEPS} onClose={closeGuide} />}
      {reading && data.sources && <Reader doc={data.sources[reading.doc]} quote={reading.quote} onClose={() => setReading(null)} />}
    </div>
  );
}

// the three tickets with the most rework at stake: where to start
function FixFirst({ tickets, onPick }) {
  const top = tickets.filter(t => t.state !== 'aligned').sort((a, b) => b.hours - a.hours || b.gaps.length - a.gaps.length).slice(0, 3);
  if (!top.length) return null;
  return (
    <div className="fix-first">
      <span className="lbl">Fix these first</span>
      {top.map(t => (
        <button key={t.key} onClick={() => onPick(t.key)}>
          <i style={{ background: STATE[t.state][0] }} />
          <b>{t.key}</b><span>{t.gaps[0]?.summary ?? t.summary}</span><em>{t.hours} h</em>
        </button>
      ))}
    </div>
  );
}

// until every page has been read once there is no score, and nothing is added up
const PENDING = {
  running: ['Still reading pages', 'Drift is still reading some of this project\'s pages for the first time. This page updates by itself.'],
  stopped: ['A check stopped', "A check stopped before it finished. The project's Drift inbox shows which one, and can start it again."],
  new: ['Pages not read yet', "Some linked pages haven't been read yet. Start their check in the project's Drift inbox."],
};

// before the first check is finished, a ticket without gaps may simply not have been checked
const stateLabel = (state, pending) => (pending && state === 'aligned' ? 'No gaps so far' : STATE[state][1]);

function ScoreRing({ score, pending }) {
  const r = 34, c = 2 * Math.PI * r, v = score?.score ?? 0;
  const col = v >= 80 ? STATE.aligned[0] : v >= 50 ? STATE.question[0] : STATE.contradicts[0];
  if (pending) {
    return (
      <div className="score-ring pending" role="status">
        <svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true">
          <circle cx="42" cy="42" r={r} fill="none" stroke={STATE.question[0]} strokeOpacity="0.7" strokeWidth="8" strokeDasharray={`${c / 24} ${c / 24}`} />
        </svg>
        <div><b>Not final yet</b><span>sprint alignment</span><em>{PENDING[pending.state][0]}{pending.left ? `, ${pending.left} spec ${pending.left === 1 ? 'section' : 'sections'} to go` : ''}</em></div>
      </div>
    );
  }
  return (
    <div className="score-ring">
      <svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true">
        <circle cx="42" cy="42" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="8" />
        <circle cx="42" cy="42" r={r} fill="none" stroke={col} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(c * v) / 100} ${c}`} transform="rotate(-90 42 42)" style={{ transition: 'stroke-dasharray 0.9s ease' }} />
      </svg>
      <div><b>{score.score ?? '–'}%</b><span>sprint alignment</span><em>{score.aligned} of {score.tickets} tickets match their sources</em></div>
    </div>
  );
}

function TicketCard({ t, pending, onClose, onQuote, inJira }) {
  const [col] = STATE[t.state], label = stateLabel(t.state, pending);
  return (
    <aside className="rail left feature spec-card">
      <div className="f-head">
        <span className="eyebrow" style={{ color: col }}>{label}</span>
        <button onClick={onClose} aria-label="Close">✕</button>
      </div>
      <h2><span className="key">{t.key}</span>{t.summary}</h2>
      {t.gaps.length > 0 && <p className="spec-hint">Click a quote, or the building again, to read the source at that passage.</p>}
      {inJira && (
        <div className="card-actions">
          <button className="btn" onClick={() => openLink(`/browse/${t.key}`)}>Open {t.key} in Jira ↗</button>
          {(t.spec?.url || t.gaps.find(g => g.source)?.source) && (
            <button className="btn ghost" title={t.spec?.title} onClick={() => openLink(t.spec?.url ?? t.gaps.find(g => g.source).source)}>Open the spec in Confluence ↗</button>
          )}
        </div>
      )}
      {t.also?.length > 0 && <p className="muted small">Also checked against {t.also.map((a, i) => <span key={a.url + a.title}>{i > 0 && ', '}<a href={a.url} onClick={ev => { ev.preventDefault(); openLink(a.url); }}>{a.title}</a></span>)}, because this work depends on it.</p>}
      {t.partly && <p className="muted small">This ticket also answers to a page you can't open, so there may be gaps that aren't shown here.</p>}
      {t.gaps.length === 0 ? <p className="dim">{pending ? "No gaps so far. Drift hasn't finished checking this project." : t.partly ? 'No open gaps in the pages you can open.' : 'No open gaps. This ticket agrees with its spec, the meeting notes and the API file.'}</p> : (
        <>
          {pending ? <p className="muted small">Found so far. Drift hasn't finished checking this project, so there may be more.</p>
            : <div className="f-stats"><span><b>{t.gaps.length}</b>open {t.gaps.length === 1 ? 'gap' : 'gaps'}</span><span><b>{t.hours} h</b>rework at stake</span></div>}
          {t.gaps.map(g => (
            <div key={g.id} className="f-block gap" style={{ '--src': g.type === 'unknown' ? STATE.question[0] : SOURCES[sourceOf(g.type)].color }}>
              <span className="lbl">{KIND[g.type]}{g.confidence !== 'high' ? ` · ${g.confidence} confidence` : ''}{g.answered ? ' · client answered' : ''}</span>
              <b>{g.summary}</b>
              {(g.evidence ?? [{ from: 'spec', quote: g.quote, url: g.source }]).map(e => (
                <button key={`${e.from}:${e.quote}`} className="quote" disabled={e.from === 'ticket'} onClick={() => onQuote(e.from, e.quote, e.url)} title={e.from === 'ticket' ? 'Quoted from this ticket' : `Open the ${FROM[e.from] ?? 'source'} at this passage`}>
                  <span>{FROM[e.from] ?? 'Source'}</span>“{e.quote}”{e.from !== 'ticket' && <i>↗</i>}
                </button>
              ))}
              {!pending && <span className="muted small">Settling it now saves about {g.hours} h</span>}
            </div>
          ))}
        </>
      )}
      <p className="muted small">{inJira ? 'Approve, edit or dismiss these in the Drift inbox.' : 'In Jira, each gap is approved, edited or dismissed in the Drift inbox. Nothing changes a ticket without that click.'}</p>
    </aside>
  );
}

// The source document with the quoted passage highlighted and scrolled into view. A quote is matched exactly where it
// can be; otherwise (an API file, or a paraphrase) the lines sharing its rarest words are marked.
const norm = s => s.toLowerCase().replace(/[“”"'`.,:;()]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'not', 'but', 'its', 'each', 'one', 'all', 'can', 'who', 'what', 'when', 'has', 'have', 'been', 'their', 'than', 'then', 'into', 'only', 'does', 'needs', 'requires', 'returns']);
export function passage(texts, quote) {
  if (!quote) return new Set();
  const q = norm(quote);
  const exact = texts.findIndex(t => { const n = norm(t); return n && (n.includes(q) || (n.length > 24 && q.includes(n))); });
  if (exact >= 0) return new Set([exact]);
  const lines = texts.map(norm);
  const words = [...new Set(q.split(' ').filter(w => w.length > 2 && !STOP.has(w)))];
  const rare = words.filter(w => { const n = lines.filter(l => l.includes(w)).length; return n > 0 && n <= 3; });
  const scored = lines.map((l, i) => [i, rare.filter(w => l.includes(w)).length + words.filter(w => l.includes(w)).length / 10]);
  const best = Math.max(0, ...scored.map(([, n]) => n));
  return best >= 1 ? new Set(scored.filter(([, n]) => n >= Math.max(1, best - 0.5)).map(([i]) => i)) : new Set();
}

function Reader({ doc, quote, onClose }) {
  const body = useRef(null);
  const texts = doc.code ? doc.code.split('\n') : doc.lines.map(l => l.h ?? l.p ?? l.li);
  const hits = useMemo(() => passage(texts, quote), [doc, quote]);
  useEffect(() => { body.current?.querySelector('.hit')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [hits]);
  const cls = i => (hits.has(i) ? 'hit' : '');
  return (
    <aside className="reader" role="dialog" aria-label={doc.title}>
      <div className="reader-head">
        <div><p className="eyebrow">Source</p><h3>{doc.title}</h3></div>
        <button onClick={onClose} aria-label="Close">✕</button>
      </div>
      {quote && <div className="reader-quote"><span>Quoted by Drift</span>“{quote}”</div>}
      <div className="reader-body" ref={body}>
        {doc.code ? <pre>{texts.map((line, i) => <span key={i} className={cls(i)}>{line}{'\n'}</span>)}</pre>
          : doc.lines.map((l, i) => (l.h ? <h4 key={i} className={cls(i)}>{l.h}</h4> : l.p ? <p key={i} className={cls(i)}>{l.p}</p> : <li key={i} className={cls(i)}>{l.li}</li>))}
        {quote && hits.size === 0 && <p className="muted small">This passage isn't on the current version of the page, which is itself a sign the source changed.</p>}
      </div>
    </aside>
  );
}
