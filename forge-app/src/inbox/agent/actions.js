// The Rovo agent's actions. The GET ones only read. Approve and dismiss are UPDATE actions, so Rovo shows the person
// a Confirm button before they run: that click is the approval. Everything runs as the person asking.
import { pageOf, readablePages } from '../../drift/access.js';
import { explainTicket, listGaps, recentGaps } from '../../drift/ask.js';
import { approve, DecisionError, dismiss } from '../../drift/decide.js';
import { confluence, jira, needsAccess, store } from '../shared.js';

const TICKET = /^[A-Z][A-Z0-9_]*-\d+$/;
const PROJECT = /^[A-Z][A-Z0-9_]*$/;
// Rovo fills these in from a chat, so they can be anything
const clean = (value, shape) => { const s = String(value ?? '').trim().toUpperCase(); return shape.test(s) ? s : null; };

// what went wrong, in words the agent can pass on
async function answer(name, fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof DecisionError) return { error: e.message };
    if (needsAccess(e)) return { error: 'Drift needs your permission to read Jira and Confluence as you. Open the Drift inbox in your Jira project, allow access, then ask again.' };
    console.error(`${name}: ${e.message}`);
    if ([400, 403, 404].includes(e.status)) return { error: "Couldn't find that project or ticket, or you don't have access to it." };
    return { error: `Couldn't read that just now. ${e.message}` };
  }
}

// the project asked about, the one on screen, or the only one Drift knows
async function projectFor(projectKey, context) {
  const project = clean(projectKey, PROJECT) ?? clean(context?.jira?.projectKey, PROJECT);
  if (project) return project;
  const used = new Set((await store.allLinks()).map(l => l.issueKey.slice(0, l.issueKey.lastIndexOf('-'))));
  return used.size === 1 ? [...used][0] : null;
}
const WHICH_PROJECT = { error: 'Which Jira project? Ask for its key, for example ACME.' };

export const driftListGaps = ({ projectKey, context }) => answer('List gaps', async () => {
  const project = await projectFor(projectKey, context);
  if (!project) return WHICH_PROJECT;
  return listGaps({ projectKey: project, jira: jira(), confluence: confluence(), store });
});

export const driftWhatsNew = ({ projectKey, hours, context }) => answer("What's new", async () => {
  const project = await projectFor(projectKey, context);
  if (!project) return WHICH_PROJECT;
  const h = Math.min(24 * 14, Math.max(1, Number(hours) || 24));
  return recentGaps({ projectKey: project, hours: h, confluence: confluence(), store });
});

// the gap the chat means, if this person may see it
async function gapFor(ticketKey, gapId) {
  const issueKey = clean(ticketKey, TICKET);
  const id = String(gapId ?? '').trim();
  if (!issueKey || !id) throw new DecisionError('Which gap? Call explain-ticket or whats-new first and use the gapId it returns.');
  const finding = await store.getFinding(issueKey, id);
  const visible = finding && (!pageOf(finding) || (await readablePages([pageOf(finding)], confluence())).size > 0);
  if (!visible) throw new DecisionError(`There is no open gap ${id} on ${issueKey}. Call explain-ticket to see the current ones.`);
  return { issueKey, id, finding };
}

const who = (payload, request) => request?.principal?.accountId ?? payload?.context?.accountId ?? payload?.context?.principal?.accountId;

export const driftApproveGap = (payload, request) => answer('Approve gap', async () => {
  const { issueKey, id, finding } = await gapFor(payload.ticketKey, payload.gapId);
  const how = payload.how === 'comment' || !finding.proposedEdit ? 'comment' : 'edit';
  const words = String(payload.words ?? '').trim() || undefined;
  await approve({ issueKey, id, how, words, accountId: who(payload, request), jira: jira(), store });
  return { done: how === 'edit' ? `Updated the description of ${issueKey}.` : `Posted the comment on ${issueKey}.`, ticket: issueKey, link: `/browse/${issueKey}` };
});

export const driftDismissGap = (payload, request) => answer('Dismiss gap', async () => {
  const { issueKey, id } = await gapFor(payload.ticketKey, payload.gapId);
  await dismiss({ issueKey, id, accountId: who(payload, request), store });
  return { done: `Dismissed. Nothing was written to ${issueKey}, and this gap won't come back when the ticket is checked again.` };
});

export const driftExplainTicket = ({ ticketKey, context }) => answer('Explain ticket', async () => {
  const issueKey = clean(ticketKey, TICKET) ?? clean(context?.jira?.issueKey, TICKET);
  if (!issueKey) return { error: 'Which ticket? Ask for its key, for example ACME-12.' };
  return explainTicket({ issueKey, jira: jira(), confluence: confluence(), store });
});
