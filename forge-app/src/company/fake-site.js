// A pretend Jira and Confluence in memory, with the same calls as atlassian.js, for the tests. Not part of the app.
// Pages are stored as the storage-format HTML the app writes and read back as ADF, as Confluence does.

const ADMIN = true;

/** The small part of storage HTML the app writes (headings, paragraphs, lists, tasks and tables) to ADF. */
export function htmlToAdf(html) {
  const text = s => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const para = s => ({ type: 'paragraph', content: s ? [{ type: 'text', text: text(s) }] : [] });
  const bullets = items => ({ type: 'bulletList', content: items.map(t => ({ type: 'listItem', content: [para(t)] })) });
  const content = [];
  const re = /<h2>(.*?)<\/h2>|<p>(.*?)<\/p>(?![^<]*<\/(?:li|td|th)>)|<ul>(.*?)<\/ul>|<ac:task-list>(.*?)<\/ac:task-list>|<table><tbody>(.*?)<\/tbody><\/table>/gs;
  for (const m of html.matchAll(re)) {
    if (m[1] !== undefined) content.push({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: text(m[1]) }] });
    else if (m[2] !== undefined) content.push(para(m[2]));
    else if (m[3] !== undefined) content.push(bullets([...m[3].matchAll(/<li><p>(.*?)<\/p><\/li>/gs)].map(x => x[1])));
    else if (m[4] !== undefined) content.push(bullets([...m[4].matchAll(/<ac:task-body>(.*?)<\/ac:task-body>/gs)].map(x => x[1])));
    else {
      const rows = [...m[5].matchAll(/<tr>(.*?)<\/tr>/gs)].map(r => ({
        type: 'tableRow',
        content: [...r[1].matchAll(/<(th|td)><p>(.*?)<\/p><\/\1>/gs)].map(c => ({ type: c[1] === 'th' ? 'tableHeader' : 'tableCell', attrs: {}, content: [para(c[2])] })),
      }));
      content.push({ type: 'table', content: rows });
    }
  }
  return { type: 'doc', version: 1, content };
}

