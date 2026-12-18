// Workverse on Forge: the same brain as the local app, with Jira as the ticket source
// and Forge storage holding the building model.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { analyze, pin, indexSite } from './brain/agent.js';
import { adfText, withSeedTimes } from './jira-text.js';
import { specCity } from './inbox/city-resolver.js';
import { defineCompany } from './company/resolver.js';
import { siteState } from './company/site.js';
import { kvsBackend } from './drift/kvs-backend.js';
import { checkBuilding, planKeyOf, projectKeyOf, siteAccess, siteIdOf } from './site-access.js';

// Every Jira call here runs as the person using the page or asking the agent, so Jira applies their own permissions
const asPerson = (path, init) => api.asUser().requestJira(path, init);
const access = siteAccess(asPerson);
// a write Jira refuses must not look like it worked
async function send(path, method, body, what) {
  const res = await asPerson(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${what} failed (${res.status}). You may not have permission to do this in Jira.`);
}

const SAMPLE = 'dime'; // the id of the sample building (company/site.js)
const CHUNK = 200_000; // KVS values are capped at 240 KiB

async function putBig(key, value) {
  const s = JSON.stringify(value);
  const n = Math.ceil(s.length / CHUNK);
  for (let i = 0; i < n; i++) await kvs.set(`${key}#${i}`, s.slice(i * CHUNK, (i + 1) * CHUNK));
  await kvs.set(`${key}#n`, n);
}
async function getBig(key) {
  const n = await kvs.get(`${key}#n`);
  if (!n) return null;
  let s = '';
  for (let i = 0; i < n; i++) s += await kvs.get(`${key}#${i}`);
  return JSON.parse(s);
}

async function settings() { return (await kvs.get('settings')) ?? { projectKey: null, siteId: null }; }

async function loadSite(id) {
  const current = await settings();
  await access.reader(current.projectKey);
  const s = id ? siteIdOf(id) : current.siteId;
  const site = s && (await getBig(`site:${s}`));
  if (!site) throw new Error('No building yet. Open Workverse and add one.');
  // half a sample building looks like a building without problems: say so, and the page offers to carry on
  const sample = s === SAMPLE && (await siteState(kvsBackend));
  if (sample && !sample.complete) throw new Error("The sample building hasn't finished loading.");
  return site;
}

async function jiraTickets(projectKey, days = 90) {
  const out = [];
  let nextPageToken;
  do {
    const res = await asPerson(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jql: `project = "${projectKeyOf(projectKey)}" AND created >= -${days}d ORDER BY created ASC`, fields: ['summary', 'description', 'created', 'resolutiondate', 'status', 'reporter', 'priority'], maxResults: 100, nextPageToken }),
    });
    if (!res.ok) throw new Error(`Jira search failed: ${res.status}`);
    const r = await res.json();
    for (const i of r.issues) out.push(withSeedTimes({
      key: i.key, summary: i.fields.summary, description: adfText(i.fields.description),
      created: new Date(i.fields.created).toISOString(), resolved: i.fields.resolutiondate ? new Date(i.fields.resolutiondate).toISOString() : null,
      status: i.fields.status?.name, reporter: i.fields.reporter?.displayName, priority: i.fields.priority?.name,
    }));
    nextPageToken = r.nextPageToken;
  } while (nextPageToken && out.length < 2000);
  return out;
}

// The first service project this person can open, or null
async function firstDesk() {
  const res = await asPerson(route`/rest/api/3/project/search?typeKey=service_desk&maxResults=1`);
  if (!res.ok) throw new Error(`Couldn't look for a service project (${res.status}).`);
  return (await res.json()).values?.[0]?.key ?? null;
}

async function currentAnalysis(siteId) {
  const site = await loadSite(siteId);
  const projectKey = (await settings()).projectKey ?? (await firstDesk());
  if (!projectKey) throw new Error('No Jira Service Management project found on this site.');
  const tickets = await jiraTickets(projectKey);
  console.log(`Site: read ${tickets.length} service tickets`); // only how many: an empty building is hard to explain otherwise
  return { site, analysis: { source: 'jsm', now: Date.now(), ...analyze(tickets, site, { now: Date.now() }) } };
}

