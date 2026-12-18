// Each project's Confluence pages: the team page (the project, its people and their leave) and one spec per feature.
// Written as storage-format HTML; read back from the document format (ADF) Confluence returns, by table header,
// so a person can edit the tables in Confluence and Workverse follows.

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const table = (head, rows) => `<table><tbody><tr>${head.map(h => `<th><p>${esc(h)}</p></th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td><p>${esc(c)}</p></td>`).join('')}</tr>`).join('')}</tbody></table>`;

export const TEAM_HEAD = ['Team', 'Jira project', 'GitHub repository', 'Colour'];
export const PEOPLE_HEAD = ['Name', 'Role', 'Team', 'Skills', 'Capacity (points per sprint)', 'Time zone', 'Joined', 'Status', 'Jira user'];
export const LEAVE_HEAD = ['Person', 'From', 'To', 'Reason'];

export const skillsText = skills => Object.entries(skills).map(([k, v]) => `${k} ${v}`).join(', ');
export function parseSkills(text) {
  const out = {};
  for (const part of String(text ?? '').split(/[,;]/)) {
    const m = part.trim().match(/^(.+?)\s+([0-5])$/);
    if (m) out[m[1].trim().toLowerCase()] = Number(m[2]);
  }
  return out;
}

export const personRow = (p, teamName) => [p.name, p.role, teamName, skillsText(p.skills), String(p.capacity), p.tz, p.joined, p.active === false ? `Left ${p.left ?? ''}`.trim() : 'Active', p.jiraUser ?? ''];
export const leaveRow = l => [l.person, l.from, l.to, l.why];

/** A project's team page: the project, who is on it, and who is away. People edit these tables; Workverse follows. */
export function teamPageHtml(team, people, client) {
  return `<p>${esc(team.about ?? '')} One of the projects we run for ${esc(client)}. Workverse reads the tables on this page, so edit them here: `
    + 'add a row when someone joins, and set their status to "Left" and the date when they leave. Skills run from 1 to 5, and capacity is the story points they can take on in a two-week sprint.</p>'
    + `<h2>Project</h2>${table(TEAM_HEAD, [[team.name, team.project, team.repo, team.color]])}`
    + `<h2>People</h2>${table(PEOPLE_HEAD, people.map(p => personRow(p, team.name)))}`
    + `<h2>Leave</h2><p>The planner schedules around these dates and says so in each plan.</p>${table(LEAVE_HEAD, people.flatMap(p => p.leave.map(l => leaveRow({ person: p.name, ...l }))))}`;
}

export const specsHtml = (team, client) => `<p>The spec for every feature the ${esc(team.name)} project has built for ${esc(client)}, and for the release it is working on. Each one links to its epic in ${esc(team.project)}.</p>`;

export function specHtml(feature, team) {
  return `<p>${esc(team.name)} team · Jira epic and release branch: see the links on the epic.</p>`
    + feature.spec.sections.map(s => `<h2>${esc(s.heading)}</h2><p>${esc(s.text)}</p>`).join('');
}

// ---- reading ADF ----

// a paragraph's pieces run together; blocks inside a cell are joined with a space
const textOf = node => {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return ' ';
  const inline = node.type === 'paragraph' || node.type === 'heading';
  return (node.content ?? []).map(textOf).join(inline ? '' : ' ').trim();
};

/** Every table in a page, as { head: string[], rows: string[][] }. */
export function tablesOf(adf) {
  const out = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'table') {
      const rows = (node.content ?? []).filter(r => r.type === 'tableRow').map(r => (r.content ?? []).map(textOf));
      const first = node.content?.[0];
      const headed = first?.content?.every(c => c.type === 'tableHeader');
      out.push(headed ? { head: rows[0], rows: rows.slice(1) } : { head: rows[0] ?? [], rows: rows.slice(1) });
      return;
    }
    for (const c of node.content ?? []) walk(c);
  };
  walk(adf);
  return out;
}

const norm = s => String(s ?? '').trim().toLowerCase();
/** The first table whose header starts with these column names, as objects keyed by the given names. */
export function findTable(adf, head) {
  const t = tablesOf(adf).find(x => head.every((h, i) => norm(x.head[i]).startsWith(norm(h).split(' (')[0])));
  if (!t) return null;
  return t.rows.filter(r => r.some(c => c.trim())).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** Headings of a spec page, in order. */
export function headingsOf(adf) {
  const out = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'heading') { const t = textOf(node); if (t) out.push(t); return; }
    for (const c of node.content ?? []) walk(c);
  };
  walk(adf);
  return out;
}

// ---- changing a table in place ----

const cell = (type, text) => ({ type, attrs: {}, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text: String(text) }] : [] }] });
const row = cells => ({ type: 'tableRow', content: cells.map(t => cell('tableCell', t)) });

function editTable(adf, head, fn) {
  const copy = structuredClone(adf);
  let done = false;
  const walk = node => {
    if (done || !node || typeof node !== 'object') return;
    if (node.type === 'table') {
      const header = (node.content?.[0]?.content ?? []).map(textOf);
      if (head.every((h, i) => norm(header[i]).startsWith(norm(h).split(' (')[0]))) { fn(node); done = true; return; }
    }
    for (const c of node.content ?? []) walk(c);
  };
  walk(copy);
  if (!done) throw new Error(`The page has no table with the columns ${head.join(', ')}. Was it edited?`);
  return copy;
}

/** The page with one more row in the table that has these columns. */
export const addRow = (adf, head, values) => editTable(adf, head, t => { t.content.push(row(values)); });

/** The page with one cell changed, in the first row whose first column is `first`. */
export const setCell = (adf, head, first, column, value) => editTable(adf, head, t => {
  const col = head.indexOf(column);
  const r = t.content.slice(1).find(x => norm(textOf(x.content?.[0])) === norm(first));
  if (!r) throw new Error(`No row for ${first} on the page.`);
  while (r.content.length <= col) r.content.push(cell('tableCell', ''));
  r.content[col] = cell(r.content[col].type ?? 'tableCell', value);
});
