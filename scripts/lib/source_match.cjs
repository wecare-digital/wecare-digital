'use strict';
// Tolerant source matching for release contracts (owner request, Dec 2026).
// Contracts assert on source text, and exact-string matching failed on harmless
// refactors: reformatted JSX or swapping a raw <button> for the shared <Button>.
// has(src, needle) is a positive check that ignores whitespace layout and treats
// <button> and <Button> as the same action element. Negative checks still use
// the raw String#includes so "must not contain" stays strict.
// Non-string receivers (arrays, sets of lines) fall back to their own includes.
const cache = new Map();

function normalise(text) {
  return String(text)
    .replace(/<Button(?=[\s>/])/g, '<button')
    .replace(/<\/Button>/g, '</button>')
    .replace(/\s+/g, ' ')
    .replace(/\s*([<>{}()[\];,=])\s*/g, '$1');
}

function normalised(text) {
  let value = cache.get(text);
  if (value === undefined) { value = normalise(text); cache.set(text, value); }
  return value;
}

function has(src, needle, position) {
  if (typeof src !== 'string' && !(src instanceof String)) return src.includes(needle, position);
  const text = String(src);
  if (position !== undefined || typeof needle !== 'string') return text.includes(needle, position);
  if (text.includes(needle)) return true;
  return normalised(text).includes(normalise(needle));
}

module.exports = { has, normalise };
