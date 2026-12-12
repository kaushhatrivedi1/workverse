// In prompts, tickets are T1, T2 and source lines are R1 or N1. People don't know those names, so put real ones back.

/** @param {{ own: object, tickets: { key: string }[], letter?: string, name?: string }} o letter and name describe the source's lines */
export function plainWords(text, { own, tickets, letter, name }) {
  let out = text.replace(/\b(?:ticket )?T(\d+)(?:\.\d+)?\b/gi, (label, n) => { const t = tickets[n - 1]; return !t ? label : t === own ? 'this ticket' : t.key; });
  if (letter) out = out.replace(new RegExp(`\\b(?:(?:spec |notes )?line )?${letter}\\d+\\b`, 'g'), name);
  return out.replace(/^[a-z]/, c => c.toUpperCase());
}

/** "T3" -> the third ticket. */
export const ticketAt = (label, tickets) => tickets[Number(/^T(\d+)$/.exec(label)?.[1]) - 1];
