// "Load demo data": two Confluence pages, an API contract file and fifteen Jira tickets, in a project and space
// that already exist. Progress is saved after each step, so a run that stops halfway (a timeout, or Forge asking
// the user to allow access) picks up where it left off instead of creating things twice.
import { adfLines } from '../drift/adf.js';
import { sectionId } from '../drift/text.js';
import { contract, CONTRACT_FILE } from './contract.js';
import { meetingPage, specPage, tickets } from './scenario.js';
import { pageHtml, ticketDescription } from './render.js';

export const DEMO_LABEL = 'drift-demo';
const MAX_TITLE_TRIES = 10;

const titleTaken = e => e.status === 400 && /title/i.test(e.reason ?? '') && /exist/i.test(e.reason ?? '');

// page titles are unique within a Confluence space, so a second copy becomes "... (2)"
async function createPage(confluence, spaceId, page) {
  for (let n = 1; ; n++) {
    const title = n === 1 ? page.title : `${page.title} (${n})`;
    try { return await confluence.createPage({ spaceId, title, html: pageHtml(page.blocks) }); } catch (e) {
      if (!titleTaken(e) || n >= MAX_TITLE_TRIES) throw e;
    }
  }
}

/** True once every step has finished. */
export const isComplete = demo => Boolean(demo?.pages.spec && demo.contract && demo.pages.meeting && tickets.every(t => demo.issues[t.ref]) && demo.linked);

/** Whether the demo's tickets still read exactly as they were loaded. `issues` are the ones to compare, as Jira has them now. */
export const asLoaded = (demo, issues) => tickets.every(t => {
  const now = issues.find(i => i.key === demo.issues[t.ref]);
  return now?.summary === t.summary && adfLines(now.adf).join('\n') === adfLines(ticketDescription(t)).join('\n');
});

/**
 * @param {{ jira: object, confluence: object, store: object, projectKey: string, spaceId: string, accountId?: string }} ctx
 * @returns the saved record of what was created
 */
export async function loadDemo({ jira, confluence, store, projectKey, spaceId, accountId }) {
  const demo = (await store.getDemo(projectKey)) ?? { projectKey, spaceId, pages: {}, contract: null, issues: {}, linked: false };
  const save = () => store.saveDemo(demo);

  if (!demo.pages.spec) { demo.pages.spec = await createPage(confluence, demo.spaceId, specPage); await save(); }
  if (!demo.contract) { demo.contract = await confluence.attachJson({ pageId: demo.pages.spec.id, filename: CONTRACT_FILE, json: contract }); await save(); }
  if (!demo.pages.meeting) { demo.pages.meeting = await createPage(confluence, demo.spaceId, meetingPage); await save(); }

  const todo = tickets.filter(t => !demo.issues[t.ref]);
  if (todo.length) {
    const type = await jira.creatableType(projectKey);
    const can = field => type.fields.includes(field);
    const { created, errors } = await jira.createIssues(todo.map(t => ({
      project: { key: projectKey }, issuetype: { id: type.id }, summary: t.summary,
      ...(can('description') ? { description: ticketDescription(t) } : {}),
      ...(can('labels') ? { labels: [DEMO_LABEL] } : {}),
    })));
    todo.forEach((t, i) => { if (created[i]) demo.issues[t.ref] = created[i]; });
    await save();
    if (created.some(k => !k)) throw new Error(`Jira didn't accept every ticket: ${errors.join('; ') || 'no reason given'}`);
  }

  if (!demo.linked) {
    const linked = tickets.filter(t => t.section);
    await Promise.all(linked.map(t => store.saveLink({
      issueKey: demo.issues[t.ref], pageId: demo.pages.spec.id, pageTitle: demo.pages.spec.title, pageUrl: demo.pages.spec.url,
      spaceId: demo.spaceId, sectionId: sectionId(t.section), heading: t.section, ...(accountId ? { confirmedBy: accountId } : {}),
    })));
    demo.linked = true;
    await save();
  }
  return demo;
}
