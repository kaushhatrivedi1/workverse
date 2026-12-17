// The Confluence calls the drift app makes. `request` is requestConfluence from asUser() or asApp().
import { randomUUID } from 'node:crypto';
import { route } from '@forge/api';
import { readJson } from './http.js';

const MAX_FILE = 5 * 1024 * 1024;

export function confluenceClient(request) {
  return {
    /** Spaces this user can see, shared ones before personal ones. */
    async spaces() {
      const r = await readJson(await request(route`/wiki/api/v2/spaces?status=current&limit=100`, { headers: { accept: 'application/json' } }), 'Reading Confluence spaces');
      const personal = s => (s.type === 'personal' ? 1 : 0);
      return r.results.map(({ id, key, name, type }) => ({ id, key, name, type })).sort((a, b) => personal(a) - personal(b) || a.name.localeCompare(b.name));
    },

    /** The 100 pages changed most recently, newest first. */
    async recentPages() {
      const r = await readJson(await request(route`/wiki/api/v2/pages?status=current&sort=-modified-date&limit=100`, { headers: { accept: 'application/json' } }), 'Reading Confluence pages');
      return r.results.map(({ id, title }) => ({ id, title }));
    },

    /** One page with its content in the same document format Jira uses. */
    async page(id) {
      const p = await readJson(await request(route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format`, { headers: { accept: 'application/json' } }), 'Reading the Confluence page');
      return { id: p.id, title: p.title, spaceId: p.spaceId, version: p.version?.number ?? 1, url: `${p._links?.base ?? ''}${p._links?.webui ?? ''}`, adf: JSON.parse(p.body.atlas_doc_format.value) };
    },

    /** JSON files attached to a page, newest first. Big ones are skipped, since the app would run out of memory. */
    async jsonFiles(pageId) {
      const r = await readJson(await request(route`/wiki/api/v2/pages/${pageId}/attachments?sort=-modified-date&limit=100`, { headers: { accept: 'application/json' } }), 'Reading attachments');
      return r.results.filter(a => (/\.json$/i.test(a.title) || /json/.test(a.mediaType ?? '')) && (a.fileSize ?? 0) <= MAX_FILE).slice(0, 5)
        .map(a => ({ id: a.id, name: a.title, url: a.webuiLink && r._links?.base ? `${r._links.base}${a.webuiLink}` : undefined }));
    },

    async fileText(pageId, id) {
      const res = await request(route`/wiki/rest/api/content/${pageId}/child/attachment/${id}/download`);
      if (!res.ok) await readJson(res, 'Downloading the file'); // throws, with the reason
      return res.text();
    },

    async createPage({ spaceId, title, html }) {
      const p = await readJson(await request(route`/wiki/api/v2/pages`, {
        method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ spaceId, status: 'current', title, body: { representation: 'storage', value: html } }),
      }), `Creating the page "${title}"`);
      return { id: p.id, title: p.title, spaceId: p.spaceId, version: p.version?.number ?? 1, url: `${p._links?.base ?? ''}${p._links?.webui ?? ''}` };
    },

    /** Uploads a JSON file to a page. The multipart body is built by hand, which is safe because it is all text. */
    async attachJson({ pageId, filename, json }) {
      const boundary = `drift-${randomUUID()}`;
      const body = [
        `--${boundary}`,
        `Content-Disposition: form-data; name="file"; filename="${filename}"`,
        'Content-Type: application/json', '',
        JSON.stringify(json, null, 2),
        `--${boundary}`,
        'Content-Disposition: form-data; name="minorEdit"', '',
        'true',
        `--${boundary}--`, '',
      ].join('\r\n');
      const r = await readJson(await request(route`/wiki/rest/api/content/${pageId}/child/attachment`, {
        method: 'POST', headers: { accept: 'application/json', 'X-Atlassian-Token': 'nocheck', 'content-type': `multipart/form-data; boundary=${boundary}` }, body,
      }), `Attaching ${filename}`);
      return { id: r.results[0].id, filename };
    },
  };
}
