// The demo loaded into a pretend Atlassian site, driven by the app's own code, so the dry run asks a model exactly
// what the app will ask. Change the options to pretend to be another site.
import { analyseTicket, linkTicket } from '../forge-app/src/drift/analyse.js';
import { memoryBackend } from '../forge-app/src/drift/memory-backend.js';
import { createStore } from '../forge-app/src/drift/store.js';
import { checkPages } from '../forge-app/src/drift/watch.js';
import { loadDemo } from '../forge-app/src/demo-data/load.js';
import { pageAdf } from '../forge-app/src/demo-data/render.js';
import { liveDecision, meetingPage, specPage, tickets } from '../forge-app/src/demo-data/scenario.js';

/** The meeting notes after someone adds the live decision to the Decisions list. */
export function editedNotes() {
  const at = meetingPage.blocks.findIndex(b => b.h === 'Decisions') + 1;
  return meetingPage.blocks.map((b, i) => (i === at ? { ul: [...b.ul, liveDecision] } : b));
}

export async function demoSite({ model, projectKey = 'DEMO', firstNumber = 1, site = 'https://demo.invalid' }) {
  const store = createStore(memoryBackend());
  const issues = new Map();
  const pages = new Map();
  const files = new Map(); // page id -> attached JSON files
  const bodies = { [specPage.title]: specPage.blocks, [meetingPage.title]: meetingPage.blocks };
  const jira = {
    issue: async key => issues.get(key),
    openIssues: async () => [...issues.values()].reverse(),
    creatableType: async () => ({ id: '1', fields: ['description', 'labels'] }),
    createIssues: async sets => ({ errors: [], created: sets.map((f, i) => { const key = `${projectKey}-${i + firstNumber}`; issues.set(key, { key, summary: f.summary, adf: f.description }); return key; }) }),
  };
  const confluence = {
    createPage: async ({ title }) => { const id = String(pages.size + firstNumber); const p = { id, title, url: `${site}/wiki/${id}`, spaceId: '7', version: 1, adf: pageAdf(bodies[title]) }; pages.set(id, p); return p; },
    attachJson: async ({ pageId, filename, json }) => {
      const id = `att${files.size + 1}`;
      files.set(pageId, [...(files.get(pageId) ?? []), { id, title: filename, text: JSON.stringify(json, null, 2), url: `${site}/wiki/${pageId}/attachments/${id}` }]);
      return { id, filename };
    },
    jsonAttachments: async pageId => files.get(pageId) ?? [],
    page: async id => pages.get(id),
  };
  const demo = await loadDemo({ jira, confluence, store, projectKey, spaceId: '7' });
  const spec = demo.pages.spec.id;
  const notes = demo.pages.meeting.id;
  const refs = new Map(Object.entries(demo.issues).map(([ref, key]) => [key, ref]));
  const app = { jira, confluence, store, model };
  const run = async options => { const [e] = await checkPages({ ...app, ...options }); if (e) throw e; };

  return {
    store, spec, notes, pages, issues, app, keyOf: ref => demo.issues[ref],
    /** Somebody opens one ticket from every section and presses the button, before anything else has run. */
    async pressButtons() {
      for (const section of new Set(tickets.map(t => t.section).filter(Boolean))) {
        await analyseTicket({ ...app, issueKey: demo.issues[tickets.find(t => t.section === section).ref] });
      }
    },
    /** The first background check, which the app starts after loading the demo. */
    firstCheck: () => run({ pageIds: [notes, spec], full: true }),
    /** The user accepts the suggested link for the overdue ticket and checks it. */
    async linkOverdue() {
      await linkTicket({ ...app, issueKey: demo.issues.overdue, pageId: spec, section: 'invoice-list' });
      await analyseTicket({ ...app, issueKey: demo.issues.overdue });
    },
    /** The edit in the demo video. */
    async editNotes() {
      pages.get(notes).adf = pageAdf(editedNotes());
      await run({ pageIds: [notes] });
    },
    findings: async () => (await store.findingsForProject(projectKey)).map(f => ({ ...f, ref: refs.get(f.issueKey) })),
  };
}
