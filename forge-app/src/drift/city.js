// The Spec City's data: spec sections as districts, tickets as buildings, open gaps on each building.
// Plain data, so the Forge page and the local demo build it the same way.
import { hoursSaved } from './cost.js';

const SEVERITY = { meeting_change: 3, contract_mismatch: 3, spec_mismatch: 3, demo_gap: 2, unknown: 1 };

/**
 * @param {{ links: object[], findings: object[], tickets: Map<string, { summary: string, done?: boolean }> }} input
 */
export function cityData({ links, findings, tickets }) {
  const open = findings.filter(f => f.status === 'open');
  const bySection = new Map();
  for (const l of links) {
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
    const link = links.find(l => l.issueKey === key);
    const spec = link?.pageUrl ? { title: link.heading ? `${link.pageTitle} · ${link.heading}` : link.pageTitle, url: link.pageUrl } : null;
    return { key, spec, summary: t.summary ?? key, done: Boolean(t.done), size: Math.min(12, Math.max(3, Math.round((t.summary?.length ?? 30) / 8))), state: worst >= 3 ? 'contradicts' : worst ? 'question' : 'aligned', gaps, hours: gaps.reduce((s, g) => s + g.hours, 0) };
  };
  const num = k => Number(k.split('-').pop());
  const sections = [...bySection].map(([name, keys]) => ({ name, tickets: [...keys].sort((a, b) => num(a) - num(b)).map(building) }));
  const all = sections.flatMap(s => s.tickets);
  return {
    sections,
    totals: { tickets: all.length, aligned: all.filter(t => t.state === 'aligned').length, gaps: all.reduce((s, t) => s + t.gaps.length, 0), hours: all.reduce((s, t) => s + t.hours, 0) },
  };
}
