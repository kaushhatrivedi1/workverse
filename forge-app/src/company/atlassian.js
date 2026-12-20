// The Jira and Confluence calls Workverse's company pages make. `request` is requestJira / requestConfluence from
// asUser() (screens: the person's own permissions apply) or asApp(). Built on the Drift clients' error handling.
import { route } from '@forge/api';
import { confluenceClient } from '../drift/clients/confluence.js';
import { jiraClient } from '../drift/clients/jira.js';
import { readJson } from '../drift/clients/http.js';

const JSON_HEADERS = { accept: 'application/json', 'content-type': 'application/json' };

export function companyJira(request) {
  const base = jiraClient(request);
  const get = async (path, what) => readJson(await request(path, { headers: { accept: 'application/json' } }), what);
  const send = async (path, method, body, what) => {
    const res = await request(path, { method, headers: JSON_HEADERS, body: JSON.stringify(body) });
    if (res.status === 204) return null;
    return readJson(res, what);
  };
  const transitionIds = new Map();

  return {
    createIssues: base.createIssues,

    /** A project by key, or null when it doesn't exist or this person can't see it. */
    async project(key) {
      const res = await request(route`/rest/api/3/project/${key}`, { headers: { accept: 'application/json' } });
      if (res.status === 404) return null;
      const p = await readJson(res, `Reading project ${key}`);
      return { id: p.id, key: p.key, name: p.name, style: p.style, type: p.projectTypeKey };
    },

    /** The issue types of a project with the fields each can be created with. */
    async createMeta(projectKey) {
      const r = await get(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=100`, `Reading issue types in ${projectKey}`);
      const types = [];
      for (const t of r.issueTypes ?? r.values ?? []) {
        const f = await get(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes/${t.id}?maxResults=200`, `Reading fields in ${projectKey}`);
        types.push({ id: t.id, name: t.name, subtask: Boolean(t.subtask), level: t.hierarchyLevel ?? 0, fields: (f.fields ?? f.values ?? []).map(x => ({ id: x.fieldId, name: x.name, required: x.required && !x.hasDefaultValue })) });
      }
      return types;
    },

    /** Every issue a JQL query finds, 100 at a time, up to `limit`. */
    async search(jql, fields, { limit = 3000 } = {}) {
      const out = [];
      let nextPageToken;
      do {
        const r = await send(route`/rest/api/3/search/jql`, 'POST', { jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }, 'Searching Jira');
        out.push(...r.issues);
        nextPageToken = r.nextPageToken;
      } while (nextPageToken && out.length < limit);
      return out;
    },

    /** Moves an issue into a status of this category ("indeterminate" is in progress, "done" is done). */
    async moveTo(key, category, cacheKey) {
      const cached = cacheKey && transitionIds.get(`${cacheKey}:${category}`);
      if (cached) {
        const res = await request(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ transition: { id: cached } }) });
        if (res.ok) return true;
      }
      const r = await get(route`/rest/api/3/issue/${key}/transitions`, `Reading the statuses of ${key}`);
      const t = r.transitions.find(x => x.to?.statusCategory?.key === category);
      if (!t) return false;
      await send(route`/rest/api/3/issue/${key}/transitions`, 'POST', { transition: { id: t.id } }, `Moving ${key}`);
      if (cacheKey) transitionIds.set(`${cacheKey}:${category}`, t.id);
      return true;
    },

    /** "outward blocks inward": the inward issue can't finish before the outward one. */
    link: (type, outwardKey, inwardKey) => send(route`/rest/api/3/issueLink`, 'POST', { type: { name: type }, outwardIssue: { key: outwardKey }, inwardIssue: { key: inwardKey } }, `Linking ${outwardKey} and ${inwardKey}`),

    remoteLink: (key, url, title) => send(route`/rest/api/3/issue/${key}/remotelink`, 'POST', { object: { url, title } }, `Adding a link to ${key}`),

    setLabels: (key, add, remove) => send(route`/rest/api/3/issue/${key}`, 'PUT', { update: { labels: [...remove.map(l => ({ remove: l })), ...add.map(l => ({ add: l }))] } }, `Updating ${key}`),

    async isAdmin() {
      const r = await get(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, 'Checking permissions');
      return Boolean(r.permissions?.ADMINISTER?.havePermission);
    },

    async baseUrl() {
      const r = await get(route`/rest/api/3/serverInfo`, 'Reading the site address');
      return r.baseUrl;
    },
  };
}

export function companyConfluence(request) {
  const base = confluenceClient(request);
  const get = async (path, what) => readJson(await request(path, { headers: { accept: 'application/json' } }), what);
  const view = p => ({ id: p.id, title: p.title, spaceId: p.spaceId, version: p.version?.number ?? 1, url: p._links?.webui ? `${p._links?.base ?? ''}${p._links.webui}` : null });

  return {
    spaces: base.spaces,
    attachJson: base.attachJson,

    async createPage({ spaceId, parentId, title, html }) {
      const p = await readJson(await request(route`/wiki/api/v2/pages`, {
        method: 'POST', headers: JSON_HEADERS,
        body: JSON.stringify({ spaceId, status: 'current', title, ...(parentId ? { parentId } : {}), body: { representation: 'storage', value: html } }),
      }), `Creating the page "${title}"`);
      return { ...view(p), url: `${p._links?.base ?? ''}${p._links?.webui ?? ''}` };
    },

    /** The pages in these spaces without their content, most recently changed first, up to 250. */
    async pagesIn(spaceIds) {
      const r = await get(route`/wiki/api/v2/pages?space-id=${spaceIds.join(',')}&status=current&sort=-modified-date&limit=250`, 'Listing Confluence pages');
      const base = r._links?.base ?? '';
      return r.results.map(p => ({ ...view(p), parentId: p.parentId ?? null, url: p._links?.webui ? `${base}${p._links.webui}` : null }));
    },

    /** Several pages with their content, up to 250 at a time. Pages this person can't see are left out. */
    async pages(ids) {
      const out = [];
      for (let i = 0; i < ids.length; i += 250) {
        const chunk = ids.slice(i, i + 250).join(',');
        const r = await get(route`/wiki/api/v2/pages?id=${chunk}&body-format=atlas_doc_format&limit=250`, 'Reading Confluence pages');
        const base = r._links?.base ?? '';
        out.push(...r.results.map(p => ({ ...view(p), url: p._links?.webui ? `${base}${p._links.webui}` : null, adf: p.body?.atlas_doc_format?.value ? JSON.parse(p.body.atlas_doc_format.value) : null })));
      }
      return out;
    },

    async page(id) {
      const p = await get(route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format`, 'Reading the Confluence page');
      return { ...view(p), url: `${p._links?.base ?? ''}${p._links?.webui ?? ''}`, adf: JSON.parse(p.body.atlas_doc_format.value) };
    },

    /** Saves a new version. Fails if someone else saved in between, so their change isn't lost. */
    async updatePage({ id, title, version, adf, message }) {
      await readJson(await request(route`/wiki/api/v2/pages/${id}`, {
        method: 'PUT', headers: JSON_HEADERS,
        body: JSON.stringify({ id, status: 'current', title, body: { representation: 'atlas_doc_format', value: JSON.stringify(adf) }, version: { number: version + 1, message } }),
      }), `Saving "${title}"`);
    },
  };
}
