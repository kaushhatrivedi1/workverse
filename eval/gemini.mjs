// Gemini as a model for the dry run. Runs on your computer only; the Forge app never calls it.
const MODEL = process.env.DRYRUN_MODEL || 'gemini-4-hydrogen'; // on the free tier as of December 2026

const wait = ms => new Promise(r => setTimeout(r, ms));

export const geminiName = MODEL;

export function geminiModel(apiKey) {
  return async ({ system, user, schema }) => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema },
        }),
      });
      const body = await res.json().catch(() => null);
      // The service is often busy, so wait and try again. A used-up daily limit won't clear by waiting.
      const message = body?.error?.message ?? 'no details';
      if (res.status === 429 && /per day/i.test(message)) throw new Error(`today's free Gemini calls for ${MODEL} are used up. Try again tomorrow, or set DRYRUN_MODEL to another model.`);
      if ((res.status === 429 || res.status === 503) && attempt < 4) { await wait(attempt * 20_000); continue; }
      if (!res.ok) throw new Error(`Gemini answered ${res.status}: ${message}`);
      const text = body.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('');
      if (!text) throw new Error(`Gemini sent nothing back (${body.candidates?.[0]?.finishReason ?? 'no reason given'})`);
      return text;
    }
  };
}
