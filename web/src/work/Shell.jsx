import { useEffect, useState } from 'react';
import { Mark } from '../App.jsx';
import { company, useCompany, useCompanyStatus } from './store.js';
import { inForge, openLink } from '../api.js';
import CompanyLoader from './CompanyLoader.jsx';

const ALL_TABS = [
  ['plan', 'Plan', 'Spec in, staffed plan out'],
  ['people', 'People', 'Roster, skills, leave'],
  ['city', 'City', 'Every feature you have built'],
  ['spec', 'Spec City', 'Where tickets drift from the spec'],
  ['site/dime', 'Site', 'Hardware and IT in the building'],
];
// the same five pages locally and inside Jira; inside Jira every one of them reads Jira and Confluence
const TABS = ALL_TABS;

const typing = el => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

// 1–4 switch tabs, ? shows the shortcuts; ignored while typing in a field
function useShortcuts() {
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(document.activeElement)) return;
      const n = Number(e.key);
      if (n >= 1 && n <= TABS.length) { location.hash = TABS[n - 1][0]; return; }
      if (e.key === '?') setHelp(h => !h);
      if (e.key === 'Escape') setHelp(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return [help, setHelp];
}

export function Nav({ active }) {
  const [help, setHelp] = useShortcuts();
  return (
    <>
      <nav className="nav" aria-label="Workverse">
        {TABS.map(([href, label, hint], i) => (
          <a key={href} href={`#${href}`} className={active === href.split('/')[0] ? 'on' : ''} title={`${hint} (${i + 1})`}>{label}</a>
        ))}
      </nav>
      {help && <Shortcuts onClose={() => setHelp(false)} />}
    </>
  );
}

function Shortcuts({ onClose }) {
  const rows = [...TABS.map(([, label], i) => [String(i + 1), `Go to ${label}`]), ['Esc', 'Close a card or this panel'], ['↑ ↓ Enter', 'Pick a result in the City finder'], ['?', 'Show or hide shortcuts']];
  return (
    <div className="shortcuts" role="dialog" aria-label="Keyboard shortcuts" onClick={onClose}>
      <div onClick={e => e.stopPropagation()}>
        <p className="eyebrow">Keyboard shortcuts</p>
        {rows.map(([k, what]) => <div key={k} className="sc-row"><kbd>{k}</kbd><span>{what}</span></div>)}
      </div>
    </div>
  );
}

export function Shell({ active, children, wide, standalone }) {
  const c = useCompany();
  const status = useCompanyStatus();
  useEffect(() => { if (!standalone) company.ensure(); }, [standalone]);
  return (
    <div className={`shell ${wide ? 'wide' : ''}`}>
      <header className="shell-top">
        <a className="brand" href="#plan">
          <Mark />
          <div><h1>Workverse</h1><p>{c ? (inForge ? `${c.name} · ${c.teams.length} ${c.teams.length === 1 ? 'project' : 'projects'}` : c.name) : 'Your company, as a living twin'}</p></div>
        </a>
        <Nav active={active} />
        <div className="top-right">
          {inForge ? (c && (
            <>
              <span className="chip">From Jira and Confluence</span>
              <button className="btn ghost sm" onClick={company.refresh} disabled={status.phase === 'refreshing'}>{status.phase === 'refreshing' ? 'Reading…' : 'Reload'}</button>
            </>
          )) : c ? (
            <>
              <span className="chip demo">Demo company</span>
              <button className="btn ghost sm" onClick={() => confirm('Reset the demo company? Plans you approved here are cleared.') && company.loadDemo()}>Reset</button>
            </>
          ) : <button className="btn sm" onClick={company.loadDemo}>Load demo company</button>}
        </div>
      </header>
      {standalone || (c && !(inForge && status.phase === 'error')) ? children : inForge ? <InJira status={status} /> : <Empty />}
    </div>
  );
}

// inside Jira: reading, nothing loaded yet, or something went wrong
function InJira({ status }) {
  if (status.phase === 'none') return <CompanyLoader />;
  if (status.phase === 'error') {
    return (
      <div className="empty-hero">
        <p className="eyebrow">Couldn't read the company</p>
        <h2>{status.error}</h2>
        <button className="btn" onClick={company.refresh}>Try again</button>
      </div>
    );
  }
  return <div className="boot"><div className="boot-mark" /><span>Reading Jira and Confluence…</span></div>;
}

function Empty() {
  return (
    <div className="empty-hero">
      <p className="eyebrow">Start here</p>
      <h2>See your company as one living model: its people, its work and its place.</h2>
      <p>Load a demo company with four teams, fourteen people, a year of Jira history, GitHub release branches and Confluence specs. Then paste any feature spec and watch it become a staffed sprint.</p>
      <button className="btn big" onClick={company.loadDemo}>Load demo company</button>
      <span className="muted">One click. Nothing leaves your browser.</span>
    </div>
  );
}

export const Avatar = ({ name, size = 28, team }) => (
  <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, '--t': team?.color ?? 'var(--line)' }} title={name}>
    {name.split(' ').map(s => s[0]).join('').slice(0, 2)}
  </span>
);
