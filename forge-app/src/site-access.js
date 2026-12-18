// The checks behind Site: who may read the building and its service tickets, who may change them, and what a saved
// building may contain. The calls to Jira run as the person using the page (index.js).
import { companyJira } from './company/atlassian.js';

const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,30}$/;
const SITE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const PLAN_KEY = /^[\w-]{1,60}$/;
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** A Jira project key that is safe to put in a search, or an error. */
export function projectKeyOf(value) {
  if (typeof value !== 'string' || !PROJECT_KEY.test(value)) throw new Error("That isn't a Jira project key.");
  return value;
}
export function siteIdOf(value) {
  if (typeof value !== 'string' || !SITE_ID.test(value)) throw new Error("That isn't a building id.");
  return value;
}
export function planKeyOf(value) {
  if (typeof value !== 'string' || !PLAN_KEY.test(value)) throw new Error("That isn't a floor plan.");
  return value;
}

/** A building as the builder sends it, or an error saying what is wrong with it. */
export function checkBuilding(site) {
  siteIdOf(site?.id);
  for (const k of ['floors', 'assets', 'technicians']) if (!Array.isArray(site[k])) throw new Error(`The building has no ${k}.`);
  if (!site.floors.length || site.floors.length > 200) throw new Error('A building needs between 1 and 200 floors.');
  if (!site.floors.every(f => Array.isArray(f?.rooms))) throw new Error('Every floor needs a list of rooms.');
  for (const [k, url] of Object.entries(site.planImages ?? {})) {
    planKeyOf(k);
    if (typeof url !== 'string' || !IMAGE.test(url)) throw new Error('Floor plans must be images.');
  }
  return site;
}

/** @param {(path: object, init?: object) => Promise<Response>} request requestJira as the person, never as the app */
export function siteAccess(request) {
  const jira = companyJira(request);
  return {
    /** Changing the building or which project Site reads affects everyone, so it takes a Jira admin. */
    async admin() {
      if (!(await jira.isAdmin())) throw new Error('Only a Jira admin can do this.');
    },
    /** The building shows who works where and what is broken, so it is for people who can open its service project. */
    async reader(projectKey) {
      if (!projectKey) return this.admin(); // nothing chosen yet, so nobody else has a reason to see it
      if (!(await jira.project(projectKeyOf(projectKey)))) throw new Error("You don't have access to the service project this building reads. Ask a Jira admin to add you.");
    },
  };
}
