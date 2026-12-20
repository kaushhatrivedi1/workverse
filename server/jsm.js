// Jira Service Management over REST with an API token (local web app).
// The Forge app uses requestJira instead; same data, no token.
import { issueKey } from './guard.js';
const env = k => process.env[k];
export const jsmConfigured = () => !!(env('JSM_SITE') && env('JSM_EMAIL') && env('JSM_TOKEN') && env('JSM_PROJECT'));

async function jira(pathname, init = {}) {
  const auth = Buffer.from(`${env('JSM_EMAIL')}:${env('JSM_TOKEN')}`).toString('base64');
  const res = await fetch(`https://${env('JSM_SITE').replace(/^https?:\/\//, '').replace(/\/$/, '')}${pathname}`, {
    ...init,
    headers: { authorization: `Basic ${auth}`, accept: 'application/json', 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) { const e = new Error(`Jira ${res.status}: ${(await res.text()).slice(0, 300)}`); e.status = 502; throw e; }
  return res.status === 204 ? null : res.json();
}

// Jira can't backdate issues, so the seeding script records the story's original times in a footer.
export function withSeedTimes(t) {
  const c = t.description?.match(/\[seeded: reported ([^\]\s]+)(?: resolved ([^\]\s]+))?\]/);
  if (!c) return t;
  return { ...t, created: c[1], resolved: c[2] ?? t.resolved, description: t.description.replace(c[0], '').trim() };
}

export function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(adfText).join(node.type === 'paragraph' ? '\n' : ' ').trim();
}

export async function fetchJsmTickets({ days = 90 } = {}) {
  const out = [];
  let nextPageToken;
  do {
    const r = await jira('/rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql: `project = "${env('JSM_PROJECT').replace(/["\\]/g, '')}" AND created >= -${days}d ORDER BY created ASC`, fields: ['summary', 'description', 'created', 'resolutiondate', 'status', 'reporter', 'priority'], maxResults: 100, nextPageToken }),
    });
    for (const i of r.issues) out.push(withSeedTimes({
      key: i.key, summary: i.fields.summary, description: adfText(i.fields.description),
      created: new Date(i.fields.created).toISOString(), resolved: i.fields.resolutiondate ? new Date(i.fields.resolutiondate).toISOString() : null,
      status: i.fields.status?.name, reporter: i.fields.reporter?.displayName, priority: i.fields.priority?.name,
    }));
    nextPageToken = r.nextPageToken;
  } while (nextPageToken);
  return out;
}

// Write the agent's decision back: link duplicates to the primary and explain on the primary ticket.
export async function applyIncident({ incident, techName }) {
  if (!jsmConfigured()) { const e = new Error('Connect JSM first (see SETUP.md)'); e.status = 400; throw e; }
  // these keys go into addresses, so they must be keys and nothing else
  issueKey(incident?.primary);
  if (!Array.isArray(incident.duplicates) || !Array.isArray(incident.tickets)) throw Object.assign(new Error('That incident is incomplete.'), { status: 400 });
  incident.duplicates.forEach(issueKey);
  for (const dup of incident.duplicates) {
    await jira('/rest/api/3/issueLink', { method: 'POST', body: JSON.stringify({ type: { name: 'Duplicate' }, inwardIssue: { key: dup }, outwardIssue: { key: incident.primary } }) });
  }
  const text = `Workverse: ${incident.tickets.length} tickets share one root cause: ${incident.title}. ${incident.why}.${techName ? ` Routed to ${techName}.` : ''}`;
  await jira(`/rest/api/3/issue/${incident.primary}/comment`, { method: 'POST', body: JSON.stringify({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }) });
  // assign the first report to the routed technician if they have a Jira account
  let assigned = null;
  if (techName) {
    const users = await jira(`/rest/api/3/user/search?query=${encodeURIComponent(techName)}`);
    const u = users.find(x => x.accountType === 'atlassian' && x.displayName === techName) ?? null;
    if (u) { await jira(`/rest/api/3/issue/${incident.primary}/assignee`, { method: 'PUT', body: JSON.stringify({ accountId: u.accountId }) }); assigned = techName; }
  }
  return { linked: incident.duplicates.length, commentedOn: incident.primary, assigned };
}

export async function createIssue({ summary, description, footer, priority }) {
  const content = [{ type: 'paragraph', content: [{ type: 'text', text: description }] }];
  if (footer) content.push({ type: 'paragraph', content: [{ type: 'text', text: footer }] });
  return jira('/rest/api/3/issue', { method: 'POST', body: JSON.stringify({ fields: {
    project: { key: env('JSM_PROJECT') }, issuetype: { name: env('JSM_ISSUE_TYPE') ?? '[System] Incident' }, summary,
    description: { type: 'doc', version: 1, content },
    ...(priority ? { priority: { name: priority } } : {}),
  } }) });
}

export async function resolveIssue(key) {
  const { transitions } = await jira(`/rest/api/3/issue/${key}/transitions`);
  const t = transitions.find(x => /resolve|done|close/i.test(x.name));
  if (t) await jira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: t.id } }) });
  return !!t;
}
