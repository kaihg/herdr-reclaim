// Named slots can be reordered by a theme. Vocabulary is resolved only when used.
export function phrase(text, code, slots) {
  return text(code).replace(/\{(\w+)\}/g, (match, key) =>
    key === 'hero' || key === 'captureVerb' ? text(key) : slots?.[key] ?? match);
}
