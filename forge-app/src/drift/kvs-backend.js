// Forge KVS behind the small interface that store.js expects.
import { kvs, WhereConditions } from '@forge/kvs';

export const kvsBackend = {
  get: key => kvs.get(key),
  set: (key, value) => kvs.set(key, value),
  delete: key => kvs.delete(key),
  // only if nothing is there yet. The docs don't say how a refusal looks, so the caller reads the key back
  setIfEmpty: (key, value) => kvs.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' }).catch(e => console.log(`Not set: ${e.code ?? e.message}`)),
  async list(prefix) {
    const out = [];
    let cursor;
    do {
      let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...page.results.map(({ key, value }) => ({ key, value })));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  },
};
