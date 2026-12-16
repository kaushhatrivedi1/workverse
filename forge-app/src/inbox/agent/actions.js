// The Rovo agent's two actions. Both only read, and both look as the person asking.
import { explainTicket, listGaps } from '../../drift/ask.js';
import { confluence, jira, needsAccess, store } from '../shared.js';

const TICKET = /^[A-Z][A-Z0-9_]*-\d+$/;
const PROJECT = /^[A-Z][A-Z0-9_]*$/;
// Rovo fills these in from a chat, so they can be anything
const clean = (value, shape) => { const s = String(value ?? '').trim().toUpperCase(); return shape.test(s) ? s : null; };

// what went wrong, in words the agent can pass on
async function answer(name, fn) {
  try { return await fn(); } catch (e) {
    if (needsAccess(e)) return { error: 'Drift needs your permission to read Jira and Confluence as you. Open the Drift inbox in your Jira project, allow access, then ask again.' };
    console.error(`${name}: ${e.message}`);
    if ([400, 403, 404].includes(e.status)) return { error: "Couldn't find that project or ticket, or you don't have access to it." };
    return { error: `Couldn't read that just now. ${e.message}` };
  }
}

export const driftListGaps = ({ projectKey, context }) => answer('List gaps', async () => {
  let project = clean(projectKey, PROJECT) ?? clean(context?.jira?.projectKey, PROJECT);
  if (!project) {
    const used = new Set((await store.allLinks()).map(l => l.issueKey.slice(0, l.issueKey.lastIndexOf('-'))));
    if (used.size !== 1) return { error: 'Which Jira project? Ask for its key, for example ACME.' };
    [project] = used;
  }
  return listGaps({ projectKey: project, jira: jira(), confluence: confluence(), store });
});

export const driftExplainTicket = ({ ticketKey, context }) => answer('Explain ticket', async () => {
  const issueKey = clean(ticketKey, TICKET) ?? clean(context?.jira?.issueKey, TICKET);
  if (!issueKey) return { error: 'Which ticket? Ask for its key, for example ACME-12.' };
  return explainTicket({ issueKey, jira: jira(), confluence: confluence(), store });
});
