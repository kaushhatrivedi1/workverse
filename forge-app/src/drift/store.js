// Everything the drift app remembers. The backend is injected so tests run without Forge:
//   { get(key), set(key, value), delete(key), list(prefix) -> [{ key, value }], setIfEmpty(key, value) }
// Keys start with "drift:" to stay clear of the 3D app's keys in the same store.
import { randomUUID } from 'node:crypto';
import { STATUSES } from './model.js';

const PAGE_KINDS = ['line', 'decision'];
export const STALE = 60 * 1000; // a decision that has taken this long isn't coming back: screens stop waiting after 25 seconds

export function createStore(backend) {
  const linkKey = l => `drift:link:${l.issueKey}:${l.pageId}:${l.sectionId ?? ''}`;
  const findingKey = (issueKey, id) => `drift:finding:${issueKey}:${id}`;
  const demoKey = projectKey => `drift:demo:${projectKey}`;
  const values = async prefix => (await backend.list(prefix)).map(r => r.value);
  const pageKey = (kind, pageId) => {
    if (!PAGE_KINDS.includes(kind)) throw new Error(`Unknown kind "${kind}"`);
    return `drift:${kind}:${pageId}`;
  };

  return {
    // ticket <-> spec section
    saveLink: link => backend.set(linkKey(link), link),
    removeLink: link => backend.delete(linkKey(link)),
    linksForIssue: issueKey => values(`drift:link:${issueKey}:`),
    linksForProject: projectKey => values(`drift:link:${projectKey}-`),
    allLinks: () => values('drift:link:'),
    linksForPage: async pageId => (await values('drift:link:')).filter(l => l.pageId === pageId),

    // what we extracted from a page: one value per page and kind, so a re-read replaces the old set whole
    saveForPage: (kind, pageId, items) => backend.set(pageKey(kind, pageId), items),
    listForPage: async (kind, pageId) => (await backend.get(pageKey(kind, pageId))) ?? [],

    allDecisions: async () => (await values('drift:decision:')).flat(),

    // pages the watcher has read, and how that went
    savePage: page => backend.set(`drift:page:${page.pageId}`, page),
    getPage: pageId => backend.get(`drift:page:${pageId}`),
    allPages: () => values('drift:page:'),

    // findings
    async upsertFinding(finding) {
      const key = findingKey(finding.issueKey, finding.id);
      const old = await backend.get(key);
      if (old && old.status !== 'open') return old; // the PM already decided
      const next = old ? { ...finding, createdAt: old.createdAt, ...(old.answer ? { answer: old.answer } : {}) } : finding;
      await backend.set(key, next);
      return next;
    },
    /** Saves one check's results and clears its open findings that no longer apply. Decided ones stay. */
    async replaceFindings(scope, findings) {
      const keep = new Set(findings.map(f => findingKey(f.issueKey, f.id)));
      const stale = (await backend.list('drift:finding:')).filter(({ key, value }) => value.scope === scope && value.status === 'open' && !keep.has(key));
      await Promise.all(stale.map(({ key }) => backend.delete(key)));
      return Promise.all(findings.map(f => this.upsertFinding(f)));
    },
    /** Runs one decision at a time per finding, so two people clicking at once can't both write. Null when someone else is at it. */
    async whileClaimed(issueKey, id, fn) {
      const key = `drift:claim:${issueKey}:${id}`;
      const token = randomUUID();
      const old = await backend.get(key);
      if (old && Date.now() - old.at > STALE) await backend.delete(key); // its owner never finished
      await backend.setIfEmpty(key, { token, at: Date.now() });
      if ((await backend.get(key))?.token !== token) return null;
      try { return await fn(); } finally { await backend.delete(key); }
    },
    getFinding: (issueKey, id) => backend.get(findingKey(issueKey, id)),
    /** Records what the PM decided. Opening it again forgets the decision. */
    async decideFinding(issueKey, id, status, decision) {
      if (!STATUSES.includes(status)) throw new Error(`Unknown status "${status}"`);
      const old = await backend.get(findingKey(issueKey, id));
      if (!old) throw new Error(`No finding ${id} on ${issueKey}`);
      const { decision: _, ...finding } = old;
      const next = { ...finding, status, ...(status !== 'open' && decision ? { decision } : {}) };
      await backend.set(findingKey(issueKey, id), next);
      return next;
    },
    /** Keeps the client's answer on an open finding. Null when it is gone, decided, or the answer is unchanged. */
    async answerFinding(issueKey, id, answer) {
      const key = findingKey(issueKey, id);
      const old = await backend.get(key);
      if (!old || old.status !== 'open' || old.answer?.text === answer.text) return null;
      const next = { ...old, answer };
      await backend.set(key, next);
      return next;
    },
    // the client answers page sent for a project, found by project or by page
    saveClientPage: sent => Promise.all([backend.set(`drift:client:${sent.projectKey}`, sent), backend.set(`drift:clientpage:${sent.pageId}`, sent.projectKey)]),
    clientPage: projectKey => backend.get(`drift:client:${projectKey}`),
    async clientPageById(pageId) {
      const projectKey = await backend.get(`drift:clientpage:${pageId}`);
      return projectKey ? backend.get(`drift:client:${projectKey}`) : null;
    },
    findingsForIssue: issueKey => values(`drift:finding:${issueKey}:`),
    findingsForScope: async scope => (await values('drift:finding:')).filter(f => f.scope === scope),
    findingsForProject: projectKey => values(`drift:finding:${projectKey}-`),

    // the last check someone asked for from a ticket: { state: 'checking'|'done', at, notes: [{ text, pageId }] }
    saveTicketCheck: (issueKey, check) => backend.set(`drift:ticketcheck:${issueKey}`, check),
    ticketCheck: issueKey => backend.get(`drift:ticketcheck:${issueKey}`),

    // what a Jira admin saved on the settings page (never keys)
    getConfig: () => backend.get('drift:config'),
    setConfig: saved => backend.set('drift:config', saved),

    // one alignment score a day per project, for the trend line
    saveScore: (projectKey, score) => backend.set(`drift:score:${projectKey}:${score.day}`, score),
    // scores without `full` are from before it was recorded, when an unfinished check still got one: nobody can tell them apart
    scores: async projectKey => (await values(`drift:score:${projectKey}:`)).filter(s => s.full).sort((a, b) => a.day.localeCompare(b.day)),

    // what "Load demo data" has created so far
    getDemo: projectKey => backend.get(demoKey(projectKey)),
    saveDemo: demo => backend.set(demoKey(demo.projectKey), demo),
    forgetDemo: projectKey => backend.delete(demoKey(projectKey)),
  };
}
