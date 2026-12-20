// The Spec City's data: spec sections as districts, tickets as buildings, open gaps on each building.
// Plain data, so the Forge page and the local demo build it the same way.
import { hoursSaved } from './cost.js';

const SEVERITY = { meeting_change: 3, contract_mismatch: 3, spec_mismatch: 3, demo_gap: 2, unknown: 1 };

/**
 * @param {{ links: object[], findings: object[], tickets: Map<string, { summary: string, done?: boolean }> }} input
 */
export function cityData({ links, findings, tickets }) {
  const open = findings.filter(f => f.status === 'open');
  // A ticket can answer to another project's spec as well as its own. It stands once, in the spec most tickets here
  // use, so its gaps aren't counted twice; the other specs are named on its card.
  const uses = new Map();
  for (const l of links) uses.set(l.pageId, (uses.get(l.pageId) ?? 0) + 1);
  const home = new Map();
  for (const l of links) if (!home.has(l.issueKey) || uses.get(l.pageId) > uses.get(home.get(l.issueKey))) home.set(l.issueKey, l.pageId);
  const own = links.filter(l => l.pageId === home.get(l.issueKey));
  const bySection = new Map();
  for (const l of own) {
    const name = l.heading ?? l.pageTitle ?? 'Whole page';
    if (!bySection.has(name)) bySection.set(name, new Set());
    bySection.get(name).add(l.issueKey);
  }
  // tickets with gaps but no link still show, in their own district
  const linked = new Set(links.map(l => l.issueKey));
  const loose = [...new Set(open.map(f => f.issueKey))].filter(k => !linked.has(k));
  if (loose.length) bySection.set('No spec linked', new Set(loose));

  const building = key => {
    const gaps = open.filter(f => f.issueKey === key).map(f => ({
      id: f.id, type: f.type, summary: f.summary, confidence: f.confidence, hours: hoursSaved(f), answered: Boolean(f.answer),
      quote: f.evidence.find(e => e.from !== 'ticket')?.quote ?? f.evidence[0]?.quote, source: f.evidence.find(e => e.from !== 'ticket')?.sourceUrl,
      evidence: f.evidence.map(e => ({ from: e.from, quote: e.quote, url: e.sourceUrl })),
    })).sort((a, b) => SEVERITY[b.type] - SEVERITY[a.type]);
    const worst = gaps.filter(g => g.confidence !== 'low').reduce((m, g) => Math.max(m, SEVERITY[g.type]), 0);
    const t = tickets.get(key) ?? {};
    const named = l => ({ title: l.heading ? `${l.pageTitle} · ${l.heading}` : l.pageTitle, url: l.pageUrl });
    const link = own.find(l => l.issueKey === key);
    const spec = link?.pageUrl ? named(link) : null;
    const also = links.filter(l => l.issueKey === key && l.pageId !== home.get(key) && l.pageUrl).map(named);
    return { key, spec, ...(also.length ? { also } : {}), summary: t.summary ?? key, done: Boolean(t.done), size: Math.min(12, Math.max(3, Math.round((t.summary?.length ?? 30) / 8))), state: worst >= 3 ? 'contradicts' : worst ? 'question' : 'aligned', gaps, hours: gaps.reduce((s, g) => s + g.hours, 0) };
  };
  const num = k => Number(k.split('-').pop());
  const sections = [...bySection].map(([name, keys]) => ({ name, tickets: [...keys].sort((a, b) => num(a) - num(b)).map(building) }));
  const all = sections.flatMap(s => s.tickets);
  return {
    sections,
    totals: { tickets: all.length, aligned: all.filter(t => t.state === 'aligned').length, gaps: all.reduce((s, t) => s + t.gaps.length, 0), hours: all.reduce((s, t) => s + t.hours, 0) },
  };
}

/**
 * The project the city shows. One that was asked for, as from "Open in 3D" in its Drift inbox, must have linked
 * tickets: showing another project's city instead would look like this one's. With nothing asked, the busiest.
 * @param {Map<string, number>} counts linked tickets by project key
 * @param {unknown} wanted
 */
export function pickProject(counts, wanted) {
  if (typeof wanted === 'string' && wanted) {
    if (!counts.has(wanted)) throw new Error(`No tickets in ${wanted} are linked to a spec yet. Open its Drift inbox and load the demo data, or link a ticket to a spec.`);
    return wanted;
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
