import { useRef, useState } from 'react';
import { CATEGORY_ICON, ago, clock } from '../model.js';
import { api } from '../api.js';

export default function Inspector({ site, ix, analysis, state, time, selection, onSelect, onClose, onScans }) {
  if (!selection) return null;
  let body = null;
  if (selection.type === 'incident') body = <IncidentView ix={ix} analysis={analysis} id={selection.id} time={time} onSelect={onSelect} source={analysis.source} />;
  if (selection.type === 'ticket') body = <TicketView ix={ix} analysis={analysis} k={selection.key} time={time} onSelect={onSelect} />;
  if (selection.type === 'room') body = <RoomView ix={ix} analysis={analysis} state={state} id={selection.roomId} time={time} onSelect={onSelect} site={site} onScans={onScans} />;
  if (selection.type === 'asset') body = <AssetView ix={ix} analysis={analysis} id={selection.assetId} onSelect={onSelect} />;
  return (
    <aside className="rail right inspector" key={JSON.stringify(selection)}>
      <button className="close" onClick={onClose} aria-label="Close">×</button>
      {body}
    </aside>
  );
}

function TicketRow({ t, time, onSelect, tag }) {
  return (
    <button className="trow" onClick={() => onSelect({ type: 'ticket', key: t.key, roomId: t.pin?.roomId })}>
      <span className="mono k">{t.key}</span>
      <span className="s">{t.summary}</span>
      <span className="t">{tag ?? ago(time - Date.parse(t.created))}</span>
    </button>
  );
}

function IncidentView({ ix, analysis, id, time, onSelect, source }) {
  const inc = analysis.incidents.find(i => i.id === id);
  const [applied, setApplied] = useState(null);
  if (!inc) return null;
  const asset = inc.rootCause && ix.assets.get(inc.rootCause.assetId);
  const tech = inc.routing?.techId && ix.techs.get(inc.routing.techId);
  const repeat = asset && ix.repeatAssets.get(asset.id);
  // demo tickets live only in this browser: show exactly what would be written instead of writing it
  const preview = () => {
    const keys = inc.tickets;
    const main = keys[0];
    setApplied(`Demo preview: would link ${Math.max(0, keys.length - 1)} duplicates to ${main}${tech ? `, comment with the root cause, and assign it to ${tech.name}` : ' and comment with the root cause'}. Nothing was written.`);
  };
  const apply = () => api.apply({ incident: inc, techName: tech?.name }).then(r => setApplied(`Linked ${r.linked} duplicates to ${r.commentedOn}${r.assigned ? `, assigned to ${r.assigned}` : ''}`)).catch(e => setApplied(e.message));
  return (
    <>
      <div className={`eyebrow ${inc.category}`}>{CATEGORY_ICON[inc.category]} incident · {inc.id}</div>
      <h2>{asset ? asset.name : inc.title}</h2>
      <div className="big-eq"><b>{inc.tickets.length}</b> tickets <span>→</span> <b className="hot">1</b> {asset ? 'failing asset' : 'shared cause'}</div>
      <section>
        <h3>Why Workverse thinks so</h3>
        <p>{inc.why}.</p>
        <p className="muted">{inc.story}</p>
        {inc.rootCause && <div className="conf"><span style={{ width: `${inc.rootCause.confidence * 100}%` }} /><em>{Math.round(inc.rootCause.confidence * 100)}% confident</em></div>}
        {repeat && <p className="repeat-note">{asset.key} has failed {repeat.count} times in 90 days. {repeat.why.split('; ')[1]}.</p>}
      </section>
      {inc.nextStep && inc.status === 'open' && (
        <section>
          <h3>Suggested first step</h3>
          <p>{inc.nextStep}</p>
        </section>
      )}
      {inc.routing && (
        <section>
          <h3>Routed to</h3>
          {tech ? <div className="tech"><i /><div><b>{tech.name}</b><p>{inc.routing.why.replace(tech.name + ' ', '')}</p></div></div> : <p>{inc.routing.why}</p>}
          {inc.routing.options?.length > 1 && <p className="muted">Next closest: {inc.routing.options.slice(1).map(o => `${ix.techs.get(o.techId).name} (${o.walkM} m)`).join(', ')}</p>}
        </section>
      )}
      <section>
        <h3>Tickets · first report kept, {inc.duplicates.length} linked as duplicates</h3>
        {inc.tickets.map((k, n) => <TicketRow key={k} t={ix.tickets.get(k)} time={time} onSelect={onSelect} tag={n === 0 ? 'primary' : 'duplicate'} />)}
      </section>
      <div className="actions">
        {source === 'jsm'
          ? <button className="btn" onClick={apply}>Link duplicates and assign in Jira</button>
          : <button className="btn" onClick={preview}>Preview the Jira changes</button>}
        {source !== 'jsm' && !applied && <span className="muted">These are demo tickets, so nothing is written. Inside Jira, this button links the real tickets and assigns them.</span>}
        {applied && <span className="muted">{applied}</span>}
      </div>
    </>
  );
}

