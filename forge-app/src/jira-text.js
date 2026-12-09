export function adfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(adfText).join(node.type === 'paragraph' ? '\n' : ' ').trim();
}

export function withSeedTimes(t) {
  const c = t.description?.match(/\[seeded: reported ([^\]\s]+)(?: resolved ([^\]\s]+))?\]/);
  if (!c) return t;
  return { ...t, created: c[1], resolved: c[2] ?? t.resolved, description: t.description.replace(c[0], '').trim() };
}
