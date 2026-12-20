// The Jira calls the drift app makes. `request` is requestJira from asUser() or asApp().
import { route } from '@forge/api';
import { ApiError, readJson } from './http.js';

const PREFERRED_TYPES = ['story', 'user story', 'task', 'feature'];
// fields we fill in, or that Jira fills in itself
const HANDLED = ['summary', 'description', 'labels', 'project', 'issuetype', 'reporter'];

export function jiraClient(request) {
  const get = async (path, what) => readJson(await request(path, { headers: { accept: 'application/json' } }), what);

  return {
    async issue(key) {
      const r = await get(route`/rest/api/3/issue/${key}?fields=summary,description`, `Reading ${key}`);
      return { key: r.key, summary: r.fields.summary, adf: r.fields.description };
    },

    /** Several issues in one go. Any that are gone, or that this person can't see, are left out. */
    async issues(keys) {
      const found = [];
      for (let i = 0; i < keys.length; i += 100) {
        const r = await readJson(await request(route`/rest/api/3/issue/bulkfetch`, {
          method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ issueIdsOrKeys: keys.slice(i, i + 100), fields: ['summary', 'description', 'status'] }),
        }), 'Reading tickets');
        found.push(...r.issues.map(x => ({ key: x.key, summary: x.fields.summary, adf: x.fields.description, status: x.fields.status?.name, done: x.fields.status?.statusCategory?.key === 'done' })));
      }
      return found;
    },

    /** Whether this person may see a project at all. */
    async canBrowse(projectKey) {
      const res = await request(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=BROWSE_PROJECTS`, { headers: { accept: 'application/json' } });
      if (res.status === 400 || res.status === 403 || res.status === 404) return false;
      const r = await readJson(res, `Checking your access to ${projectKey}`);
      return r.permissions?.BROWSE_PROJECTS?.havePermission === true;
    },

    /** Whether this person may edit the ticket. False too when they can't open it. */
    async canEdit(key) {
      const res = await request(route`/rest/api/3/mypermissions?issueKey=${key}&permissions=EDIT_ISSUES`, { headers: { accept: 'application/json' } });
      if (res.status === 400 || res.status === 403 || res.status === 404) return false;
      const r = await readJson(res, `Checking your access to ${key}`);
      return r.permissions?.EDIT_ISSUES?.havePermission === true;
    },

    async setDescription(key, adf) {
      const res = await request(route`/rest/api/3/issue/${key}`, {
        method: 'PUT', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ fields: { description: adf } }),
      });
      if (!res.ok) await readJson(res, `Updating ${key}`); // throws, with the reason
    },

    async comment(key, adf) {
      await readJson(await request(route`/rest/api/3/issue/${key}/comment`, {
        method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ body: adf }),
      }), `Commenting on ${key}`);
    },

    /** Up to 100 of a project's unfinished issues, the most recently changed ones if there are more. */
    async openIssues(projectKey) {
      const jql = `project = "${projectKey}" AND statusCategory != Done ORDER BY updated DESC`;
      const r = await get(route`/rest/api/3/search/jql?jql=${jql}&fields=summary,description&maxResults=100`, `Reading tickets in ${projectKey}`);
      return r.issues.map(i => ({ key: i.key, summary: i.fields.summary, adf: i.fields.description }));
    },

    /** A project's unfinished tickets without their descriptions, oldest key first, up to 500. */
    async unfinished(projectKey, { inSprint = false } = {}) {
      const jql = `project = "${projectKey}"${inSprint ? ' AND sprint in openSprints()' : ''} AND statusCategory != Done ORDER BY key ASC`;
      const found = [];
      let next = null;
      do {
        const r = await get(next
          ? route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status&maxResults=100&nextPageToken=${next}`
          : route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status&maxResults=100`, `Reading tickets in ${projectKey}`);
        found.push(...r.issues.map(i => ({ key: i.key, summary: i.fields.summary, status: i.fields.status?.name })));
        next = r.nextPageToken;
      } while (next && found.length < 500);
      return found;
    },

    /** An issue type we can create with only a summary, description and label. */
    async creatableType(projectKey) {
      const r = await get(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=100`, 'Reading issue types');
      const rank = t => { const i = PREFERRED_TYPES.indexOf(t.name.toLowerCase()); return i < 0 ? PREFERRED_TYPES.length : i; };
      const types = (r.issueTypes ?? r.values ?? []).filter(t => !t.subtask && (t.hierarchyLevel ?? 0) === 0).sort((a, b) => rank(a) - rank(b));
      if (!types.length) throw new Error(`You can't create issues in ${projectKey}. Ask a project admin for access.`);
      const blocked = [];
      for (const t of types) {
        const f = await get(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes/${t.id}?maxResults=200`, 'Reading issue fields');
        const fields = f.fields ?? f.values ?? [];
        const missing = fields.filter(x => x.required && !x.hasDefaultValue && !HANDLED.includes(x.fieldId));
        if (!missing.length) return { id: t.id, name: t.name, fields: fields.map(x => x.fieldId) };
        blocked.push(`${t.name} needs ${missing.map(x => x.name).join(', ')}`);
      }
      throw new Error(`Every issue type in ${projectKey} has extra required fields: ${blocked.join('; ')}.`);
    },

    /**
     * Creates up to 50 issues in one call. Jira can accept some and reject others.
     * @returns {Promise<{ created: (string|null)[], errors: string[] }>} created[i] is the key for fieldSets[i]
     */
    async createIssues(fieldSets) {
      const res = await request(route`/rest/api/3/issue/bulk`, {
        method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ issueUpdates: fieldSets.map(fields => ({ fields })) }),
      });
      let body;
      try { body = await readJson(res, 'Creating tickets'); } catch (e) {
        // when every issue is rejected Jira answers 400 with the same per-issue error list
        if (!(e instanceof ApiError) || !Array.isArray(e.body?.errors)) throw e;
        body = { issues: [], errors: e.body.errors };
      }
      const failed = new Set((body.errors ?? []).map(e => e.failedElementNumber));
      const keys = (body.issues ?? []).map(i => i.key);
      const errors = (body.errors ?? []).flatMap(e => [
        ...(e.elementErrors?.errorMessages ?? []),
        ...Object.entries(e.elementErrors?.errors ?? {}).map(([k, v]) => `${k}: ${v}`),
      ]);
      return { created: fieldSets.map((_, i) => (failed.has(i) ? null : keys.shift() ?? null)), errors: [...new Set(errors)] };
    },
  };
}
