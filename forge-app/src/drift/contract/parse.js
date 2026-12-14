// Reads an API file (OpenAPI 3, Swagger 2 or a Postman collection, as JSON) into one simple list of endpoints.

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
// OpenAPI says to ignore these as header parameters, because they are described elsewhere
const USUAL_HEADERS = ['accept', 'content-type', 'authorization'];
const MAX_DEPTH = 12;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @typedef {{ names: string[], required: string[], open: boolean }} Fields open means the file allows or hides other fields
 * @typedef {{ method: string, path: string, params: string[], headers: string[], request: Fields, response: Fields }} Endpoint
 *   params are path and query parameters; headers are the required ones
 * @returns {{ title: string, endpoints: Endpoint[] } | null} null when the JSON isn't an API description
 */
export function readContract(json) {
  if (!isObject(json)) return null;
  if (isObject(json.paths) && (json.openapi || json.swagger)) return { title: json.info?.title ?? 'API', endpoints: fromOpenApi(json) };
  if (Array.isArray(json.item) && json.info) return { title: json.info.name ?? 'API', endpoints: fromPostman(json.item) };
  return null;
}

// ---- OpenAPI and Swagger ----
function fromOpenApi(api) {
  const follow = (node, depth = 0) => {
    if (!isObject(node) || typeof node.$ref !== 'string') return node;
    if (!node.$ref.startsWith('#/') || depth > MAX_DEPTH) return null; // in another file, or going in circles
    const target = node.$ref.slice(2).split('/').reduce((at, part) => at?.[decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~')], api);
    return follow(target, depth + 1) ?? null;
  };

  // every property name at any depth, because tickets name nested fields without saying where they sit
  const fieldsOf = schemas => {
    const names = new Set();
    const required = new Set();
    let open = false;
    const visit = (raw, depth, top) => {
      const s = follow(raw);
      if (!isObject(s) || depth > MAX_DEPTH) { open = true; return; }
      const props = Object.entries(s.properties ?? {});
      for (const [name, value] of props) { names.add(name); visit(value, depth + 1, false); }
      if (top) for (const r of s.required ?? []) required.add(r);
      if (s.items) visit(s.items, depth + 1, false);
      for (const part of s.allOf ?? []) visit(part, depth + 1, top);
      for (const part of [...(s.oneOf ?? []), ...(s.anyOf ?? [])]) visit(part, depth + 1, false);
      if (s.additionalProperties) open = true;
      const described = props.length || s.items || s.allOf || s.oneOf || s.anyOf;
      if (!described && (s.type === 'object' || (top && !s.type))) open = true;
    };
    schemas.forEach(s => visit(s, 0, true));
    return { names: [...names], required: [...required], open: open || !schemas.length };
  };
  const jsonSchemas = content => Object.entries(content ?? {}).filter(([type]) => /json|\*\/\*/.test(type)).map(([, c]) => c?.schema ?? {});

  const out = [];
  for (const [path, rawItem] of Object.entries(api.paths)) {
    const item = follow(rawItem);
    if (!isObject(item)) continue;
    for (const method of METHODS.filter(m => isObject(item[m]))) {
      const op = item[method];
      // the operation's own parameters win over the path's
      const params = new Map([...(item.parameters ?? []), ...(op.parameters ?? [])].map(p => follow(p)).filter(isObject).map(p => [`${p.in}:${p.name}`, p]));
      const all = [...params.values()];
      const form = all.filter(p => p.in === 'formData');
      const body = all.filter(p => p.in === 'body').map(p => p.schema ?? {});
      const request = fieldsOf([...jsonSchemas(follow(op.requestBody)?.content), ...body]);
      const good = Object.entries(op.responses ?? {}).filter(([code]) => /^(2|default)/i.test(code)).map(([, r]) => follow(r)).filter(isObject);
      out.push({
        method: method.toUpperCase(), path,
        params: all.filter(p => p.in === 'path' || p.in === 'query').map(p => p.name),
        headers: all.filter(p => p.in === 'header' && p.required && !USUAL_HEADERS.includes(p.name.toLowerCase())).map(p => p.name),
        request: form.length ? { names: form.map(p => p.name), required: form.filter(p => p.required).map(p => p.name), open: false } : request,
        response: fieldsOf(good.flatMap(r => [...jsonSchemas(r.content), ...(r.schema ? [r.schema] : [])])),
      });
    }
  }
  return out;
}

// ---- Postman ----
// A collection holds examples, not rules, so nothing in it is "required" and other fields may exist
function fromPostman(items) {
  const keys = text => {
    const names = new Set();
    const visit = v => { if (Array.isArray(v)) v.forEach(visit); else if (isObject(v)) for (const [k, x] of Object.entries(v)) { names.add(k); visit(x); } };
    try { visit(JSON.parse(text)); } catch { /* not a JSON example */ }
    return [...names];
  };
  const fields = names => ({ names, required: [], open: !names.length });
  return items.flatMap(i => {
    if (Array.isArray(i.item)) return fromPostman(i.item);
    const r = i.request;
    if (!isObject(r)) return [];
    const raw = typeof r.url === 'string' ? r.url : r.url?.raw ?? '';
    const path = Array.isArray(r.url?.path) ? `/${r.url.path.join('/')}` : raw.replace(/^(https?:\/\/[^/]+|\{\{[^}]+\}\})/, '').split('?')[0];
    if (!path.startsWith('/')) return [];
    return [{
      method: (r.method ?? 'GET').toUpperCase(), path, headers: [], params: (r.url?.query ?? []).map(q => q.key).filter(Boolean),
      request: fields(keys(r.body?.raw)), response: fields([...new Set((i.response ?? []).flatMap(x => keys(x.body)))]),
    }];
  });
}
