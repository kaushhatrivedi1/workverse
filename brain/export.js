// Turn an approved or draft plan into files people already use:
// a CSV that Jira's "Import issues from CSV" understands, and a Markdown summary for a doc or a PR.

const csvCell = v => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// One row per epic, then one row per story linked to its epic by "Epic Link" (the epic's summary).
export function toJiraCsv(plan, items, people) {
  const name = id => people.find(p => p.id === id)?.name ?? '';
  const header = ['Issue Type', 'Summary', 'Description', 'Story Points', 'Assignee', 'Sprint', 'Epic Name', 'Epic Link', 'Labels'];
  const rows = [header];
  plan.epics.forEach(e => {
    rows.push(['Epic', e.title, e.goal ?? '', '', '', '', e.title, '', 'sitemind']);
  });
  items.forEach(i => {
    const epic = plan.epics[i.epic];
    const sprint = plan.sprints[i.sprint ?? 0]?.name ?? '';
    const description = (i.acceptance ?? []).map(a => `* ${a}`).join('\n');
    rows.push(['Story', i.title, description, i.points, name(i.assignee), sprint, '', epic?.title ?? '', (i.skills ?? []).join(' ')]);
  });
  return rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function toMarkdown(plan, items, people) {
  const name = id => people.find(p => p.id === id)?.name ?? 'Unassigned';
  const pts = items.reduce((a, i) => a + i.points, 0);
  const out = [`# ${plan.title}`, ''];
  if (plan.summary) out.push(plan.summary, '');
  out.push(`${plan.epics.length} epics, ${items.length} stories, ${pts} points, ${plan.sprints.length} sprint${plan.sprints.length === 1 ? '' : 's'}.`, '');
  const p = plan.precedents?.[0];
  if (p) out.push(`Closest past feature: **${p.epic?.key ?? p.key} ${p.epic?.title ?? p.title}**.`, '');
  plan.epics.forEach((e, ei) => {
    out.push(`## ${e.title}`, '', '| Story | Points | Who | Sprint |', '| --- | ---: | --- | --- |');
    items.filter(i => i.epic === ei).forEach(i => out.push(`| ${i.title.replace(/\|/g, '\\|')} | ${i.points} | ${name(i.assignee)} | ${plan.sprints[i.sprint ?? 0]?.name ?? ''} |`));
    out.push('');
  });
  if (plan.warnings?.length) out.push('## Availability', '', ...plan.warnings.map(w => `- ${w.text ?? w}`), '');
  return out.join('\n');
}

export function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'plan';
}
