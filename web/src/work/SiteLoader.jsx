// Inside Jira, when Site has no building yet: a button for a Jira admin that stores the client's office and writes its
// help desk tickets into a Jira project. Works in short steps, like CompanyLoader.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Shell } from './Shell.jsx';

export default function SiteLoader({ reason, onLoaded }) {
  const [choices, setChoices] = useState(null);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState(false);

  const look = () => api.siteChoices().then(r => {
    if (r.error) return setError(r.error);
    setChoices(r); setProgress(r.progress);
  }, e => setError(e.message));
  useEffect(() => { look(); }, []);

  async function load() {
    setBusy(true); setError(null);
    try {
      for (let i = 0; i < 60; i++) {
        const r = await api.loadSampleSite();
        if (r.error) throw new Error(r.error);
        setProgress(r);
        if (r.complete) return onLoaded();
      }
      throw new Error('Loading is taking longer than expected. Click Load again to carry on.');
    } catch (e) { setError(e.message); look(); } finally { setBusy(false); }
  }

  if (!choices) return <Shell active="site" standalone><div className="boot"><div className="boot-mark" /><span>{error ?? 'Checking Jira…'}</span></div></Shell>;
  if (!choices.admin) {
    return (
      <Shell active="site" standalone>
        <div className="empty-hero loader">
          <p className="eyebrow">Site</p>
          <h2>There is no building here for you.</h2>
          <p>Either none has been loaded, or you don't have access to the service project its tickets come from. Ask a Jira admin.</p>
        </div>
      </Shell>
    );
  }
  const { desk } = choices;
  const loaded = progress?.complete; // the building was loaded before, so something else is wrong: say what
  return (
    <Shell active="site" standalone>
      <div className="empty-hero loader">
        <p className="eyebrow">Site</p>
        <h2>Harbourline's office, with its help desk tickets pinned to the rooms.</h2>
        <p>Loading stores a 23-floor building in the app and writes 90 days of service tickets into Jira. After that Site reads the tickets from Jira, so a new ticket shows up in the building.</p>
        <p className="muted small">{desk.exists ? `✓ Jira project ${desk.key} is ready.` : <>✗ Create the Jira project <b>{desk.name}</b>, key <code>{desk.key}</code>. A service management project is best; any project works. <button className="link-btn" onClick={look}>Check again</button></>}</p>
        {loaded && <p className="error-text">{reason}</p>}
        {progress && !loaded && (
          <div className="load-progress">
            <progress max={progress.total} value={progress.made} />
            <span className="muted small">{progress.step}: {progress.made} of {progress.total}</span>
          </div>
        )}
        {error && <p className="error-text">{error}</p>}
        {!loaded && <button className="btn big" onClick={load} disabled={busy || !desk.exists}>{busy ? 'Loading…' : progress?.made ? 'Carry on loading' : 'Load the sample building'}</button>}
        <span className="muted small">Takes about a minute and writes 72 Jira issues, labelled workverse-demo. You can also <a href="#build">add your own building</a> from its floor plans.</span>
      </div>
    </Shell>
  );
}
