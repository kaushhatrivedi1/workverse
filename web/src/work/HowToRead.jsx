// "How to read this": a short picture guide over a 3D view. It opens by itself on the first visit, and the
// "How to read this" button opens it again. Each step has a small drawing, so the city makes sense in a few seconds.
import { useEffect, useState } from 'react';

const seen = id => { try { return localStorage.getItem(`guide:${id}`) === '1'; } catch { return true; } };
const remember = id => { try { localStorage.setItem(`guide:${id}`, '1'); } catch { /* private mode */ } };

export function useGuide(id) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!seen(id)) { const t = setTimeout(() => setOpen(true), 900); return () => clearTimeout(t); } }, [id]);
  return [open, () => setOpen(true), () => { remember(id); setOpen(false); }];
}

export function GuideButton({ onClick }) {
  return <button className="guide-btn" onClick={onClick}><span aria-hidden="true">?</span>How to read this</button>;
}

/** steps: [{ title, text, pic }] where pic is an svg drawing */
export function Guide({ title, steps, onClose }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const onKey = ev => {
      if (ev.key === 'Escape') onClose();
      if (ev.key === 'ArrowRight') setI(x => Math.min(steps.length - 1, x + 1));
      if (ev.key === 'ArrowLeft') setI(x => Math.max(0, x - 1));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [steps.length, onClose]);
  const s = steps[i], last = i === steps.length - 1;
  return (
    <div className="guide-scrim" onClick={onClose}>
      <div className="guide" role="dialog" aria-modal="true" aria-label={title} onClick={ev => ev.stopPropagation()}>
        <p className="eyebrow">{title} · {i + 1} of {steps.length}</p>
        <div className="guide-pic">{s.pic}</div>
        <h3 className="serif">{s.title}</h3>
        <p className="dim">{s.text}</p>
        <div className="guide-foot">
          <div className="dots">{steps.map((_, k) => <button key={k} className={k === i ? 'on' : ''} aria-label={`Step ${k + 1}`} onClick={() => setI(k)} />)}</div>
          <button className="btn ghost" onClick={onClose}>{last ? 'Close' : 'Skip'}</button>
          {!last && <button className="btn" onClick={() => setI(i + 1)}>Next</button>}
          {last && <button className="btn" onClick={onClose}>Explore the city</button>}
        </div>
      </div>
    </div>
  );
}

// small drawings, in the views' own colours
const Tower = ({ x, h, w = 22, col, beam, lit = 0.5 }) => (
  <g>
    {beam && <rect x={x + w / 2 - 2} y={8} width={4} height={118 - h - 8} fill={col} opacity=".55" rx="2" />}
    <rect x={x} y={118 - h} width={w} height={h} rx="2" fill="#1b2230" stroke={col} strokeWidth="1.5" />
    {Array.from({ length: Math.floor(h / 9) }, (_, r) => [0, 1].map(c => (
      <rect key={`${r}${c}`} x={x + 4 + c * 9} y={118 - h + 4 + r * 9} width={5} height={4} fill={r / (h / 9) > 1 - lit ? '#ffc77a' : '#2b3446'} />
    )))}
  </g>
);
const Ground = () => <rect x="0" y="118" width="300" height="2" fill="rgba(255,255,255,.18)" />;
const Note = ({ x, y, children, anchor = 'start' }) => <text x={x} y={y} fill="rgba(255,255,255,.75)" fontSize="10" textAnchor={anchor}>{children}</text>;

