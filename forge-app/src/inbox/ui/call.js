import { invoke } from '@forge/bridge';

/** Calls the back end. It answers with { error } for anything the reader can act on. */
export async function call(name, payload) {
  const r = await invoke(name, payload);
  if (r?.error) throw new Error(r.error);
  return r;
}

export const errorText = e => e?.message || 'Something went wrong. Reload the page and try again.';
