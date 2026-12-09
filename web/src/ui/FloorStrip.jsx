export default function FloorStrip({ site, ix, state, focus, onFocus }) {
  const per = new Map();
  for (const t of state.tickets) { const l = ix.rooms.get(t.pin?.roomId)?.level; if (l) per.set(l, (per.get(l) ?? 0) + 1); }
  const faultLevels = new Set(state.incidents.flatMap(i => i.levels));
  const max = Math.max(1, ...per.values());
  const floors = [...site.floors].sort((a, b) => b.level - a.level);
  return (
    <nav className="floors" aria-label="Floors">
      <button className={`fl all ${focus == null ? 'on' : ''}`} onClick={() => onFocus(null)}>All</button>
      {floors.map(f => {
        const n = per.get(f.level) ?? 0;
        return (
          <button key={f.id} className={`fl ${focus === f.level ? 'on' : ''} ${faultLevels.has(f.level) ? 'fault' : ''}`} onClick={() => onFocus(focus === f.level ? null : f.level)} title={`${f.name}: ${n} open tickets`}>
            <span className="lv">{f.level}</span>
            <span className="bar"><i style={{ width: `${(n / max) * 100}%` }} /></span>
          </button>
        );
      })}
    </nav>
  );
}