export const SPEC_STEPS = [
  {
    title: 'Each building is one Jira ticket',
    text: 'Tickets that build the same part of the spec stand on the same street. The street name is the spec section, for example "Pay an invoice". Bigger tickets make bigger buildings.',
    pic: <svg viewBox="0 0 300 130"><Ground /><Tower x={60} h={60} col="#8a94a8" /><Tower x={90} h={84} col="#8a94a8" /><Tower x={120} h={46} col="#8a94a8" /><Note x={110} y={128} anchor="middle">PAY AN INVOICE</Note><Note x={160} y={40}>ACME-4: one ticket</Note><path d="M158 37 112 44" stroke="rgba(255,255,255,.5)" /></svg>,
  },
  {
    title: 'The colour says if the ticket agrees with its documents',
    text: 'Green: the ticket matches the spec, the meeting notes and the API file. Amber: the documents leave a question open. Red, with a beam of light from the roof: the ticket says something a document contradicts. The roof edge and some lit offices take the same colour. Red tickets are the ones to fix before the sprint.',
    pic: <svg viewBox="0 0 300 130"><Ground /><Tower x={50} h={56} col="#3ee0a5" /><Tower x={130} h={56} col="#ffb547" /><Tower x={210} h={56} col="#ff5468" beam /><Note x={61} y={50} anchor="middle">Matches</Note><Note x={141} y={50} anchor="middle">Question</Note><Note x={252} y={74}>Contradicts</Note></svg>,
  },
  {
    title: 'The three landmarks are your documents',
    text: 'The hill is the Confluence spec, the sail hall is the meeting notes and the bridge is the API file. A line from a ticket to a landmark shows which document it disagrees with. Click a landmark to read that document.',
    pic: <svg viewBox="0 0 300 130"><Ground /><path d="M20 118 36 84h40l16 34Z" fill="#5b9dff" opacity=".35" stroke="#5b9dff" /><Note x={56} y={78} anchor="middle">Spec</Note><path d="M128 118q8-40 22-40q-6 20 0 40Zm22 0q8-34 20-34q-6 18 0 34Z" fill="#ffb547" opacity=".4" stroke="#ffb547" /><Note x={152} y={72} anchor="middle">Meeting notes</Note><path d="M222 118q28-46 56 0" fill="none" stroke="#35d6c6" strokeWidth="3" /><Note x={250} y={84} anchor="middle">API file</Note><Tower x={140} h={30} w={14} col="#ff5468" /><path d="M147 88C120 40 80 50 60 84" fill="none" stroke="#5b9dff" strokeDasharray="4 3" /></svg>,
  },
  {
    title: 'Click a building to see why',
    text: 'The card shows each problem with the exact words from the ticket and from the document. Each band of lit windows is one problem: click it to open that passage. Fixes are approved in the Drift inbox, and nothing changes a ticket without that click.',
    pic: <svg viewBox="0 0 300 130"><Ground /><Tower x={40} h={84} col="#ff5468" lit={1} /><rect x={40} y={52} width={22} height={14} fill="none" stroke="#fff" strokeWidth="1.5" rx="2" /><path d="M64 59h40" stroke="rgba(255,255,255,.6)" /><rect x={108} y={30} width={176} height={62} rx="8" fill="#141a26" stroke="rgba(255,255,255,.15)" /><Note x={118} y={48}>Differs from the API file</Note><text x={118} y={66} fill="#ff8a98" fontSize="10">Ticket: "returns invoiceId"</text><text x={118} y={82} fill="#7fe8da" fontSize="10">API file: "id"</text></svg>,
  },
];

export const CITY_STEPS = [
  {
    title: 'Each district is a team',
    text: 'The team\'s name is painted on its streets. Use the team buttons on the left to light up only one team.',
    pic: <svg viewBox="0 0 300 130"><Ground /><rect x="20" y="100" width="120" height="16" rx="3" fill="#4be3ac" opacity=".18" /><rect x="160" y="100" width="120" height="16" rx="3" fill="#8fb4ff" opacity=".18" /><Note x={80} y={112} anchor="middle">PAYMENTS</Note><Note x={220} y={112} anchor="middle">PLATFORM</Note><Tower x={40} h={60} col="#8a94a8" /><Tower x={80} h={44} col="#8a94a8" /><Tower x={190} h={70} col="#8a94a8" /><Tower x={230} h={36} col="#8a94a8" /></svg>,
  },
  {
    title: 'Each building is a feature',
    text: 'A feature is a Jira epic. Wider means more stories, taller means more effort, and each lit window is a ticket that was closed. A building with dark windows still has work left.',
    pic: <svg viewBox="0 0 300 130"><Ground /><Tower x={60} h={40} w={22} col="#8a94a8" lit={1} /><Tower x={130} h={90} w={22} col="#8a94a8" lit={0.4} /><Note x={71} y={70} anchor="middle">Small</Note><Note x={190} y={40}>More effort, taller</Note><Note x={190} y={70}>Lit window = closed ticket</Note></svg>,
  },
  {
    title: 'The roof colour is how it ended',
    text: 'Green: shipped on time. Amber: shipped late. Red: abandoned. Blue: still in progress. Hover a building to see its name and outcome.',
    pic: <svg viewBox="0 0 300 130"><Ground />{[['#4be3ac', 'On time'], ['#ffb547', 'Late'], ['#ff5b4a', 'Abandoned'], ['#8fd3ff', 'In progress']].map(([c, l], k) => <g key={l}><Tower x={30 + k * 70} h={56} col={c} /><rect x={30 + k * 70} y={60} width={22} height={4} fill={c} /><Note x={41 + k * 70} y={52} anchor="middle">{l}</Note></g>)}</svg>,
  },
  {
    title: 'Replay the year, then click to dig in',
    text: 'Press play at the bottom to watch the features go up month by month. Click any building to see who led it, its tickets, its release branch and its Confluence spec.',
    pic: <svg viewBox="0 0 300 130"><circle cx="40" cy="64" r="16" fill="#8fc7ff" /><path d="M35 56v16l13-8Z" fill="#0b1018" /><rect x="70" y="62" width="200" height="4" rx="2" fill="rgba(255,255,255,.2)" /><rect x="70" y="62" width="120" height="4" rx="2" fill="#8fc7ff" /><circle cx="190" cy="64" r="7" fill="#fff" /><Note x={70} y={90}>Jan</Note><Note x={270} y={90} anchor="end">Dec</Note></svg>,
  },
];
