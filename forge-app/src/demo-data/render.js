// Turns the demo story into what Confluence and Jira accept.
import { bullets, doc, heading, paragraph } from '../drift/adf.js';

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Page blocks to Confluence storage format. */
export function pageHtml(blocks) {
  return blocks.map(b => {
    if (b.h) return `<h2>${esc(b.h)}</h2>`;
    if (b.p) return `<p>${esc(b.p)}</p>`;
    if (b.ul) return `<ul>${b.ul.map(t => `<li><p>${esc(t)}</p></li>`).join('')}</ul>`;
    if (b.tasks) return `<ac:task-list>${b.tasks.map(t => `<ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>${esc(t)}</ac:task-body></ac:task>`).join('')}</ac:task-list>`;
    throw new Error(`Unknown block ${JSON.stringify(b)}`);
  }).join('');
}

/** Page blocks to the document format Confluence gives back when the page is read. */
export const pageAdf = blocks => doc(...blocks.map(b => {
  if (b.h) return heading(b.h, 2);
  if (b.p) return paragraph(b.p);
  return bullets(b.ul ?? b.tasks);
}));

/** Page blocks to plain text, for checking quotes against. */
export const pageText = blocks => blocks.flatMap(b => b.h ?? b.p ?? b.ul ?? b.tasks).join('\n');

export const ticketDescription = t => doc(paragraph(t.story), heading('Acceptance criteria'), bullets(t.ac));
export const ticketText = t => [t.summary, t.story, ...t.ac].join('\n').replace(/`/g, '');
