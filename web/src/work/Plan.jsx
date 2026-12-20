// The hero: paste a spec, get a staffed and scheduled plan with a precedent from history, review it,
// approve it. Nothing is written anywhere until Approve.
import { useEffect, useMemo, useState } from 'react';
import { plan as makePlan, risk } from '../../../brain/planner.js';
import { addDays } from '../../../brain/company.js';
import { Shell, Avatar } from './Shell.jsx';
import { toJiraCsv, toMarkdown, slug } from '../../../brain/export.js';

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
import { company, useCompany } from './store.js';
import { staffedBy } from './projects.js';
import { api, inForge, openLink } from '../api.js';

const SAMPLES = {
  'Apple Pay checkout': `Apple Pay and Google Pay in web checkout

We want customers to pay with Apple Pay and Google Pay on the web checkout to raise conversion on mobile browsers.

## Checkout UI
- Show wallet buttons above the card form when the browser supports them
- Pre-fill the shipping address from the wallet
- Handle cancel and failure states with clear messages

## Payments API
- Add a wallet token endpoint to the payments API with idempotency keys
- Store the wallet type on the payment record (database migration)
- Webhook handling for wallet refunds

## Analytics
- Track wallet button impressions and conversion in the analytics warehouse`,
  'SSO for admins': `Single sign-on for the admin console

Enterprise customers need their admins to log in with their own identity provider.

Login:
- Support SAML and OIDC login for the admin console
- Enforce SSO per organization and block password login when it is on
- Session timeout and forced logout from the identity provider

Admin settings:
- Settings page to upload IdP metadata and test the connection
- Audit log of every SSO login and settings change`,
  'Offline drafts on mobile': `Offline drafts in the mobile app

Field users lose work when the connection drops. Drafts should save on the phone and sync later.

- Save drafts locally on iOS and Android
- Sync drafts when the connection returns, with conflict resolution
- Show a clear offline banner and sync status
- Push notification when a sync fails`,
};

const fmt = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export default function PlanPage() {
  return <Shell active="plan"><Planner /></Shell>;
}

