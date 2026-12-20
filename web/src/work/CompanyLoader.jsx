// Inside Jira, before the demo client is loaded: what each of its projects needs (a Jira project and a Confluence
// space), and a button for a Jira admin that writes the demo into them. Loading runs in short steps; this screen keeps
// asking for the next one and shows how far it got, so a slow site or a closed tab never leaves it half done.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { company } from './store.js';

export default function CompanyLoader() {
  const [choices, setChoices] = useState(null);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState(false);

  const look = () => api.companyChoices().then(r => {
    if (r.error) return setError(r.error);
    setChoices(r);
    setProgress(r.progress);
  }, e => setError(e.message));
  useEffect(() => { look(); }, []);

  async function load() {
    setBusy(true); setError(null);
    try {
      for (let i = 0; i < 200; i++) {
        const r = await api.loadCompany();
        if (r.error) throw new Error(r.error);
        setProgress(r);
        if (r.complete) { await company.refresh(); return; }
      }
      throw new Error('Loading is taking longer than expected. Click Load again to carry on.');
    } catch (e) { setError(e.message); look(); } finally { setBusy(false); }
  }

  if (!choices) return <div className="boot"><div className="boot-mark" /><span>{error ?? 'Checking Jira and Confluence…'}</span></div>;
  if (!choices.admin) {
    return (
      <div className="empty-hero loader">
        <p className="eyebrow">Nothing here yet</p>
        <h2>Workverse has no projects loaded.</h2>
        <p>Only a Jira admin can load them. Ask one to open this page.</p>
      </div>
    );
  }
  const missing = choices.projects.filter(p => !p.exists || !p.spaceExists);
  const started = progress && !progress.complete && progress.made > 0;
  return (
    <div className="empty-hero loader">
      <p className="eyebrow">Start here</p>
      <h2>One client, {choices.projects.length} projects, all in your Jira and Confluence.</h2>
      <p>{choices.client} is a made-up client with {choices.projects.length} projects under way at once. Each has its own people, tickets, specs, API file and meeting notes, and they depend on each other the way real projects do. Loading writes them into Jira and Confluence once. After that Workverse and Drift only read what is there, so any change you make shows up here.</p>
      <div className="note">
        <table className="checklist">
          <thead><tr><th>Project</th><th>Jira project</th><th>Confluence space</th></tr></thead>
          <tbody>{choices.projects.map(p => (
            <tr key={p.key}>
              <td title={p.about}><b>{p.name}</b></td>
              <td>{p.exists ? `✓ ${p.key}` : <>✗ create <b>{p.name}</b>, key <code>{p.key}</code></>}</td>
              <td>{p.spaceExists ? `✓ ${p.key}` : <>✗ create <b>{p.space}</b>, key <code>{p.key}</code></>}</td>
            </tr>
          ))}</tbody>
        </table>
        {missing.length > 0 && <p className="muted small">Make the Jira projects software projects (Scrum, team-managed). A space's key is under "More options" when you create it. <button className="link-btn" onClick={look}>Check again</button></p>}
      </div>
      {progress && (
        <div className="load-progress">
          <progress max={progress.total} value={progress.made} />
          <span className="muted small">{progress.step}: {progress.made} of {progress.total}</span>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
      <button className="btn big" onClick={load} disabled={busy || missing.length > 0}>
        {busy ? 'Loading…' : started ? 'Carry on loading' : `Load ${choices.client}`}
      </button>
      <span className="muted small">Takes a few minutes. Writes about 380 Jira issues, labelled workverse-demo, and 48 Confluence pages. Then Drift checks each project, which makes about 50 AI calls.</span>
    </div>
  );
}
