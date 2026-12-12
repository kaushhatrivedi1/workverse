// Asks a model for JSON and checks the answer against a schema. A bad answer gets one retry, then is dropped.
// A model is any async function: ({ system, user, schema }) -> the answer as text.

/** The parts of JSON Schema we use: type, required, properties, items, enum. Returns a list of problems. */
export function schemaProblems(schema, value, at = 'answer') {
  const is = { object: v => v !== null && typeof v === 'object' && !Array.isArray(v), array: Array.isArray, string: v => typeof v === 'string' }[schema.type];
  if (!is) throw new Error(`schemaProblems doesn't support type "${schema.type}"`);
  if (!is(value)) return [`${at} should be ${schema.type}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${at} should be one of ${schema.enum.join(', ')}`];
  if (schema.type === 'array') return value.flatMap((v, i) => schemaProblems(schema.items, v, `${at}[${i}]`));
  if (schema.type === 'object') {
    return [
      ...(schema.required ?? []).filter(k => !(k in value)).map(k => `${at}.${k} is missing`),
      ...Object.entries(schema.properties ?? {}).filter(([k]) => k in value).flatMap(([k, s]) => schemaProblems(s, value[k], `${at}.${k}`)),
    ];
  }
  return [];
}

export class BadAnswer extends Error {
  constructor(problems) { super(`The model's answer didn't fit: ${problems.slice(0, 3).join('; ')}`); this.name = 'BadAnswer'; }
}

export async function askForJson(model, request) {
  let problems;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await model(request);
    try {
      const value = JSON.parse(text);
      problems = schemaProblems(request.schema, value);
      if (!problems.length) return value;
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      problems = ['it was not JSON'];
    }
  }
  throw new BadAnswer(problems);
}
