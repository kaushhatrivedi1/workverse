// The Confluence calls the drift app makes. `request` is requestConfluence from asUser() or asApp().
import { randomUUID } from 'node:crypto';
import { route } from '@forge/api';
import { readJson } from './http.js';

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

    async createPage({ spaceId, title, html }) {
      const p = await readJson(await request(route`/wiki/api/v2/pages`, {
        method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ spaceId, status: 'current', title, body: { representation: 'storage', value: html } }),
      }), `Creating the page "${title}"`);
      return { id: p.id, title: p.title, spaceId: p.spaceId, version: p.version?.number ?? 1, url: `${p._links?.base ?? ''}${p._links?.webui ?? ''}` };
    },

    /**
     * The JSON files attached to a page, with their text. Listed with REST v2; the bytes come from the v1 download
     * endpoint, because the download links v2 returns can't be fetched by apps.
     */
    async jsonAttachments(pageId) {
      const r = await readJson(await request(route`/wiki/api/v2/pages/${pageId}/attachments?limit=50`, { headers: { accept: 'application/json' } }), 'Listing the page\'s files');
      const json = r.results.filter(a => /json/.test(a.mediaType ?? '') || /\.json$/i.test(a.title ?? ''));
      return Promise.all(json.map(async a => {
        const res = await request(route`/wiki/rest/api/content/${pageId}/child/attachment/${a.id}/download`, {});
        if (!res.ok) await readJson(res, `Downloading ${a.title}`); // throws with Atlassian's reason
        const base = r._links?.base ?? '';
        return { id: a.id, title: a.title, text: await res.text(), url: a.webuiLink ? `${base}${a.webuiLink}` : `${base}${a._links?.webui ?? ''}` };
      }));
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
