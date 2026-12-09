import { useMemo, useState } from 'react';

// One box to jump to a room ("712"), a ticket ("SM-104"), an asset ("SW-7E") or a floor ("floor 9").
export default function Search({ ix, onSelect, onFocus }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const out = [];
    const fm = s.match(/^(?:floor|level|l)\s*(\d{1,2})$/);
    if (fm) out.push({ kind: 'Floor', label: `Level ${fm[1]}`, go: () => onFocus(Number(fm[1])) });
    for (const r of ix.rooms.values()) if (r.name.toLowerCase().includes(s)) out.push({ kind: 'Room', label: r.name, sub: `Level ${r.level}`, go: () => onSelect({ type: 'room', roomId: r.id }) });
    for (const a of ix.assets.values()) if (a.key.toLowerCase().includes(s) || a.name.toLowerCase().includes(s)) out.push({ kind: 'Asset', label: a.key, sub: a.name, go: () => onSelect({ type: 'asset', assetId: a.id }) });
    for (const t of ix.tickets.values()) if (t.key.toLowerCase().includes(s) || t.summary.toLowerCase().includes(s)) out.push({ kind: 'Ticket', label: t.key, sub: t.summary, go: () => onSelect({ type: 'ticket', key: t.key, roomId: t.pin?.roomId }) });
    return out.slice(0, 8);
  }, [q, ix]);
  const pick = r => { r.go(); setQ(''); setOpen(false); };
  return (
    <div className="search">
      <input value={q} placeholder="Find a room, ticket or asset" onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={e => { if (e.key === 'Enter' && results[0]) pick(results[0]); if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); } }} />
      {open && results.length > 0 && (
        <div className="search-results">
          {results.map((r, i) => <button key={i} onMouseDown={() => pick(r)}><span className="kind">{r.kind}</span><b>{r.label}</b>{r.sub && <span className="sub">{r.sub}</span>}</button>)}
        </div>
      )}
    </div>
  );
}