function Planner() {
  const c = useCompany();
  const [spec, setSpec] = useState(inForge ? '' : SAMPLES['Apple Pay checkout']);
  // inside Jira: agreed specs in the projects' Confluence spaces without an epic yet, and the one being planned
  const [waiting, setWaiting] = useState(null);
  const [source, setSource] = useState(null);
  const [specError, setSpecError] = useState(null);
  const listSpecs = () => api.specs().then(r => (r.error ? setSpecError(r.error) : setWaiting(r.specs)), e => setSpecError(e.message));
  useEffect(() => { if (inForge) listSpecs(); }, []);
  async function choose(s) {
    setSpecError(null); setResult(null); setApproved(null);
    const r = await api.specText(s.id).catch(e => ({ error: e.message }));
    if (r.error) return setSpecError(r.error);
    setSource({ ...s, url: r.url }); setSpec(r.text);
  }
  const [result, setResult] = useState(null);
  const [overrides, setOverrides] = useState({});
  const [stage, setStage] = useState(null);
  const [approved, setApproved] = useState(null);
  const [writing, setWriting] = useState(false);
  const [writeError, setWriteError] = useState(null);
  const team = id => c.teams.find(t => t.id === id);
  const person = id => c.people.find(p => p.id === id);

  // the project that does the work: the one whose space holds the spec, otherwise the one that built the precedent
  const projectOf = r => source?.team ?? c.epics.find(e => e.id === r?.precedents[0]?.id)?.team ?? c.teams[0]?.id;
  function planFor(text) {
    const first = makePlan(c, text);
    const own = staffedBy(c, projectOf(first));
    return own === c ? first : { ...makePlan(own, text), project: projectOf(first) };
  }

  function run() {
    setApproved(null); setOverrides({}); setResult(null);
    // the work is instant; the staged reveal just lets you read what it is doing
    const steps = ['Reading the spec', 'Searching a year of features for a precedent', 'Checking skills, workload and leave', 'Packing sprints and assigning'];
    steps.forEach((s, i) => setTimeout(() => setStage(s), i * 320));
    setTimeout(() => { setResult(planFor(spec)); setStage(null); }, steps.length * 320);
  }

  const items = useMemo(() => result?.items.map(it => ({ ...it, assignee: overrides[it.id] ?? it.assignee, manual: !!overrides[it.id] })) ?? [], [result, overrides]);
  const top = result?.precedents[0] && c.epics.find(e => e.id === result.precedents[0].id);

  async function approve() {
    if (inForge) {
      // inside Jira: the epic, its stories and the Confluence draft are created, then the company is read again
      setWriting(true); setWriteError(null);
      try {
        const r = await company.approvePlan({
          plan: { title: result.title, spec: result.spec, sprints: result.sprints, confluence: result.confluence, specPageId: source?.id },
          items: items.map(i => ({ ...i, section: result.epics[i.epic]?.title })), teamKey: projectOf(result), precedentKey: top?.key,
        });
        setApproved({ key: r.key, writes: r.writes, real: true });
        setSource(null); listSpecs();
      } catch (e) { setWriteError(e.message); } finally { setWriting(false); }
      return;
    }
    const writes = writesFor(c, result, items, top);
    company.update(s => {
      const T = s.teams.find(t => t.id === (top?.team ?? s.teams[0].id));
      const n = Math.max(...s.epics.filter(e => e.team === T.id).map(e => +e.key.split('-')[1])) + 11;
      const key = `${T.key}-${n}`;
      s.epics.push({
        id: key, key, title: result.title, team: T.id, components: top?.components ?? [], keywords: result.spec.toLowerCase().split(/\W+/).filter(w => w.length > 3).slice(0, 30),
        poc: items[0]?.assignee ?? s.people[0].id, members: [...new Set(items.map(i => i.assignee).filter(Boolean))],
        start: s.now, due: result.sprints.at(-1)?.to ?? addDays(s.now, 14), end: null, outcome: 'in-progress',
        stories: items.length, done: 0, points: items.reduce((a, i) => a + i.points, 0), fresh: true,
        github: { repo: T.repo, issue: null, title: `Release branch for ${key}`, url: null }, branch: `release/${key.toLowerCase()}`, prs: 0,
        confluence: { space: T.name.toUpperCase().slice(0, 4), title: result.confluence.title, headings: result.confluence.sections.map(x => x.heading) },
        dependsOn: top ? [top.id] : [],
      });
      for (const it of items) if (it.assignee && it.sprint === 0) s.open.push({ id: `${key}-${it.id}`, epic: key, title: it.title, assignee: it.assignee, points: it.points });
      s.plans.push({ key, title: result.title, at: new Date().toISOString(), writes: writes.length, spec: result.spec, points: items.reduce((a, i) => a + i.points, 0), people: new Set(items.map(i => i.assignee)).size });
      setApproved({ key, writes });
      return s;
    });
  }

  return (
    <div className="plan-page">
      <section className="spec-pane">
        <p className="eyebrow">New plan</p>
        <h2 className="serif">Your spec goes in. A staffed, scheduled plan comes out.</h2>
        {inForge ? (
          <>
            <span className="lbl">Specs in Confluence waiting for a plan</span>
            <div className="samples">
              {waiting?.map(s => <button key={s.id} className={`pill ${source?.id === s.id ? 'on' : ''}`} onClick={() => choose(s)} title={`In ${team(s.team)?.name ?? s.team}'s Confluence space`}>{s.title.replace(/: spec$/i, '')} <span className="muted">{s.team}</span></button>)}
              {waiting?.length === 0 && <span className="muted small">None. Add a page under a project's specs page in Confluence, or paste a spec below.</span>}
              {!waiting && !specError && <span className="muted small">Looking in Confluence…</span>}
            </div>
            {source && <p className="muted small">From <a href={source.url} onClick={e => { e.preventDefault(); openLink(source.url); }}>{source.title}</a>, for {team(source.team)?.name}. <button className="link-btn" onClick={() => { setSource(null); setSpec(''); setResult(null); }}>Paste a spec instead</button></p>}
            {specError && <p className="error-text">{specError}</p>}
          </>
        ) : <div className="samples">{Object.keys(SAMPLES).map(k => <button key={k} className="pill" onClick={() => { setSpec(SAMPLES[k]); setResult(null); }}>{k}</button>)}</div>}
        <textarea value={spec} onChange={e => setSpec(e.target.value)} spellCheck={false} readOnly={Boolean(source)} placeholder="Paste a feature spec, a Confluence page or a bug report…" />
        <button className="btn big" onClick={run} disabled={!spec.trim() || !!stage}>{stage ? 'Planning…' : result ? 'Plan again' : 'Plan this'}</button>
        <p className="muted small">Reads {c.epics.length} past features and {c.people.filter(p => p.active).length} people. Nothing is created until you approve.</p>
      </section>

      <section className="plan-pane">
        {!result && !stage && <Idle c={c} onReopen={t => { setSource(null); setSpec(t); }} />}
        {stage && <div className="stage"><div className="boot-mark" /><b>{stage}</b></div>}
        {result && (
          <>
            <div className="plan-head">
              <div>
                <p className="eyebrow">Draft plan{result.project ? ` · ${team(result.project)?.name}` : ''}</p>
                <h2>{result.title}</h2>
                {result.summary && <p className="dim">{result.summary}</p>}
              </div>
              <div className="totals">
                <span><b>{result.epics.length}</b>epics</span>
                <span><b>{items.length}</b>stories</span>
                <span><b>{items.reduce((a, i) => a + i.points, 0)}</b>points</span>
                <span><b>{new Set(items.map(i => i.assignee)).size}</b>people</span>
                <span><b>{result.sprints.length}</b>{result.sprints.length === 1 ? 'sprint' : 'sprints'}</span>
              </div>
              <ExportMenu result={result} items={items} people={c.people} precedent={top} />
            </div>

            {top && <Precedent c={c} p={result.precedents[0]} e={top} others={result.precedents.slice(1)} team={team(top.team)} poc={person(top.poc)} />}

            <Board c={c} result={result} items={items} person={person} team={team} />

            {result.warnings.length > 0 && (
              <div className="warnings">
                {result.warnings.map((w, i) => <div key={i} className="warn"><span>Availability</span>{w.text}</div>)}
              </div>
            )}

            {result.epics.map((e, ei) => (
              <div className="epic" key={ei}>
                <div className="epic-head"><span className="epic-dot" style={{ background: EPIC_COLORS[ei % EPIC_COLORS.length] }} /><span className="tag">Epic {ei + 1}</span><b>{e.title}</b><span className="muted">{items.filter(i => i.epic === ei).reduce((a, i) => a + i.points, 0)} pts</span></div>
                {items.filter(i => i.epic === ei).map(it => (
                  <div className={`story ${it.manual ? 'manual' : ''}`} key={it.id}>
                    <div className="story-main">
                      <div className="story-title">{it.title}</div>
                      <div className="story-meta">
                        {it.skills.map(s => <span className="skill" key={s}>{s}</span>)}
                        <span className="pts">{it.points} pt</span>
                        {it.sprint != null && <span className="sprint">{result.sprints[it.sprint]?.name ?? `Sprint ${it.sprint + 1}`}</span>}
                      </div>
                      <details><summary>Acceptance criteria</summary><ul>{it.acceptance.map((a, i) => <li key={i}>{a}</li>)}</ul></details>
                    </div>
                    <div className="story-who">
                      <Avatar name={person(it.assignee)?.name ?? '?'} team={team(person(it.assignee)?.team)} />
                      <div>
                        <select value={it.assignee ?? ''} onChange={ev => setOverrides(o => ({ ...o, [it.id]: ev.target.value }))}>
                          {(result.project ? staffedBy(c, result.project) : c).people.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <div className="why">{it.manual ? 'Changed by you' : it.reason}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ))}

            <div className="sprints">
              {result.sprints.map(s => (
                <div className="sprint-card" key={s.name}><b>{s.name}</b><span>{fmt(s.from)} – {fmt(s.to)}</span><span className="muted">{s.points} pts</span></div>
              ))}
            </div>

            <RiskCard c={c} result={result} items={items} />

            <ConfluenceDraft page={result.confluence} />

            <div className="approve-bar">
              {approved ? (
                <div className="approved">
                  {approved.real
                    ? <><b>Approved as {approved.key}.</b> Written to Jira and Confluence: </>
                    : <><b>Approved as {approved.key}.</b> {approved.writes.length} changes recorded for this demo company. Inside Jira, the same Approve writes the Jira and Confluence ones for real. </>}
                  <a href={`#city/${approved.key}`}>See it rise in the City →</a>
                  <ul>{approved.writes.map((w, i) => <li key={i}><span className="tag">{w.where}</span>{w.url ? <a href={w.url} onClick={e => { e.preventDefault(); openLink(w.url); }}>{w.what}</a> : w.what}</li>)}</ul>
                </div>
              ) : (
                <>
                  <span className="muted">{writeError ?? (inForge ? 'Nothing has been written yet. Change any assignee above, then approve: the epic and its stories are created in Jira, with the spec linked in Confluence.' : 'Nothing has been written yet. Change any assignee above, then approve.')}</span>
                  <button className="btn big" onClick={approve} disabled={writing}>{writing ? 'Writing to Jira…' : 'Approve and create'}</button>
                </>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

const EPIC_COLORS = ['#8fd3ff', '#4be3ac', '#e28bff', '#ffb547', '#ff8a7a', '#b4c7ff'];

// who does what, when: one lane per person, one column per sprint, a chip per story
function Board({ c, result, items, person, team }) {
  const ids = [...new Set(items.map(i => i.assignee).filter(Boolean))];
  const cols = result.sprints.length ? result.sprints : [{ name: 'Sprint 1' }];
  const load = id => items.filter(i => i.assignee === id).reduce((a, i) => a + i.points, 0);
  return (
    <div className="board">
      <div className="board-row board-headrow" style={{ gridTemplateColumns: `220px repeat(${cols.length}, 1fr)` }}>
        <span className="lbl">Who</span>
        {cols.map(s => <span key={s.name} className="lbl">{s.name}{s.from ? ` · ${fmt(s.from)}–${fmt(s.to)}` : ''}</span>)}
      </div>
      {ids.map(id => {
        const p = person(id), t = team(p.team), mine = items.filter(i => i.assignee === id);
        return (
          <div key={id} className="board-row" style={{ gridTemplateColumns: `220px repeat(${cols.length}, 1fr)` }}>
            <div className="lane-who">
              <Avatar name={p.name} team={t} size={26} />
              <div><b>{p.name}</b><span>{load(id)} pts · {p.role}</span></div>
            </div>
            {cols.map((_, si) => (
              <div key={si} className="lane-cell">
                {mine.filter(i => (i.sprint ?? 0) === si).map(i => (
                  <span key={i.id} className="chipx" style={{ '--e': EPIC_COLORS[i.epic % EPIC_COLORS.length], flexGrow: i.points }} title={`${i.title} · ${i.points} pts`}>
                    <b>{i.points}</b>{i.title}
                  </span>
                ))}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function writesFor(c, result, items, top) {
  const people = new Set(items.map(i => i.assignee));
  return [
    { where: 'Jira', what: `${result.epics.length} epics and ${items.length} stories with estimates and acceptance criteria` },
    { where: 'Jira', what: `${result.sprints.length} ${result.sprints.length === 1 ? 'sprint' : 'sprints'} filled, ${people.size} assignees set` },
    ...(top ? [{ where: 'Jira', what: `“Relates to” link to ${top.key} ${top.title}` }] : []),
    { where: 'Confluence', what: `Draft page “${result.confluence.title}”${top ? ` in the structure of “${top.confluence.title}”` : ''}` },
    { where: 'GitHub', what: `Issue for the release branch in ${top ? top.github.repo : 'the team repo'}` },
  ];
}

function Precedent({ c, p, e, others, team, poc }) {
  const members = e.members.map(id => c.people.find(x => x.id === id)).filter(Boolean);
  return (
    <div className="precedent">
      <div className="prec-top">
        <span className="eyebrow">Closest past feature</span>
        <a className="btn ghost sm" href={`#city/${e.id}`}>Show in City</a>
      </div>
      <h3>{e.url ? <a className="key" href={e.url} onClick={ev => { ev.preventDefault(); openLink(e.url); }} title="Open the epic in Jira">{e.key}</a> : <span className="key">{e.key}</span>} {e.title}</h3>
      <p className="dim">{p.why}. Shipped {e.outcome === 'late' ? 'late' : e.outcome === 'on-time' ? 'on time' : e.outcome} by {team.name}, {fmtRange(e)}.</p>
      <div className="prec-grid">
        {poc && <div><span className="lbl">Point of contact</span><div className="row"><Avatar name={poc.name} team={team} size={24} />{poc.name}{!poc.active && <em> (left)</em>}</div></div>}
        <div><span className="lbl">Team</span><div className="row">{members.map(m => <Avatar key={m.id} name={m.name} team={team} size={22} />)}</div></div>
        <div><span className="lbl">GitHub</span>{e.github.url ? <a href={e.github.url} target="_blank" rel="noreferrer" className="mono">{e.github.repo}#{e.github.issue}</a> : <span className="mono" title="Demo company: not a real repository">{e.github.repo}#{e.github.issue}</span>}<div className="mono small">{e.branch}</div></div>
        <div><span className="lbl">Confluence</span>{e.confluence.url ? <a href={e.confluence.url} onClick={ev => { ev.preventDefault(); openLink(e.confluence.url); }}>{e.confluence.title}</a> : <span>{e.confluence.title}</span>}</div>
      </div>
      {others.length > 0 && <p className="muted small">Also similar: {others.map(o => o.title).join(', ')}</p>}
    </div>
  );
}
const fmtRange = e => `${fmt(e.start)} – ${e.end ? fmt(e.end) : 'now'}`;

function ConfluenceDraft({ page }) {
  return (
    <details className="confluence">
      <summary><span className="tag">Confluence draft</span><b>{page.title}</b>{page.basedOn && <span className="muted"> · same structure as “{page.basedOn.title}”</span>}</summary>
      <div className="page">
        {page.sections.map(s => <div key={s.heading}><h4>{s.heading}</h4><p>{s.body}</p></div>)}
      </div>
    </details>
  );
}

function ExportMenu({ result, items, people, precedent }) {
  const [copied, setCopied] = useState(false);
  const md = () => toMarkdown(result, items, people, precedent);
  return (
    <div className="export">
      <button className="btn ghost sm" onClick={() => download(`${slug(result.title)}.csv`, toJiraCsv(result, items, people), 'text/csv')}>Jira CSV</button>
      <button className="btn ghost sm" onClick={() => download(`${slug(result.title)}.md`, md(), 'text/markdown')}>Markdown</button>
      <button className="btn ghost sm" onClick={async () => { const ok = await navigator.clipboard.writeText(md()).then(() => true, () => false); setCopied(ok ? 'Copied' : 'Use Markdown instead'); setTimeout(() => setCopied(false), 1800); }}>{copied || 'Copy'}</button>
    </div>
  );
}

function RiskCard({ c, result, items }) {
  const r = useMemo(() => risk(c, result, items), [c, result, items]);
  return (
    <div className={`risk ${r.level}`}>
      <div className="risk-dial" style={{ '--v': r.score }}><b>{r.score}</b><span>/100</span></div>
      <div>
        <p className="eyebrow">Delivery risk · {r.level}</p>
        {r.reasons.length ? <ul>{r.reasons.map((x, i) => <li key={i}><span className="mono">+{x.pts}</span>{x.text}</li>)}</ul> : <p className="dim">No warning signs: a precedent that shipped, work spread across people, small stories.</p>}
      </div>
    </div>
  );
}

function Idle({ c, onReopen }) {
  const recent = [...c.epics].sort((a, b) => b.start.localeCompare(a.start)).slice(0, 4);
  return (
    <div className="idle">
      <p className="eyebrow">How it plans</p>
      <ol>
        <li><b>Breaks the spec down</b> into epics and stories, each with the skills it needs, an estimate and acceptance criteria.</li>
        <li><b>Remembers.</b> Finds the past feature most like this one, with its point of contact, team, GitHub release branch and Confluence spec.</li>
        <li><b>Staffs it.</b> Scores people on skill, workload, leave and whether they built the precedent. Every pick has a reason.</li>
        <li><b>Waits for you.</b> Nothing reaches Jira or Confluence until you approve.</li>
      </ol>
      {c.plans?.length > 0 && <YourPlans c={c} onReopen={onReopen} />}
      <p className="eyebrow">Recently built here</p>
      <div className="recent">{recent.map(e => <a key={e.id} href={`#city/${e.id}`}><span className="key">{e.key}</span>{e.title}</a>)}</div>
    </div>
  );
}

// plans approved in this browser, newest first; "Open spec" puts the spec back in the editor
function YourPlans({ c, onReopen }) {
  const ago = iso => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  };
  return (
    <>
      <p className="eyebrow">Your approved plans</p>
      <div className="your-plans">
        {[...c.plans].reverse().slice(0, 5).map(p => (
          <div key={p.key} className="yp">
            <a href={`#city/${p.key}`}><span className="key">{p.key}</span>{p.title}</a>
            <span className="muted small">{p.points ? `${p.points} pts · ${p.people} people · ` : ''}{ago(p.at)}</span>
            {p.spec && <button className="btn ghost sm" onClick={() => onReopen(p.spec)}>Open spec</button>}
          </div>
        ))}
      </div>
    </>
  );
}
