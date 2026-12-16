// Saved demo answers first, so the demo is instant and repeatable; a live model for everything else.
import { NoRecording } from './recorded.js';

export const firstAnswer = (saved, live) => async request => {
  try { return await saved(request); } catch (e) {
    if (!(e instanceof NoRecording) || !live) throw e;
    return live(request);
  }
};
