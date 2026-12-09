// Optional AI pass: read the labels printed on a floor plan and name the rooms we detected.
// Uses Google's Gemini API free tier (key from aistudio.google.com). Off unless GEMINI_API_KEY is set.
export const visionConfigured = () => !!process.env.GEMINI_API_KEY;

export async function labelRooms({ image, rooms }) {
  if (!visionConfigured()) { const e = new Error('Set GEMINI_API_KEY in .env to name rooms with AI (free tier works)'); e.status = 400; throw e; }
  const [, mime, data] = image.match(/^data:([^;]+);base64,(.*)$/) ?? [];
  const model = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';
  const prompt = `This is an architectural floor plan. Outlined boxes mark rooms we detected; each room id is drawn at its center as a number (room "r12" is drawn as "12").
For each id, read any label printed inside or next to that room on the plan (e.g. "ELEVATOR CORRIDOR", "TOILET", "VAULT", "BANKING ROOM").
Return JSON: [{"id": "r12", "label": "Elevator corridor" or null, "type": "office|corridor|service|hall|stair|elevator|toilet|storage"}].
Only use text you can actually read on the plan; use null when no label is visible. Rooms: ${rooms.map(r => r.id).join(', ')}`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: mime, data } }, { text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
  });
  if (!res.ok) { const e = new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`); e.status = 502; throw e; }
  const out = await res.json();
  const text = out.candidates?.[0]?.content?.parts?.map(p => p.text).join('') ?? '[]';
  return { model, labels: JSON.parse(text) };
}
