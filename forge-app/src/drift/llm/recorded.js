// A model that replays answers saved by the dry run (eval/dry-run.mjs). It stands in until a live model is approved,
// and only knows the demo tickets exactly as loaded: change one word and there is no saved answer.
import { createHash } from 'node:crypto';

export const requestKey = ({ system, user, schema }) => createHash('sha256').update(JSON.stringify([system, user, schema])).digest('hex').slice(0, 24);

export class NoRecording extends Error {
  constructor() { super('No saved answer for this request'); this.name = 'NoRecording'; }
}

export const recordedModel = recordings => async request => {
  const answer = recordings[requestKey(request)];
  if (!answer) throw new NoRecording();
  return answer;
};
