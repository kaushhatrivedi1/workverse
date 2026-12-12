// Small text helpers shared by the drift code.

/** Heading text to the id we store for that section: "Invoice export" -> "invoice-export". */
export function sectionId(heading) {
  return heading.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Same text regardless of line breaks, casing, curly quotes or dash style. */
export function normalise(text) {
  return text
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

/** True when the quote really appears in the source. A quote that doesn't is not evidence. */
export function containsQuote(source, quote) {
  const q = normalise(quote ?? '');
  return q.length > 0 && normalise(source ?? '').includes(q);
}

// One word fixed, not replaced: a letter inside it added, dropped, changed or swapped, or a plural "s".
// Differences at either end don't count, because "payer" and "payee" are not the same word.
function isTypo(a, b) {
  if (![a, b].every(w => /^\p{L}{5,}$/u.test(w))) return false;
  if (`${a}s` === b || `${b}s` === a) return true;
  let start = 0;
  while (a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  if (!start || !end) return false;
  const [x, y] = [a, b].map(w => w.slice(start, w.length - end));
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x === [...y].reverse().join(''));
}

/** True when an edit only fixed spelling, spacing, casing or punctuation. Numbers must match exactly. */
export function sameButForTypos(a, b) {
  const words = t => normalise(t).split(' ').map(w => w.replace(/^["'(]+|[.,;:!?"')]+$/g, '')).filter(Boolean);
  const [x, y] = [words(a), words(b)];
  return x.length === y.length && x.every((w, i) => w === y[i] || isTypo(w, y[i]));
}
