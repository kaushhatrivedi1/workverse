// The same interface as kvs-backend.js, in memory. For tests and the evaluation script.
export function memoryBackend() {
  const data = new Map();
  const copy = v => (v === undefined ? undefined : structuredClone(v));
  return {
    get: async key => copy(data.get(key)),
    set: async (key, value) => { data.set(key, copy(value)); },
    setIfEmpty: async (key, value) => { if (!data.has(key)) data.set(key, copy(value)); },
    delete: async key => { data.delete(key); },
    list: async prefix => [...data].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value: copy(value) })),
  };
}
