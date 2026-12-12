// M1: which spec section is a ticket most likely about? Compares words, weighting the ones few sections use.
// No model involved. The user always confirms.

const STOP = new Set('a an and are as at be by can cannot do for from has have in is it its not of on once only or our out so than that the their them they this to up use user users want when who will with you customer customers page portal'.split(' '));
const MIN_SCORE = 0.12;

// "payments" and "payment", "exported" and "export" count as the same word
const stem = w => w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, m => (w.length - m.length >= 3 ? '' : m));
const words = text => (text.toLowerCase().match(/[a-z][a-z0-9]+/g) ?? []).filter(w => !STOP.has(w)).map(stem);

const counts = list => list.reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map());

/**
 * @param {string} ticketText
 * @param {{ heading: string, lines: string[] }[]} sections any extra fields come back with the answer
 * @returns the best section with its score, or null when nothing is close
 */
export function suggestSection(ticketText, sections) {
  const bags = sections.map(s => counts([...words(s.heading), ...words(s.heading), ...words(s.lines.join(' '))])); // headings count double
  const usedBy = w => bags.filter(b => b.has(w)).length;
  const weigh = bag => new Map([...bag].map(([w, n]) => [w, (1 + Math.log(n)) * Math.log(1 + sections.length / Math.max(usedBy(w), 0.5))]));
  const size = v => Math.hypot(...v.values());
  const ticket = weigh(counts(words(ticketText)));
  let best = null;
  bags.forEach((bag, i) => {
    const v = weigh(bag);
    let dot = 0;
    for (const [w, x] of ticket) dot += x * (v.get(w) ?? 0);
    const score = dot / ((size(ticket) * size(v)) || 1);
    if (score >= MIN_SCORE && (!best || score > best.score)) best = { ...sections[i], score };
  });
  return best;
}
