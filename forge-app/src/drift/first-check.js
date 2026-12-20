// Has Drift read every page of a project at least once? Until it has, a score, a total, hours or a cost would be worked
// out from part of the work and look like the whole. So every screen, and the Rovo agent, leaves those out and says so.
// A single gap is shown as soon as it is found: it stands on its own, with the words that prove it.

/** A page check that has said nothing for this long isn't coming back. Pages wait their turn, and a slow AI takes minutes. */
export const STUCK = 60 * 60_000;
export const isChecking = (p, now = Date.now()) => p.state === 'checking' && now - Date.parse(p.at) < STUCK;

/**
 * @param {object[]} pages the project's watched pages (watch.js)
 * @returns {{ state: 'running'|'stopped'|'new', left?: number } | null} null once every page has been checked in full.
 *   left: spec sections still to check, when that is known for every page
 */
export function firstCheck(pages, now = Date.now()) {
  // a page that was deleted, or that the app can't open, will never be checked: the inbox warns about it instead
  const waiting = pages.filter(p => p.state !== 'done' && !p.checked && !p.gone);
  if (!waiting.length) return null;
  const running = waiting.filter(p => isChecking(p, now));
  if (!running.length) return { state: waiting.every(p => p.state === 'new') ? 'new' : 'stopped' };
  const specs = running.filter(p => p.kind !== 'meeting');
  const left = specs.reduce((n, p) => n + (p.left ?? 0), 0);
  return { state: 'running', ...(left && specs.every(p => p.left) ? { left } : {}) };
}

/** Links whose page Drift could read. A ticket compared with nothing can't count as matching. */
export const readLinks = (links, pages) => {
  const never = new Set(pages.filter(p => p.gone && !p.checked).map(p => p.pageId));
  return links.filter(l => !never.has(l.pageId));
};
