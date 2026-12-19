// Gemini as Drift's live model, for anything the saved demo answers don't cover.
// The key comes from an encrypted Forge variable (GEMINI_API_KEY), never from the code.
export const GEMINI_HOST = 'generativelanguage.googleapis.com';
export const DEFAULT_MODEL = 'gemini-4-hydrogen'; // on the free tier as of December 2026

const wait = ms => new Promise(r => setTimeout(r, ms));
const failure = (message, status) => Object.assign(new Error(message), { status });
// the day's limit is named in the message or only in the details ("...PerDayPerProject...")
const isDay = error => /per.?day/i.test(JSON.stringify(error ?? ''));

/** @param {{ apiKey: string, model?: string, fetch?: Function, retryMs?: number }} options */
export function geminiModel({ apiKey, model = DEFAULT_MODEL, fetch = globalThis.fetch, retryMs = 4000 }) {
  return async ({ system, user, schema }) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`https://${GEMINI_HOST}/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0 },
        }),
      });
      const body = await res.json().catch(() => null);
      const message = body?.error?.message ?? 'no details';
      // one quick retry when busy; after that the queue's own retry takes over, which a 429 or 5xx status triggers
      if ((res.status === 429 || res.status === 503) && attempt < 2 && !isDay(body?.error)) { await wait(retryMs); continue; }
      if (res.status === 429 && isDay(body?.error)) throw Object.assign(failure("Today's Gemini calls are used up. Press Check now tomorrow, or use a paid key.", 429), { dayUsedUp: true });
      if (res.status === 429) throw failure('Gemini is busy. The check will be tried again.', 429);
      if (res.status === 400 || res.status === 403) throw failure(`Gemini refused the request (${res.status}). Check the GEMINI_API_KEY variable. ${message}`, res.status);
      if (!res.ok) throw failure(`Gemini answered ${res.status}: ${message}`, res.status);
      const text = body?.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('');
      if (!text) throw failure(`Gemini sent nothing back (${body?.candidates?.[0]?.finishReason ?? 'no reason given'}).`, 502);
      return text;
    }
  };
}