async function linkIncident(incident, techName) {
  for (const dup of incident.duplicates) {
    await send(route`/rest/api/3/issueLink`, 'POST', { type: { name: 'Duplicate' }, inwardIssue: { key: dup }, outwardIssue: { key: incident.primary } }, `Linking ${dup}`);
  }
  const text = `Workverse: ${incident.tickets.length} tickets share one root cause: ${incident.title}. ${incident.why}.${techName ? ` Routed to ${techName}.` : ''}`;
  await send(route`/rest/api/3/issue/${incident.primary}/comment`, 'POST', { body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }, `Commenting on ${incident.primary}`);
  let assigned = null;
  if (techName) {
    const res = await asPerson(route`/rest/api/3/user/search?query=${techName}`);
    const u = res.ok && (await res.json()).find?.(x => x.accountType === 'atlassian' && x.displayName === techName);
    if (u) {
      await send(route`/rest/api/3/issue/${incident.primary}/assignee`, 'PUT', { accountId: u.accountId }, `Assigning ${incident.primary}`);
      assigned = techName;
    }
  }
  return { linked: incident.duplicates.length, commentedOn: incident.primary, assigned };
}

// ---- Custom UI resolver ----
const resolver = new Resolver();
resolver.define('health', async () => ({ ok: true, jsm: true, vision: false }));
resolver.define('sites', async () => { await access.reader((await settings()).projectKey); return (await kvs.get('sites')) ?? []; });
resolver.define('site', async ({ payload }) => loadSite(payload.id));
const saveSite = async ({ payload }) => {
  await access.admin();
  const site = checkBuilding(payload);
  if (site.planImages) {
    for (const [k, url] of Object.entries(site.planImages)) {
      await putBig(`plan:${site.id}:${k}`, url);
      for (const f of site.floors) if (f.planUrl === `plan:${k}`) f.planUrl = `kvs:${site.id}:${k}`;
    }
    delete site.planImages;
  }
  await putBig(`site:${site.id}`, site);
  const list = ((await kvs.get('sites')) ?? []).filter(s => s.id !== site.id);
  list.push({ id: site.id, name: site.name, address: site.address, floors: site.floors.length, rooms: site.floors.reduce((n, f) => n + f.rooms.length, 0), assets: site.assets.length });
  await kvs.set('sites', list);
  const s = await settings();
  // the project it reads is chosen here, by an admin, and decides who may see the building
  const projectKey = s.projectKey ?? (await firstDesk());
  if (!s.siteId || projectKey !== s.projectKey) await kvs.set('settings', { ...s, siteId: s.siteId ?? site.id, projectKey });
  return { saved: site.id };
};
resolver.define('saveSite', saveSite);
resolver.define('planImage', async ({ payload }) => { await access.reader((await settings()).projectKey); return getBig(`plan:${siteIdOf(payload.site)}:${planKeyOf(payload.key)}`); });
resolver.define('analysis', async ({ payload }) => (await currentAnalysis(payload.id)).analysis);
// The page only says which incident: what gets linked and written is worked out here again from the tickets themselves
resolver.define('apply', async ({ payload }) => {
  const { site, analysis } = await currentAnalysis();
  const incident = analysis.incidents.find(i => i.primary === payload?.incident?.primary);
  if (!incident) throw new Error('These tickets have changed. Reload to see the current incidents.');
  return linkIncident(incident, site.technicians.find(t => t.id === incident.routing?.techId)?.name);
});
resolver.define('settings', async () => { await access.admin(); return settings(); });
resolver.define('driftCity', async ({ payload }) => specCity(payload));
resolver.define('saveSettings', async ({ payload }) => {
  await access.admin();
  const { projectKey, siteId } = payload ?? {};
  await kvs.set('settings', { ...(await settings()), ...(projectKey ? { projectKey: projectKeyOf(projectKey) } : {}), ...(siteId ? { siteId: siteIdOf(siteId) } : {}) });
  return settings();
});
// Plan, People and City: the company read from Jira and Confluence, and the writes behind their buttons
defineCompany(resolver, {
  storeBuilding: site => saveSite({ payload: site }),
  useDesk: async (siteId, projectKey) => kvs.set('settings', { ...(await settings()), siteId, projectKey }),
});
export const resolver_ = resolver.getDefinitions();
export { resolver_ as resolver };

