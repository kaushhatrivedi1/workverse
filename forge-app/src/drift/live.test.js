import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketNeedsCheck } from './live.js';

test('new tickets and wording edits are checked; status moves are not', () => {
  assert.equal(ticketNeedsCheck({ eventType: 'avi:jira:created:issue' }), true);
  assert.equal(ticketNeedsCheck({ eventType: 'avi:jira:updated:issue', changelog: { items: [{ field: 'description' }] } }), true);
  assert.equal(ticketNeedsCheck({ eventType: 'avi:jira:updated:issue', changelog: { items: [{ field: 'Summary' }] } }), true);
  assert.equal(ticketNeedsCheck({ eventType: 'avi:jira:updated:issue', changelog: { items: [{ field: 'status' }, { field: 'assignee' }] } }), false);
  assert.equal(ticketNeedsCheck({ eventType: 'avi:jira:updated:issue' }), true);
});
