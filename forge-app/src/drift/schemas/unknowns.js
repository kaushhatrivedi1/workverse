// What the model must send back for the unknowns check.
export const unknownsSchema = {
  type: 'object',
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['line', 'about', 'question', 'summary', 'confidence'],
        properties: {
          line: { type: 'string', description: 'The ticket line that raises the question, such as T1.2' },
          about: { type: 'string', enum: ['permission', 'format', 'failure', 'rule'] },
          question: { type: 'string', description: 'The question to ask the client' },
          summary: { type: 'string', description: 'What is not known, in one short sentence' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
      },
    },
  },
};
