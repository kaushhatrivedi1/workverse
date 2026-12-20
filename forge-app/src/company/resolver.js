// The Workverse page's company calls: read the client and its projects from Jira and Confluence, load the demo into
// them, and the writes behind Plan's Approve and the People page. Everything runs as the person
// using the page, so Jira and Confluence apply their own permissions; loading the demo is for Jira admins only.
import api from '@forge/api';
import { kvsBackend } from '../drift/kvs-backend.js';
import { atLeast } from '../drift/config.js';
import { seen } from '../inbox/review.js';
import { firstCheck } from '../drift/first-check.js';
import { watchedPages } from '../drift/watch.js';
import { config, needsAccess, store } from '../inbox/shared.js';
import { queueCheck } from '../inbox/watcher.js';
import { companyConfluence, companyJira } from './atlassian.js';
import { SETUP_KEY, forgetLoad, loadCompany, loadState, progressOf } from './load.js';
import { readCompany, specText, waitingSpecs, withGaps } from './read.js';
import { seedCompany } from './seed.js';
import { DESK, loadSampleSite, siteProgress, siteState } from './site.js';
import { addLeave, approvePlan, offboard, onboard } from './write.js';

const jira = () => companyJira((path, init) => api.asUser().requestJira(path, init));
const confluence = () => companyConfluence((path, init) => api.asUser().requestConfluence(path, init));
const setupOf = () => kvsBackend.get(SETUP_KEY);

/** Runs a screen call; an error the person can act on comes back as { error }, Forge's own sign-in prompt is passed on. */
const safely = fn => async req => {
  try { return await fn(req); } catch (e) {
    if (needsAccess(e)) throw e;
    console.error(`Workverse company: ${e.message}`);
    return { error: e.message };
  }
};

// Drift checks in the background. The pages show as being checked straight away, and the check itself waits a little,
// because Jira's search takes a moment to find tickets that were only just created.
async function startCheck(records) {
  await Promise.all(records.map(r => store.savePage({ ...r, state: 'checking', at: new Date().toISOString() })));
  await queueCheck({ pageIds: records.map(r => r.pageId), full: true, delayInSeconds: 30 });
}

async function adminOnly() {
  if (!(await jira().isAdmin())) throw new Error('Only a Jira admin can do this.');
}

async function current() {
  const setup = await setupOf();
  if (!setup) throw new Error('No company is loaded yet. A Jira admin can load the demo company on the Workverse page.');
  return { setup, company: await readCompany({ jira: jira(), confluence: confluence(), setup }) };
}

/** @param site  how the Site page keeps its building and its service project: { storeBuilding, useDesk } (index.js) */
export function defineCompany(resolver, site) {
  resolver.define('company', safely(async () => {
    const setup = await setupOf();
    if (!setup) return { company: null };
    const [company, cfg, lists] = await Promise.all([
      readCompany({ jira: jira(), confluence: confluence(), setup }), config(), Promise.all(setup.projects.map(k => store.findingsForProject(k))),
    ]);
    const open = lists.flat().filter(f => f.status === 'open' && atLeast(f.confidence, cfg.findings.minConfidence));
    const unfinished = (await Promise.all(setup.projects.map(async k => (firstCheck(await watchedPages(store, k)) ? k : null)))).filter(Boolean);
    return { company: withGaps(company, (await seen(open)).shown, unfinished) };
  }));

  // what loading needs: a Jira project and a Confluence space for each of the client's projects, and a Jira admin
  resolver.define('companyChoices', safely(async () => {
    const seed = seedCompany();
    const j = jira();
    if (!(await j.isAdmin())) return { admin: false }; // which projects a client has is not for everyone to know
    const [found, spaces, state] = await Promise.all([
      Promise.all(seed.teams.map(t => j.project(t.project))), confluence().spaces(), loadState(kvsBackend),
    ]);
    return {
      client: seed.name, admin: true, progress: state ? progressOf(state, seed) : null,
      projects: seed.teams.map((t, i) => ({ name: t.name, key: t.project, space: t.space, about: t.about, exists: Boolean(found[i]), spaceExists: spaces.some(s => s.key?.toUpperCase() === t.project) })),
    };
  }));

  resolver.define('loadCompany', safely(async req => {
    await adminOnly();
    return loadCompany({ jira: jira(), confluence: confluence(), backend: kvsBackend, drift: { store, startCheck }, accountId: req.context.accountId });
  }));

  // Site: the client's office and its help desk
  resolver.define('siteChoices', safely(async () => {
    const j = jira();
    if (!(await j.isAdmin())) return { admin: false };
    const [found, state] = await Promise.all([j.project(DESK.key), siteState(kvsBackend)]);
    return { admin: true, desk: { ...DESK, exists: Boolean(found) }, progress: state ? siteProgress(state) : null };
  }));
  resolver.define('loadSampleSite', safely(async () => {
    await adminOnly();
    const building = (await import('../brain/dime.json')).default;
    return loadSampleSite({ jira: jira(), backend: kvsBackend, building, ...site });
  }));

  // forget where the company lives, so it can be loaded again. What was made in Jira and Confluence stays.
  resolver.define('forgetCompany', safely(async () => {
    await adminOnly();
    await kvsBackend.delete(SETUP_KEY);
    await forgetLoad(kvsBackend);
    return { company: null };
  }));

  // Plan's starting point: agreed specs in the projects' spaces that nobody has planned yet
  resolver.define('specs', safely(async () => {
    const { setup, company } = await current();
    return { specs: await waitingSpecs({ confluence: confluence(), setup, company }) };
  }));
  resolver.define('specText', safely(async req => {
    const id = String(req.payload?.pageId ?? '');
    if (!/^\d+$/.test(id)) throw new Error('Choose a spec from the list.');
    const page = await confluence().page(id);
    return { id: page.id, title: page.title, url: page.url, text: specText(page) };
  }));

  resolver.define('approvePlan', safely(async req => {
    const { setup, company } = await current();
    const { plan, items, teamKey, precedentKey } = req.payload ?? {};
    return approvePlan({ jira: jira(), confluence: confluence(), setup, company, plan, items, teamKey, precedentKey, drift: { store, startCheck }, accountId: req.context.accountId });
  }));

  resolver.define('onboard', safely(async req => {
    const { setup, company } = await current();
    return onboard({ jira: jira(), confluence: confluence(), setup, company, person: req.payload?.person });
  }));

  resolver.define('addLeave', safely(async req => {
    const { setup, company } = await current();
    return addLeave({ confluence: confluence(), setup, company, leave: req.payload?.leave });
  }));

  resolver.define('offboard', safely(async req => {
    const { setup, company } = await current();
    return offboard({ jira: jira(), confluence: confluence(), setup, company, personId: req.payload?.personId, handover: req.payload?.handover });
  }));
}
