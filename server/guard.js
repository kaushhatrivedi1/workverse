// Who may talk to the local API. It holds a Jira token and can write to Jira, so it answers only this computer, and
// only pages served from it: otherwise any website open in the browser could send it requests in the background.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/i;

const isLocal = host => { try { return LOCAL.test(new URL(`http://${host}`).hostname); } catch { return false; } };

/** Why a request is refused, or null. */
export function refuse(req) {
  // a website can point its own name at this computer; the Host header still says that name
  if (!isLocal(req.headers.host ?? '')) return 'This API only answers on localhost.';
  // browsers say which page is calling
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let ok = false;
    try { ok = LOCAL.test(new URL(origin).hostname); } catch { /* "null" or nonsense */ }
    if (!ok) return 'This API only answers pages on localhost.';
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') return 'This API only answers pages on localhost.';
  return null;
}

export const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
/** A Jira issue key, safe to put in an address. */
export function issueKey(value) {
  if (typeof value !== 'string' || !ISSUE_KEY.test(value)) throw Object.assign(new Error("That isn't a Jira issue key."), { status: 400 });
  return value;
}

/** A name that is safe as one part of a file path: no slashes, and never "." or "..". */
export function fileName(value) {
  const s = String(value ?? '').replace(/[^a-z0-9.-]/gi, '');
  if (!s || /^\.+$/.test(s)) throw Object.assign(new Error('That name is not allowed.'), { status: 400 });
  return s;
}

/** The placement of a room scan. Nothing else can be changed, above all not which file it points at. */
export function scanPatch(body) {
  const num = v => typeof v === 'number' && Number.isFinite(v);
  const out = {};
  if (num(body?.rotationY)) out.rotationY = body.rotationY;
  if (body?.scale === null || num(body?.scale)) out.scale = body.scale;
  if (Array.isArray(body?.offset) && body.offset.length <= 3 && body.offset.every(num)) out.offset = body.offset;
  return out;
}
