// Which Jira events mean a ticket's wording changed, so it is worth checking again.
const WORDING = new Set(['summary', 'description']);

/** A new ticket, or an edit to its summary or description. Status moves, assignees and comments are skipped. */
export function ticketNeedsCheck(event) {
  if (event.eventType === 'avi:jira:created:issue') return true;
  const items = event.changelog?.items;
  if (!Array.isArray(items)) return true; // no changelog to go by, so check rather than miss an edit
  return items.some(i => WORDING.has(String(i.field ?? i.fieldId ?? '').toLowerCase()));
}
