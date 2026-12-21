// A pretend Forge with Jira and Confluence behind it, for access.test.js: the app's real back end runs on it unchanged.
// It answers the REST calls the app makes and applies what each person may open and edit, the way Atlassian does, so
// a test can ask "what does this person get back?". Not part of the app.
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import { fakeSite } from './company/fake-site.js';

/**
 * @param {{ projects: string[], spaces: string[] }} input
 *   A person is { id, admin?, jira: [project keys], edit: [project keys], spaces: [space keys] }
 */
export function fakeForge({ projects, spaces }) {
  const site = fakeSite({ projects, spaces });
  const all = { id: 'the-app', admin: true, jira: projects, edit: projects, spaces };
  const kv = new Map();
  const log = { asApp: 0, jobs: [] };
  let person = all, ai = null;

  const projectOf = key => key.slice(0, key.lastIndexOf('-'));
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => structuredClone(body), text: async () => (typeof body === 'string' ? body : body === undefined ? '' : JSON.stringify(body)) });
  const no = (status = 404) => reply(status, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] });

  async function jira(who, path, init = {}) {
    const url = new URL(path, 'https://x.invalid');
    const body = init.body ? JSON.parse(init.body) : null;
    const at = `${init.method ?? 'GET'} ${url.pathname.replace('/rest/api/3', '')}`;
    const sees = key => site.issues.has(key) && who.jira.includes(projectOf(key));
    const search = async (jql, fields) => {
      const keys = [...jql.matchAll(/"([^"]+)"/g)].map(m => m[1]);
      if (!keys.every(k => who.jira.includes(k))) return reply(400, { errorMessages: [`The value '${keys.find(k => !who.jira.includes(k))}' does not exist for the field 'project'.`] });
      if (/openSprints/.test(jql)) return no(400);
      const found = await site.jira.search(jql, fields);
      return reply(200, { issues: found.filter(i => !/!= Done/.test(jql) || site.issues.get(i.key).fields.status?.statusCategory?.key !== 'done') });
    };
    const types = async () => (await site.jira.createMeta()).map(t => ({ id: t.id, name: t.name, subtask: t.subtask, hierarchyLevel: t.level, fields: t.fields.map(f => ({ fieldId: f.id, name: f.name, required: false })) }));
    let m;
    if (at === 'GET /serverInfo') return reply(200, { baseUrl: await site.jira.baseUrl() });
    if (at === 'GET /mypermissions') {
      const want = url.searchParams.get('permissions'), issue = url.searchParams.get('issueKey'), project = url.searchParams.get('projectKey');
      if ((issue && !sees(issue)) || (project && !who.jira.includes(project))) return no();
      const have = { ADMINISTER: Boolean(who.admin), EDIT_ISSUES: who.edit.includes(issue ? projectOf(issue) : project), BROWSE_PROJECTS: who.jira.includes(project) }[want];
      return reply(200, { permissions: { [want]: { havePermission: have } } });
    }
    if (at === 'GET /project/search') return reply(200, { values: who.jira.includes('DESK') ? [{ key: 'DESK' }] : [] });
    if ((m = at.match(/^GET \/project\/(\w+)$/))) return who.jira.includes(m[1]) ? reply(200, { id: m[1], key: m[1], name: m[1], style: 'next-gen', projectTypeKey: 'software' }) : no();
    if ((m = at.match(/^GET \/issue\/createmeta\/(\w+)\/issuetypes$/))) return who.edit.includes(m[1]) ? reply(200, { issueTypes: (await types()).map(({ fields, ...t }) => t) }) : no();
    if ((m = at.match(/^GET \/issue\/createmeta\/\w+\/issuetypes\/(\d+)$/))) return reply(200, { fields: (await types()).find(t => t.id === m[1]).fields });
    if (at === 'POST /issue/bulk') {
      if (!body.issueUpdates.every(u => who.edit.includes(u.fields.project.key))) return no(400);
      const { created } = await site.jira.createIssues(body.issueUpdates.map(u => u.fields));
      return reply(201, { issues: created.map(key => ({ key })), errors: [] });
    }
    if (at === 'POST /issue/bulkfetch') return reply(200, { issues: body.issueIdsOrKeys.filter(sees).map(k => ({ key: k, fields: site.issues.get(k).fields })) });
    if (at === 'POST /search/jql') return search(body.jql, body.fields);
    if (at === 'GET /search/jql') return search(url.searchParams.get('jql'), url.searchParams.get('fields').split(','));
    if (at === 'GET /user/search') return reply(200, []);
    if (at === 'POST /issueLink') {
      const [out, into] = [body.outwardIssue.key, body.inwardIssue.key];
      if (!sees(out) || !sees(into) || !who.edit.includes(projectOf(out))) return no();
      await site.jira.link(body.type.name, out, into);
      return reply(201);
    }
    if ((m = at.match(/^(\w+) \/issue\/([A-Z0-9_]+-\d+)(?:\/(\w+))?$/))) {
      const [, method, key, part] = m;
      if (!sees(key)) return no();
      if (method === 'GET' && !part) return reply(200, { key, fields: site.issues.get(key).fields });
      if (method === 'GET' && part === 'transitions') return reply(200, { transitions: [{ id: '21', to: { statusCategory: { key: 'indeterminate' } } }, { id: '31', to: { statusCategory: { key: 'done' } } }] });
      if (!who.edit.includes(projectOf(key))) return no(403);
      if (part === 'transitions') await site.jira.moveTo(key, body.transition.id === '31' ? 'done' : 'indeterminate');
      else if (part === 'remotelink') await site.jira.remoteLink(key, body.object.url, body.object.title);
      else if (part === 'comment') (site.issues.get(key).comments ??= []).push(body.body);
      else if (method === 'PUT' && body.update?.labels) await site.jira.setLabels(key, body.update.labels.filter(x => x.add).map(x => x.add), body.update.labels.filter(x => x.remove).map(x => x.remove));
      else if (method === 'PUT' && body.fields) Object.assign(site.issues.get(key).fields, body.fields);
      else throw new Error(`fake-forge: no answer for ${at}`);
      return part ? reply(201, {}) : reply(204);
    }
    throw new Error(`fake-forge: no answer for ${at}`);
  }

  async function confluence(who, path, init = {}) {
    const url = new URL(path, 'https://x.invalid');
    const at = `${init.method ?? 'GET'} ${url.pathname.replace('/wiki', '')}`;
    const list = await site.confluence.spaces();
    const keyOf = spaceId => list.find(s => s.id === String(spaceId))?.key;
    const sees = id => site.pages.has(String(id)) && who.spaces.includes(keyOf(site.pages.get(String(id)).spaceId));
    const links = p => ({ base: '', webui: p.url });
    const view = (p, adf) => ({ id: p.id, title: p.title, spaceId: p.spaceId, parentId: p.parentId ?? null, version: { number: p.version }, _links: links(p), ...(adf ? { body: { atlas_doc_format: { value: JSON.stringify(adf) } } } : {}) });
    let m;
    if (at === 'GET /api/v2/spaces') return reply(200, { results: list.filter(s => who.spaces.includes(s.key)) });
    if (at === 'GET /api/v2/pages') {
      const ids = url.searchParams.get('id')?.split(',');
      const found = ids ? (await site.confluence.pages(ids)) : await site.confluence.pagesIn(url.searchParams.get('space-id')?.split(',') ?? list.map(s => s.id));
      return reply(200, { results: found.filter(p => sees(p.id)).map(p => view(p, p.adf)), _links: { base: '' } });
    }
    if (at === 'POST /api/v2/pages') {
      const b = JSON.parse(init.body);
      if (!who.spaces.includes(keyOf(b.spaceId))) return no();
      try { return reply(200, view(await site.confluence.createPage({ spaceId: b.spaceId, parentId: b.parentId, title: b.title, html: b.body.value }))); } catch (e) { return reply(400, { errors: [{ title: e.message }] }); }
    }
    if ((m = at.match(/^(GET|PUT) \/api\/v2\/pages\/(\d+)$/))) {
      if (!sees(m[2])) return no();
      if (m[1] === 'GET') { const p = await site.confluence.page(m[2]); return reply(200, view(p, p.adf)); }
      const b = JSON.parse(init.body);
      await site.confluence.updatePage({ id: m[2], version: b.version.number - 1, adf: JSON.parse(b.body.value) });
      return reply(200, { id: m[2] });
    }
    if ((m = at.match(/^GET \/api\/v2\/pages\/(\d+)\/attachments$/))) return sees(m[1]) ? reply(200, { results: site.files.filter(f => f.pageId === m[1]).map(f => ({ id: f.id, title: f.name, mediaType: 'application/json', webuiLink: `/file/${f.id}` })), _links: { base: 'https://harbourline.invalid/wiki' } }) : no();
    if ((m = at.match(/^GET \/rest\/api\/content\/(\d+)\/child\/attachment\/(\w+)\/download$/))) return sees(m[1]) ? reply(200, site.files.find(f => f.id === m[2]).text) : no();
    if ((m = at.match(/^POST \/rest\/api\/content\/(\d+)\/child\/attachment$/))) {
      if (!sees(m[1])) return no();
      const [, name] = init.body.match(/filename="([^"]+)"/), json = JSON.parse(init.body.match(/application\/json\r\n\r\n([\s\S]*?)\r\n--/)[1]);
      return reply(200, { results: [{ id: (await site.confluence.attachJson({ pageId: m[1], filename: name, json })).id }] });
    }
    throw new Error(`fake-forge: no answer for ${at}`);
  }

  const kvs = {
    get: async k => structuredClone(kv.get(k)),
    set: async (k, v, o) => { if (o?.keyPolicy === 'FAIL_IF_EXISTS' && kv.has(k)) throw new Error('exists'); kv.set(k, structuredClone(v)); },
    delete: async k => { kv.delete(k); },
    getSecret: async k => kv.get(`secret:${k}`), setSecret: async (k, v) => { kv.set(`secret:${k}`, v); }, deleteSecret: async k => { kv.delete(`secret:${k}`); },
    query() {
      let prefix = '';
      const q = { where: (_, c) => { prefix = c.prefix; return q; }, limit: () => q, cursor: () => q, getMany: async () => ({ results: [...kv].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value: structuredClone(value) })) }) };
      return q;
    },
  };

  globalThis.__forge = {
    api: {
      asUser: () => ({ requestJira: (p, i) => jira(person, p, i), requestConfluence: (p, i) => confluence(person, p, i) }),
      asApp: () => { log.asApp++; return { requestJira: (p, i) => jira(all, p, i), requestConfluence: (p, i) => confluence(all, p, i) }; },
    },
    route: (parts, ...values) => parts.reduce((s, part, i) => s + encodeURIComponent(String(values[i - 1])) + part),
    fetch: async (url, init) => { if (!ai) throw new Error('fake-forge: nothing may leave Atlassian in this test'); return ai(url, init); },
    kvs, WhereConditions: { beginsWith: prefix => ({ prefix }) },
    Resolver: class { calls = {}; define(name, fn) { this.calls[name] = fn; } getDefinitions() { return this.calls; } },
    Queue: class { async push(job) { log.jobs.push(job.body); } },
    InvocationError: class { constructor(o) { Object.assign(this, o); } }, InvocationErrorCode: {},
  };
  const stubs = {
    '@forge/api': 'export default f.api; export const route = f.route; export const fetch = f.fetch;',
    '@forge/kvs': 'export const kvs = f.kvs; export const WhereConditions = f.WhereConditions;',
    '@forge/resolver': 'export default f.Resolver;',
    '@forge/events': 'export const Queue = f.Queue; export const InvocationError = f.InvocationError; export const InvocationErrorCode = f.InvocationErrorCode;',
  };
  registerHooks({
    resolve: (name, context, next) => (stubs[name] ? { url: `forge-stub:${name}`, shortCircuit: true } : next(name, context)),
    load(url, context, next) {
      if (url.startsWith('forge-stub:')) return { format: 'module', source: `const f = globalThis.__forge; ${stubs[url.slice(11)]}`, shortCircuit: true };
      if (url.endsWith('.json')) return { format: 'module', source: `export default ${fs.readFileSync(new URL(url), 'utf8')}`, shortCircuit: true };
      return next(url, context);
    },
  });

  return {
    site, log, kv,
    /** Puts a pretend AI service behind outside calls while fn runs. `answer` gets the request's messages and returns the model's words. */
    async withAi(answer, fn) {
      ai = async (url, init) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: answer(JSON.parse(init.body)) } }] }) });
      try { return await fn(); } finally { ai = null; }
    },
    /** Runs fn as this person. Background work (asApp) always runs as the app. */
    async as(who, fn) { const before = person; person = who; try { return await fn(); } finally { person = before; } },
  };
}
