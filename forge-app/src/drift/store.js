// Everything the drift app remembers. The backend is injected so tests run without Forge:
//   { get(key), set(key, value), delete(key), list(prefix) -> [{ key, value }] }
// Keys start with "drift:" to stay clear of the 3D app's keys in the same store.
import { STATUSES } from './model.js';

const PAGE_KINDS = ['line', 'decision', 'contract'];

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
      const next = old ? { ...finding, createdAt: old.createdAt } : finding;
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
    async setFindingStatus(issueKey, id, status) {
      if (!STATUSES.includes(status)) throw new Error(`Unknown status "${status}"`);
      const key = findingKey(issueKey, id);
      const old = await backend.get(key);
      if (!old) throw new Error(`No finding ${id} on ${issueKey}`);
      const next = { ...old, status };
      await backend.set(key, next);
      return next;
    },
    /** Records a PM's decision. Only an open finding can be decided, so a second click can't write to Jira twice. */
    async decideFinding(issueKey, id, decision) {
      const key = findingKey(issueKey, id);
      const old = await backend.get(key);
      if (!old) throw new Error(`No finding ${id} on ${issueKey}`);
      if (old.status !== 'open') throw new Error(`This finding was already ${old.status}.`);
      if (!['approved', 'dismissed'].includes(decision.status)) throw new Error(`Unknown decision "${decision.status}"`);
      const { status, ...rest } = decision;
      const next = { ...old, status, decision: rest };
      await backend.set(key, next);
      return next;
    },
    findingsForIssue: issueKey => values(`drift:finding:${issueKey}:`),
    findingsForScope: async scope => (await values('drift:finding:')).filter(f => f.scope === scope),
    findingsForProject: projectKey => values(`drift:finding:${projectKey}-`),

    // what "Load demo data" has created so far
    getDemo: projectKey => backend.get(demoKey(projectKey)),
    saveDemo: demo => backend.set(demoKey(demo.projectKey), demo),
    forgetDemo: projectKey => backend.delete(demoKey(projectKey)),
  };
}