// ---- New ticket trigger: pin it straight away so the 3D view and agent see it in place ----
export async function onTicket(event) {
  const { projectKey, siteId } = await settings();
  const issue = event.issue;
  if (!siteId || !projectKey || issue?.fields?.project?.key !== projectKey) return; // only the service project's tickets
  const site = await getBig(`site:${siteId}`);
  if (!site) return;
  const p = pin({ summary: issue.fields.summary, description: adfText(issue.fields.description) }, site);
  await kvs.set(`pin:${issue.key}`, p);
}

// ---- Rovo actions ----
const room = (site, id) => { const r = indexSite(site).roomById.get(id); return r ? `${r.name} (level ${r.level})` : 'unknown location'; };

export async function locateTickets({ ticketKeys }) {
  const { site, analysis } = await currentAnalysis();
  const keys = ticketKeys ? ticketKeys.split(',').map(s => s.trim().toUpperCase()) : null;
  const ts = analysis.tickets.filter(t => (keys ? keys.includes(t.key) : !t.resolved));
  return { tickets: ts.slice(0, 50).map(t => ({ key: t.key, summary: t.summary, where: t.pin.roomId ? room(site, t.pin.roomId) : 'not placed', why: t.pin.why, confidence: t.pin.confidence })) };
}

export async function findRootCauses({ floor }) {
  const { site, analysis } = await currentAnalysis();
  const open = analysis.incidents.filter(i => i.status === 'open' && (!floor || i.levels.includes(Number(floor))));
  return {
    openTickets: analysis.tickets.filter(t => !t.resolved).length,
    incidents: open.map(i => ({ id: i.id, cause: i.title, category: i.category, tickets: i.tickets, floors: i.levels, why: i.why, howItSpread: i.story, suggestedFirstStep: i.nextStep, confidence: i.rootCause?.confidence ?? 0.5, technician: i.routing?.techId ? site.technicians.find(t => t.id === i.routing.techId)?.name : null })),
  };
}

export async function routeIncident({ incidentId }) {
  const { site, analysis } = await currentAnalysis();
  const i = analysis.incidents.find(x => x.id === incidentId);
  if (!i) return { error: `No incident ${incidentId}` };
  return { incident: i.id, technician: site.technicians.find(t => t.id === i.routing?.techId)?.name ?? null, why: i.routing?.why, alternatives: i.routing?.options };
}

export async function repeatFailures() {
  const { analysis } = await currentAnalysis();
  return { assets: analysis.repeats };
}

export async function linkDuplicates({ incidentId }) {
  const { site, analysis } = await currentAnalysis();
  const i = analysis.incidents.find(x => x.id === incidentId);
  if (!i) return { error: `No incident ${incidentId}` };
  return linkIncident(i, site.technicians.find(t => t.id === i.routing?.techId)?.name);
}

// ---- Drift app: PM inbox page, issue panel, Confluence watcher and Rovo agent ----
export { inboxResolver } from './inbox/resolver.js';
export { settingsResolver } from './inbox/settings/resolver.js';
export { panelResolver } from './inbox/panel-resolver.js';
export { driftWorker, onPageChange, onTicketChange } from './inbox/watcher.js';
export { driftApproveGap, driftDismissGap, driftExplainTicket, driftListGaps, driftWhatsNew } from './inbox/agent/actions.js';
