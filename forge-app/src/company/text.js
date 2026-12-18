// The words Workverse writes into epics and stories, and the reading of them back. Kept in plain sentences a person
// would write anyway, so the epic reads well in Jira and the facts Jira has no field for can still be found.
import { doc, paragraph, heading } from '../drift/adf.js';

const link = (text, href) => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] });
const para = (...content) => ({ type: 'paragraph', content: content.map(c => (typeof c === 'string' ? { type: 'text', text: c } : c)) });

/**
 * Jira can't set when an issue was created or resolved, so the history the demo replays is written in a footer,
 * the same one the Site seeder uses: [seeded: reported <start> resolved <end>].
 */
export const seedFooter = (start, end) => `[seeded: reported ${start}${end ? ` resolved ${end}` : ''}]`;
const SEED = /\[seeded: reported ([^\]\s]+)(?: resolved ([^\]\s]+))?\]/;

const RELEASE = /Release branch (\S+) in (\S+)(?: · GitHub issue #(\d+))?(?: · (\d+) pull requests?)?/;

export function epicDescription(f, team, spec) {
  return doc(
    para(`${f.title}: the ${team.name} team's feature.`),
    para('Spec: ', link(spec.title, spec.url)),
    para(`Release branch ${f.github.branch} in ${f.github.repo} · GitHub issue #${f.github.issue} · ${f.github.prs} pull requests`),
    para(seedFooter(f.start, f.end)),
  );
}

export const storyDescription = f => doc(paragraph(`Part of ${f.title}.`));

/** A plan approved in Workverse: the epic says where it came from, and keeps the spec as it was written. */
export function planDescription({ title, spec, specPage, precedent, writes }) {
  return doc(
    para(`Planned in Workverse from the spec below${precedent ? `, using ${precedent.key} ${precedent.title} as the closest past feature` : ''}.`),
    ...(specPage ? [para('Confluence draft: ', link(specPage.title, specPage.url))] : []),
    para(`${writes} changes written on approval.`),
    heading('Spec as written', 3),
    ...spec.split(/\r?\n/).filter(l => l.trim()).map(l => paragraph(l)),
  );
}

// a paragraph's pieces run together; blocks go on their own lines
const textOf = node => {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const inline = node.type === 'paragraph' || node.type === 'heading';
  return (node.content ?? []).map(textOf).join(inline ? '' : '\n');
};

function linksOf(adf) {
  const out = [];
  const walk = n => {
    if (!n || typeof n !== 'object') return;
    for (const m of n.marks ?? []) if (m.type === 'link' && m.attrs?.href) out.push({ text: n.text ?? '', href: m.attrs.href });
    if (n.type === 'inlineCard' && n.attrs?.url) out.push({ text: '', href: n.attrs.url });
    for (const c of n.content ?? []) walk(c);
  };
  walk(adf);
  return out;
}

/** The Confluence page id in a page link, or null. */
export const pageIdOf = href => href?.match(/\/pages\/(\d+)/)?.[1] ?? href?.match(/[?&]pageId=(\d+)/)?.[1] ?? null;

/** What an epic's description says beyond what Jira has fields for. */
export function readEpicText(adf) {
  const text = textOf(adf);
  const seed = text.match(SEED);
  const rel = text.match(RELEASE);
  const spec = linksOf(adf).find(l => pageIdOf(l.href));
  const lines = text.split('\n');
  const at = lines.findIndex(l => /^spec as written$/i.test(l.trim()));
  const writes = text.match(/(\d+) changes written on approval/);
  return {
    start: seed?.[1] ?? null, end: seed?.[2] ?? null,
    branch: rel?.[1] ?? null, repo: rel?.[2] ?? null, issue: rel?.[3] ? Number(rel[3]) : null, prs: rel?.[4] ? Number(rel[4]) : null,
    specPageId: spec ? pageIdOf(spec.href) : null, specUrl: spec?.href ?? null,
    specText: at >= 0 ? lines.slice(at + 1).join('\n').trim() : null,
    writes: writes ? Number(writes[1]) : null,
  };
}