function TicketView({ ix, analysis, k, time, onSelect }) {
  const t = ix.tickets.get(k);
  if (!t) return null;
  const room = ix.rooms.get(t.pin?.roomId);
  const incId = ix.incidentOf.get(k);
  return (
    <>
      <div className="eyebrow">{t.key} · {t.status} · {t.priority}</div>
      <h2>{t.summary}</h2>
      <p className="quote">“{t.description}”</p>
      <p className="muted">{t.reporter} · {clock(t.created)} ({ago(time - Date.parse(t.created))})</p>
      <section>
        <h3>Where</h3>
        {room ? (
          <button className="place" onClick={() => onSelect({ type: 'room', roomId: room.id })}><b>{room.name}</b><span>Level {room.level} · {room.type}</span></button>
        ) : <p>Not placed: {t.pin.why}.</p>}
        {room && <p className="muted">Pinned because it {t.pin.why} · {Math.round(t.pin.confidence * 100)}% confident</p>}
      </section>
      {incId && (
        <section>
          <h3>Part of</h3>
          <button className="place fault" onClick={() => onSelect({ type: 'incident', id: incId })}><b>{analysis.incidents.find(i => i.id === incId).title}</b><span>{incId}</span></button>
        </section>
      )}
    </>
  );
}

function RoomView({ site, ix, analysis, state, id, time, onSelect, onScans }) {
  const room = ix.rooms.get(id);
  if (!room) return null;
  const now = state.tickets.filter(t => t.pin?.roomId === id);
  const history = analysis.tickets.filter(t => t.pin?.roomId === id && !now.includes(t));
  const serving = site.assets.filter(a => a.serves?.includes(id));
  return (
    <>
      <div className="eyebrow">Level {room.level} · {room.wing} wing</div>
      <h2>{room.name}</h2>
      <p className="muted">{room.type} · {Math.round(room.area)} m²</p>
      <section>
        <h3>Open now ({now.length})</h3>
        {now.length ? now.map(t => <TicketRow key={t.key} t={t} time={time} onSelect={onSelect} />) : <p className="muted">Nothing open here.</p>}
      </section>
      {history.length > 0 && <section><h3>Earlier ({history.length})</h3>{history.map(t => <TicketRow key={t.key} t={t} time={time} onSelect={onSelect} />)}</section>}
      <ScanPanel site={site} room={room} onScans={onScans} />
      <section>
        <h3>Served by</h3>
        <div className="assets">{serving.map(a => <button key={a.id} className="asset" onClick={() => onSelect({ type: 'asset', assetId: a.id })}><span className="mono">{a.key}</span>{a.name}</button>)}</div>
      </section>
    </>
  );
}

function AssetView({ ix, analysis, id, onSelect }) {
  const a = ix.assets.get(id);
  if (!a) return null;
  const incs = analysis.incidents.filter(i => i.rootCause?.assetId === id);
  const repeat = ix.repeatAssets.get(id);
  return (
    <>
      <div className="eyebrow">{a.type} · {a.key}</div>
      <h2>{a.name}</h2>
      <p className="muted">Level {a.level} · installed {a.installed} · serves {a.serves.length} rooms</p>
      {repeat && <p className="repeat-note">Repeat failure: {repeat.why}.</p>}
      <section>
        <h3>Incidents caused ({incs.length})</h3>
        {incs.length ? incs.map(i => (
          <button key={i.id} className="trow" onClick={() => onSelect({ type: 'incident', id: i.id })}>
            <span className="mono k">{i.id}</span><span className="s">{i.tickets.length} tickets · {i.status}</span><span className="t">{new Date(i.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
          </button>
        )) : <p className="muted">None in the last 90 days.</p>}
      </section>
    </>
  );
}

function ScanPanel({ site, room, onScans }) {
  const scan = site.scans?.[room.id];
  const [busy, setBusy] = useState(null);
  const input = useRef();
  const upload = async file => {
    if (!file) return;
    setBusy(`Uploading ${file.name}…`);
    try { onScans((await api.uploadScan(site.id, room.id, file)).scans); setBusy(null); } catch (e) { setBusy(e.message); }
  };
  const place = async patch => { try { onScans((await api.placeScan(site.id, room.id, patch)).scans); } catch (e) { setBusy(e.message); } };
  return (
    <section className="scan">
      <h3>Room scan</h3>
      {scan ? (
        <>
          <p className="muted">{scan.name} · {scan.format.toUpperCase()} · added {new Date(scan.added).toLocaleDateString()}</p>
          <div className="scan-tools">
            <button className="btn ghost" onClick={() => place({ rotationY: (scan.rotationY ?? 0) - Math.PI / 2 })}>Rotate ⟲</button>
            <button className="btn ghost" onClick={() => place({ rotationY: (scan.rotationY ?? 0) + Math.PI / 2 })}>Rotate ⟳</button>
            <button className="btn ghost" onClick={() => place({ scale: scan.scale ? null : 1 })}>{scan.scale ? 'Fit to room' : 'True scale'}</button>
          </div>
          <div className="scan-nudge">
            {[['←', -0.5, 0], ['→', 0.5, 0], ['↑', 0, -0.5], ['↓', 0, 0.5]].map(([l, dx, dz]) => (
              <button key={l} onClick={() => place({ offset: [(scan.offset?.[0] ?? 0) + dx, (scan.offset?.[1] ?? 0) + dz] })}>{l}</button>
            ))}
            <span className="muted">nudge 0.5 m</span>
            <button className="link danger-link" onClick={() => place({ remove: true })}>Remove</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Walk the room with an iPhone or iPad (RoomPlan apps such as Polycam or 3D Scanner App) and export USDZ or GLB. It drops into this room at real scale.</p>
          <button className="drop small" onClick={() => input.current.click()}>
            <b>Attach a scan</b><span>USDZ, GLB, glTF, OBJ or PLY</span>
          </button>
          <input ref={input} type="file" hidden accept=".usdz,.glb,.gltf,.obj,.ply" onChange={e => upload(e.target.files[0])} />
        </>
      )}
      {busy && <p className="muted">{busy}</p>}
    </section>
  );
}
