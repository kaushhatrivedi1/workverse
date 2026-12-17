// What the model must send back for a spec check: one verdict per spec line.
export const specCheckSchema = {
  type: 'object',
  required: ['lines'],
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        required: ['line', 'verdict', 'ticket', 'ticketQuote', 'summary', 'proposedEdit', 'confidence'],
        properties: {
          line: { type: 'string', description: 'The spec line, such as R1' },
          verdict: { type: 'string', enum: ['covered', 'different', 'missing', 'not_a_requirement'] },
          ticket: { type: 'string', description: 'The ticket that needs to change, such as T1. Empty unless the verdict is different or missing.' },
          ticketQuote: { type: 'string', description: 'For different: the exact words in that ticket that conflict. Otherwise empty.' },
          summary: { type: 'string', description: 'For different or missing: the gap in one short sentence. Otherwise empty.' },
          proposedEdit: { type: 'string', description: 'For different or missing: one acceptance criterion that would close the gap. Otherwise empty.' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
      },
    },
  },
};