export function fakeSite({ projects = ['PAY', 'TXN', 'MOB', 'PLAT'], spaces = projects, base = 'https://harbourline.invalid' } = {}) {
  const issues = new Map();
  const counters = {};
  const pages = new Map();
  let pageId = 1000;
  const calls = { created: 0, moved: 0, linked: 0 };
  const types = [
    { id: '10000', name: 'Epic', level: 1, fields: ['summary', 'description', 'labels', 'duedate', 'customfield_10015', 'issuetype', 'project'] },
    { id: '10001', name: 'Story', level: 0, fields: ['summary', 'description', 'labels', 'parent', 'duedate', 'customfield_10016', 'issuetype', 'project'] },
    { id: '10002', name: 'Task', level: 0, fields: ['summary', 'description', 'labels', 'parent', 'duedate', 'customfield_10016', 'issuetype', 'project'] },
    { id: '10003', name: 'Subtask', level: -1, subtask: true, fields: ['summary'] },
  ];
  const fieldNames = { customfield_10015: 'Start date', customfield_10016: 'Story point estimate' };
  const typeOf = t => types.find(x => x.id === t.id || x.name === t.name);

  const jira = {
    async project(key) { return projects.includes(key) ? { id: key, key, name: key, style: 'next-gen', type: 'software' } : null; },
    async createMeta() { return types.map(t => ({ id: t.id, name: t.name, subtask: Boolean(t.subtask), level: t.level, fields: t.fields.map(id => ({ id, name: fieldNames[id] ?? id, required: false })) })); },
    async createIssues(sets) {
      const created = sets.map(f => {
        const type = typeOf(f.issuetype);
        if (!type || !projects.includes(f.project.key)) return null;
        for (const k of Object.keys(f)) if (!type.fields.includes(k)) throw Object.assign(new Error(`Field ${k} can't be set`), { status: 400 });
        counters[f.project.key] = (counters[f.project.key] ?? 0) + 1;
        const key = `${f.project.key}-${counters[f.project.key]}`;
        issues.set(key, { key, fields: {
          ...f, labels: f.labels ?? [], project: { key: f.project.key }, issuetype: { name: type.name, hierarchyLevel: type.level },
          status: { name: 'To Do', statusCategory: { key: 'new' } }, created: '2026-12-18T00:00:00.000Z', resolutiondate: null, issuelinks: [], assignee: null, duedate: f.duedate ?? null,
        } });
        calls.created++;
        return key;
      });
      return { created, errors: [] };
    },
    async search(jql, fields) {
      const keys = [...jql.matchAll(/"([A-Z0-9]+)"/g)].map(m => m[1]);
      return [...issues.values()].filter(i => keys.includes(i.fields.project.key)).map(i => ({ key: i.key, fields: Object.fromEntries(fields.map(f => [f, structuredClone(i.fields[f] ?? null)])) }))
        .map(i => ({ ...i, fields: { ...i.fields, labels: i.fields.labels ?? [], issuelinks: i.fields.issuelinks ?? [] } }));
    },
    async moveTo(key, category) {
      const i = issues.get(key);
      i.fields.status = { name: category === 'done' ? 'Done' : 'In Progress', statusCategory: { key: category } };
      if (category === 'done') i.fields.resolutiondate = '2026-12-18T00:00:00.000Z';
      calls.moved++;
      return true;
    },
    async link(type, outwardKey, inwardKey) {
      issues.get(outwardKey).fields.issuelinks.push({ type: { name: type }, outwardIssue: { key: inwardKey } });
      issues.get(inwardKey).fields.issuelinks.push({ type: { name: type }, inwardIssue: { key: outwardKey } });
      calls.linked++;
    },
    async remoteLink(key, url, title) { (issues.get(key).remote ??= []).push({ url, title }); },
    async setLabels(key, add, remove) { const f = issues.get(key).fields; f.labels = [...f.labels.filter(l => !remove.includes(l)), ...add]; },
    async isAdmin() { return ADMIN; },
    async baseUrl() { return base; },
  };

  const spaceList = spaces.map((key, i) => ({ id: String(500 + i), key, name: `Harbourline ${key}`, type: 'global' }));
  const keyOf = id => spaceList.find(x => x.id === String(id))?.key ?? '?';
  const files = [];
  const view = p => ({ id: p.id, title: p.title, spaceId: p.spaceId, version: p.version, url: `${base}/wiki/spaces/${keyOf(p.spaceId)}/pages/${p.id}` });
  const confluence = {
    async spaces() { return structuredClone(spaceList); },
    async createPage({ spaceId, parentId, title, html }) {
      // titles are unique within a space, not across the site
      if ([...pages.values()].some(p => p.title === title && p.spaceId === spaceId)) throw Object.assign(new Error('A page with this title already exists'), { status: 400, reason: 'A page with this title already exists' });
      const p = { id: String(++pageId), spaceId, parentId, title, version: 1, adf: htmlToAdf(html) };
      pages.set(p.id, p);
      return view(p);
    },
    async attachJson({ pageId: id, filename, json }) { files.push({ id: `att${files.length + 1}`, pageId: id, name: filename, text: JSON.stringify(json) }); return { id: `att${files.length}` }; },
    async jsonFiles(id) { return files.filter(f => f.pageId === String(id)).map(({ id: fid, name }) => ({ id: fid, name })); },
    async fileText(_, id) { return files.find(f => f.id === id).text; },
    async pagesIn(spaceIds) { return [...pages.values()].filter(p => spaceIds.map(String).includes(String(p.spaceId))).reverse().map(p => ({ ...view(p), parentId: p.parentId ?? null })); },
    async pages(ids) { return ids.map(String).filter(id => pages.has(id)).map(id => ({ ...view(pages.get(id)), adf: structuredClone(pages.get(id).adf) })); },
    async page(id) {
      const p = pages.get(String(id));
      if (!p) throw Object.assign(new Error('Not found'), { status: 404 });
      return { ...view(p), adf: structuredClone(p.adf) };
    },
    async updatePage({ id, version, adf }) {
      const p = pages.get(String(id));
      if (p.version !== version) throw Object.assign(new Error('Version conflict'), { status: 409 });
      p.adf = structuredClone(adf);
      p.version++;
    },
  };

  // the same site through the calls Drift's background checks make
  const ticket = i => ({ key: i.key, summary: i.fields.summary, adf: i.fields.description, done: i.fields.status.statusCategory.key === 'done' });
  const driftJira = {
    async issue(key) { return ticket(issues.get(key)); },
    async issues(keys) { return keys.map(k => issues.get(k)).filter(Boolean).map(ticket); },
    async openIssues(projectKey) { return [...issues.values()].filter(i => i.fields.project.key === projectKey && i.fields.status.statusCategory.key !== 'done').reverse().map(ticket); },
  };
  return { jira, confluence, driftJira, issues, pages, files, calls };
}
