// The company twin in the browser: roster, history and plans, kept in localStorage. In the Forge app the
// same shape is read from Jira, Confluence and Forge SQL; here "Load demo company" seeds it in one click.
import { useSyncExternalStore } from 'react';
import { demoCompany } from '../../../brain/company.js';

const KEY = 'workverse.company.v1';
let state = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })();
const subs = new Set();
const emit = () => { localStorage.setItem(KEY, JSON.stringify(state)); subs.forEach(f => f()); };

export const company = {
  get: () => state,
  loadDemo() { state = demoCompany(); emit(); },
  clear() { state = null; localStorage.removeItem(KEY); subs.forEach(f => f()); },
  update(fn) { state = fn(structuredClone(state)); emit(); },
};
export function useCompany() {
  return useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => state);
}
