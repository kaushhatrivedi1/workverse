import { Mark } from '../App.jsx';
import { company, useCompany } from './store.js';

const TABS = [
  ['plan', 'Plan', 'Spec in, staffed plan out'],
  ['people', 'People', 'Roster, skills, leave'],
  ['city', 'City', 'Every feature you have built'],
  ['site/dime', 'Site', 'Hardware and IT in the building'],
];

export function Nav({ active }) {
  return (
    <nav className="nav" aria-label="Workverse">
      {TABS.map(([href, label, hint]) => (
        <a key={href} href={`#${href}`} className={active === href.split('/')[0] ? 'on' : ''} title={hint}>{label}</a>
      ))}
    </nav>
  );
}

export function Shell({ active, children, wide }) {
  const c = useCompany();
  return (
    <div className={`shell ${wide ? 'wide' : ''}`}>
      <header className="shell-top">
        <a className="brand" href="#plan">
          <Mark />
          <div><h1>Workverse</h1><p>{c ? c.name : 'Your company, as a living twin'}</p></div>
        </a>
        <Nav active={active} />
        <div className="top-right">
          {c ? (
            <>
              <span className="chip demo">Demo company</span>
              <button className="btn ghost sm" onClick={() => confirm('Reset the demo company? Plans you approved here are cleared.') && company.loadDemo()}>Reset</button>
            </>
          ) : <button className="btn sm" onClick={company.loadDemo}>Load demo company</button>}
        </div>
      </header>
      {c ? children : <Empty />}
    </div>
  );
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
