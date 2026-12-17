// How findings are labelled
export const TYPES = {
  unknown: ['Not answered', 'information'],
  spec_mismatch: ['Differs from spec', 'warning'],
  meeting_change: ['Changed in a meeting', 'discovery'],
  contract_mismatch: ['Differs from API', 'danger'],
  demo_gap: ['Not built', 'warning'],
};
export const SOURCES = { spec: 'Spec', meeting: 'Meeting notes', ticket: 'Ticket', contract: 'API file' };
export const CONFIDENCE = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };
