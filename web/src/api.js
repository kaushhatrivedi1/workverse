// Local: REST to server/index.js. Inside Jira (Forge Custom UI): the same calls through the app's resolver.
const FORGE = import.meta.env.VITE_TARGET === 'forge';
export const inForge = FORGE;
const j = async r => { const b = await r.json(); if (!r.ok) throw new Error(b.error ?? r.statusText); return b; };
const post = (url, body, method = 'POST') => fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(j);
let bridge;
const invoke = async (name, payload) => { bridge ??= await import('@forge/bridge'); return bridge.invoke(name, payload); };

export const api = FORGE ? {
  health: () => invoke('health'),
  sites: () => invoke('sites'),
  site: id => invoke('site', { id }),
  saveSite: site => invoke('saveSite', site),
  analysis: id => invoke('analysis', { id }),
  label: () => Promise.reject(new Error('AI labels run in the local app for now')),
  apply: body => invoke('apply', body),
  planImage: (site, key) => invoke('planImage', { site, key }),
  uploadScan: () => Promise.reject(new Error('Attach scans in the web app; they sync to Jira on the next build')),
  placeScan: () => Promise.reject(new Error('Not available inside Jira yet')),
  driftCity: projectKey => invoke('driftCity', { projectKey }),
  // the company behind Plan, People and City, read from Jira and Confluence, and the writes behind their buttons
  company: () => invoke('company'),
  companyChoices: () => invoke('companyChoices'),
  loadCompany: () => invoke('loadCompany'),
  forgetCompany: () => invoke('forgetCompany'),
  siteChoices: () => invoke('siteChoices'),
  loadSampleSite: () => invoke('loadSampleSite'),
  specs: () => invoke('specs'),
  specText: pageId => invoke('specText', { pageId }),
  approvePlan: payload => invoke('approvePlan', payload),
  onboard: person => invoke('onboard', { person }),
  addLeave: leave => invoke('addLeave', { leave }),
  offboard: (personId, handover) => invoke('offboard', { personId, handover }),
} : {
  health: () => fetch('/api/health').then(j),
  sites: () => fetch('/api/sites').then(j),
  site: id => fetch(`/api/site?id=${id}`).then(j),
  saveSite: site => post('/api/site', site, 'PUT'),
  analysis: id => fetch(`/api/analysis?id=${id}`).then(j),
  label: body => post('/api/vision/label', body),
  apply: body => post('/api/jsm/apply', body),
  planImage: async () => null,
  uploadScan: (site, room, file) => fetch(`/api/scan?site=${site}&room=${encodeURIComponent(room)}&ext=${file.name.split('.').pop()}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file }).then(j),
  driftCity: () => fetch('/drift-city.json').then(j),
  // locally the company is the demo in the browser (work/store.js), so these are never called
  company: async () => ({ company: null }),
  placeScan: (site, room, patch) => fetch(`/api/scan?site=${site}&room=${encodeURIComponent(room)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }).then(j),
};

// Plans saved inside Forge storage come back as data URLs; everything else is a normal URL.
export async function planSrc(url) {
  if (url?.startsWith('kvs:')) { const [, site, key] = url.split(':'); return api.planImage(site, key); }
  return url;
}

// Inside Jira the page can be opened at a sub-path, such as /spec/DD from "Open in 3D" in project DD's Drift inbox.
// Returns that path as a route ("spec/DD"), or null locally and at the page's own address.
export async function startRoute() {
  if (!FORGE) return null;
  bridge ??= await import('@forge/bridge');
  const history = await bridge.view.createHistory();
  return history.location.pathname.replace(/^\/+|\/+$/g, '') || null;
}

// Opens a link: through Jira's router inside Forge (plain links are blocked there), a new tab otherwise
export async function openLink(url) {
  // addresses come from Jira and Confluence text people can edit: only ever open a web page
  if (!/^(https?:\/\/|\/(?!\/))/i.test(String(url))) return;
  if (!FORGE) { window.open(url, '_blank', 'noopener'); return; }
  bridge ??= await import('@forge/bridge');
  return bridge.router.open(url);
}
