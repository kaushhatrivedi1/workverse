// The company twin: roster, history and plans.
// Locally it is the demo company, kept in localStorage; "Load demo company" seeds it in one click.
// Inside Jira it is read from Jira and Confluence through the app (forge-app/src/company/read.js), and every change a
// page makes is written there first and then read back, so what you see is always what Jira and Confluence hold.
import { useSyncExternalStore } from 'react';
import { demoCompany } from '../../../brain/company.js';
import { api, inForge } from '../api.js';

const KEY = 'workverse.company.v1';
let state = inForge ? null : (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })();
// inside Jira: loading, none (nothing loaded into Jira yet), error or ready
let status = inForge ? { phase: 'loading' } : { phase: 'ready' };
const subs = new Set();
const notify = () => subs.forEach(f => f());
const emit = () => { if (!inForge) localStorage.setItem(KEY, JSON.stringify(state)); notify(); };

async function refresh() {
  status = { phase: state ? 'refreshing' : 'loading' };
  notify();
  const r = await api.company().catch(e => ({ error: e.message }));
  if (r.error) status = { phase: 'error', error: r.error };
  else if (!r.company) { state = null; status = { phase: 'none' }; }
  else { state = r.company; status = { phase: 'ready' }; }
  notify();
}
let started = false;

// a write inside Jira: send it, then read the company again so every page shows the result
async function write(call) {
  const r = await call();
  if (r?.error) throw new Error(r.error);
  await refresh();
  return r;
}

export const company = {
  get: () => state,
  refresh,
  // inside Jira, the first page that needs the company starts reading it
  ensure() { if (inForge && !started) { started = true; refresh(); } },
  // local demo only
  loadDemo() { state = demoCompany(); emit(); },
  clear() { state = null; localStorage.removeItem(KEY); notify(); },
  update(fn) { state = fn(structuredClone(state)); emit(); },
  // inside Jira
  approvePlan: payload => write(() => api.approvePlan(payload)),
  onboard: person => write(() => api.onboard(person)),
  addLeave: leave => write(() => api.addLeave(leave)),
  offboard: (personId, handover) => write(() => api.offboard(personId, handover)),
  forget: () => write(() => api.forgetCompany()),
};

const subscribe = f => (subs.add(f), () => subs.delete(f));
export function useCompany() {
  return useSyncExternalStore(subscribe, () => state);
}
export function useCompanyStatus() {
  return useSyncExternalStore(subscribe, () => status);
}
