// What the model must send back for meeting notes: one entry for each ticket a line affects.
export const meetingSchema = {
  type: 'object',
  required: ['changes'],
  properties: {
    changes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['line', 'kind', 'ticket', 'ticketQuote', 'summary', 'proposedEdit', 'question', 'confidence'],
        properties: {
          line: { type: 'string', description: 'The line of the notes, such as N1' },
          kind: { type: 'string', enum: ['decision', 'question'] },
          ticket: { type: 'string', description: 'The ticket it affects, such as T1' },
          ticketQuote: { type: 'string', description: 'The exact words in that ticket that the decision overrules. Empty if the ticket does not mention it.' },
          summary: { type: 'string', description: 'What changed or is still open, in one short sentence' },
          proposedEdit: { type: 'string', description: 'For a decision: one acceptance criterion the ticket should have now. Otherwise empty.' },
          question: { type: 'string', description: 'For a question: the question to ask, in full. Otherwise empty.' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
      },
    },
  },
};
