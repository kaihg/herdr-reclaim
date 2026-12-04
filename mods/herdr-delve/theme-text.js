// Named slots can be reordered by a theme. Vocabulary is resolved only when used.
export function phrase(text, code, slots) {
  return text(code).replace(/\{(\w+)\}/g, (match, key) =>
    key === 'hero' || key === 'captureVerb' ? text(key) : slots?.[key] ?? match);
}

// In the theme's single-line story format only a leading 〈…〉 is a title.
export function pageTitle(story) {
  return story.startsWith('〈') ? story.slice(0, story.indexOf('〉') + 1) : '';
}
