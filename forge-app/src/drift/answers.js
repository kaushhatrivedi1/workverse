// The client answers page: open questions go to a Confluence page the client can edit, and their answers come back
// to the Drift inbox. An answer never changes a ticket by itself: the PM approves it like any other finding.
const MAX_QUESTIONS = 30;
const MAX_ANSWER = 1500;

const escape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The questions worth asking: open, confident enough, and not answered yet. Most confident first. */
export function questionsToAsk(findings) {
  const rank = { high: 0, medium: 1, low: 2 };
  return findings.filter(f => f.status === 'open' && f.proposedQuestion && !f.answer && f.confidence !== 'low')
    .sort((a, b) => rank[a.confidence] - rank[b.confidence] || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true }))
    .slice(0, MAX_QUESTIONS)
    .map((f, i) => ({ ref: `Q${i + 1}`, issueKey: f.issueKey, id: f.id, question: f.proposedQuestion.replace(/`/g, '') }));
}

/** The page, in Confluence storage format. The client types into the Answer column; the Ref column ties a row to its finding. */
export function questionsPage({ project, questions, date }) {
  const rows = questions.map(q => `<tr><td><p>${q.ref}</p></td><td><p>${escape(q.question)}</p></td><td><p></p></td></tr>`).join('');
  return [
    `<p>Before the team starts building, we need your answers to these ${questions.length} questions about <strong>${escape(project)}</strong>. Type each answer in the <strong>Answer</strong> column and publish the page. We'll see them straight away.</p>`,
    '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Please leave the Ref column as it is. A short answer is fine.</p></ac:rich-text-body></ac:structured-macro>',
    `<table><tbody><tr><th><p>Ref</p></th><th><p>Question</p></th><th><p>Answer</p></th></tr>${rows}</tbody></table>`,
    `<p><em>Sent ${escape(date)} by Drift.</em></p>`,
  ].join('');
}

const text = node => {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return ' ';
  return (node.content ?? []).map(text).join(node.type === 'paragraph' ? '' : ' ');
};
const clean = s => s.replace(/\s+/g, ' ').trim();

/** Answers typed into the page's table, by ref. Rows the client left empty, or whose ref was changed, are skipped. */
export function readAnswers(adf) {
  const found = [];
  const walk = node => {
    if (node.type === 'tableRow') {
      const cells = (node.content ?? []).map(c => clean(text(c)));
      if (cells.length >= 3 && /^Q\d+$/.test(cells[0]) && cells.at(-1)) found.push({ ref: cells[0], answer: cells.at(-1).slice(0, MAX_ANSWER) });
      return;
    }
    (node.content ?? []).forEach(walk);
  };
  walk(adf ?? {});
  return found;
}

/**
 * Saves new answers on their findings. Returns the findings that changed.
 * @param {{ sent: { questions: { ref: string, issueKey: string, id: string }[] }, answers: { ref: string, answer: string }[], store: object, now?: Date }} input
 */
export async function applyAnswers({ sent, answers, store, now = new Date() }) {
  const byRef = new Map(sent.questions.map(q => [q.ref, q]));
  const changed = [];
  for (const { ref, answer } of answers) {
    const q = byRef.get(ref);
    if (!q) continue;
    const updated = await store.answerFinding(q.issueKey, q.id, { text: answer, at: now.toISOString(), ...(sent.pageId ? { pageId: String(sent.pageId) } : {}) });
    if (updated) changed.push(updated);
  }
  return changed;
}
