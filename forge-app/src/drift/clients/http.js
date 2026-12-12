// Turns a Forge fetch response into JSON, or an error that says what Atlassian said.

export class ApiError extends Error {
  constructor(what, status, body) {
    super(`${what} failed (${status}): ${reason(body)}`);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.reason = reason(body);
  }
}

function reason(body) {
  if (!body) return 'no details given';
  if (typeof body === 'string') return body.slice(0, 200);
  const parts = [
    ...(body.errorMessages ?? []),
    ...(Array.isArray(body.errors)
      ? body.errors.map(e => [e.title, e.detail].filter(Boolean).join(': '))
      : Object.entries(body.errors ?? {}).map(([field, msg]) => `${field}: ${msg}`)),
    ...(body.message ? [body.message] : []),
  ].filter(Boolean);
  return parts.join('; ') || 'no details given';
}

export async function readJson(res, what) {
  const text = await res.text();
  let body = text;
  try { body = JSON.parse(text); } catch { /* some errors come back as plain text */ }
  if (!res.ok) throw new ApiError(what, res.status, body);
  return body;
}
