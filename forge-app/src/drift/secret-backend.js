// Forge KVS with its encrypted secret calls, for the AI keys admins link (see drift/llm/keys.js).
// Values written with setSecret can only be read with getSecret.
import { kvs } from '@forge/kvs';

export const secretBackend = {
  get: key => kvs.get(key),
  set: (key, value) => kvs.set(key, value),
  delete: key => kvs.delete(key),
  getSecret: key => kvs.getSecret(key),
  setSecret: (key, value, options) => kvs.setSecret(key, value, options),
  deleteSecret: key => kvs.deleteSecret(key),
};
