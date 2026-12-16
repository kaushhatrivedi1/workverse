// Atlassian's own hosted models (Forge LLM). No key and no data leaves Atlassian, but it is billed per use and the
// app needs the `llm` module in manifest.yml (see README). `chat` is passed in, so this file has no hard dependency.
const textOf = content => (typeof content === 'string' ? content : (content ?? []).map(p => p.text ?? '').join(''));

/** @param {{ chat: Function, model: string }} options chat is `chat` from @forge/llm */
export function forgeModel({ chat, model }) {
  return async ({ system, user, schema }) => {
    let r;
    try {
      r = await chat({
        model,
        messages: [
          { role: 'system', content: `${system}\n\nAnswer with JSON only, matching this JSON Schema:\n${JSON.stringify(schema)}` },
          { role: 'user', content: user },
        ],
      });
    } catch (e) {
      const status = e.status ?? e.context?.status;
      throw Object.assign(new Error(`Atlassian's AI refused the request${status ? ` (${status})` : ''}. Is the llm module in the manifest? ${e.context?.responseText ?? e.message}`), { status });
    }
    const text = textOf(r?.choices?.[0]?.message?.content).trim();
    if (!text) throw Object.assign(new Error(`Atlassian's AI sent nothing back (${r?.choices?.[0]?.finish_reason ?? 'no reason given'}).`), { status: 502 });
    // models sometimes wrap JSON in a code fence
    return text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  };
}
