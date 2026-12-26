#!/usr/bin/env node
/* Home critical CSS, applied to the static export.
 *
 * `/vendor/global-public.<hash>.css` is a render-blocking <link> on every public page. For the Home page
 * this step (after `next build`, no browser needed) replaces that link in out/index.html with
 *   1. <style data-home-critical-css>: only the rules whose selectors can match the markup in out/index.html
 *      (classes, ids and tags read from the HTML; @font-face, :root, html/body, custom properties kept), and
 *   2. the same <link>, loaded as media="print" and switched to "all" on load (restored to its original
 *      attributes so Next's head manager still sees an identical tag on hydration), plus <noscript>.
 * Cascade order is preserved: critical rules are a subsequence of the full sheet, which still applies in full
 * once loaded. Rules for markup added later by script arrive with the full sheet.
 * Other routes are untouched. Usage: node scripts/inline-home-critical-css.cjs [outDir]
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'out'));
const htmlFile = path.join(outDir, 'index.html');
const LINK = /<link rel="stylesheet" href="(\/vendor\/global-public[^"]*\.css)" data-next-head=""\/>/;

function postcssFor() {
  return require(require.resolve('postcss', { paths: [path.dirname(require.resolve('next/package.json', { paths: [root] }))] }));
}

function stripRawTextElement(html, tagName) {
  const lower = html.toLowerCase();
  const open = `<${tagName}`;
  const close = `</${tagName}`;
  let out = '';
  let pos = 0;
  while (pos < html.length) {
    const start = lower.indexOf(open, pos);
    if (start === -1) { out += html.slice(pos); break; }
    const nextCh = lower[start + open.length] || '';
    if (nextCh && !/[\s>/]/.test(nextCh)) {
      out += html.slice(pos, start + open.length);
      pos = start + open.length;
      continue;
    }
    const openEnd = lower.indexOf('>', start + open.length);
    if (openEnd === -1) { out += html.slice(pos); break; }
    out += html.slice(pos, start);
    let searchFrom = openEnd + 1;
    let end = -1;
    while (searchFrom < html.length) {
      const cand = lower.indexOf(close, searchFrom);
      if (cand === -1) { break; }
      const afterClose = lower[cand + close.length] || '';
      if (afterClose && !/[\s>]/.test(afterClose)) { searchFrom = cand + close.length; continue; }
      const closeEnd = lower.indexOf('>', cand + close.length);
      if (closeEnd === -1) { break; }
      end = closeEnd + 1;
      break;
    }
    if (end === -1) break;
    pos = end;
  }
  return out;
}

function pageVocabulary(html) {
  const body = stripRawTextElement(stripRawTextElement(html, 'script'), 'style');
  const classes = new Set(), ids = new Set(), tags = new Set();
  for (const m of body.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c);
  for (const m of body.matchAll(/\sid="([^"]*)"/g)) ids.add(m[1]);
  for (const m of body.matchAll(/<([a-zA-Z][a-zA-Z0-9-]*)/g)) tags.add(m[1].toLowerCase());
  // JSON data blobs (e.g. __NEXT_DATA__) can carry class names that client code applies on first render.
  for (const m of html.matchAll(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/g)) {
    for (const t of m[1].match(/[A-Za-z_][\w-]*/g) || []) classes.add(t);
  }
  return { classes, ids, tags };
}

// Remove (...) groups and [...] attribute tests so only simple class/id/tag compounds remain.
function stripGroups(sel) {
  let out = '', depth = 0, bracket = 0;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (ch === '\\') { if (depth === 0 && bracket === 0) out += ch + (sel[i + 1] || ''); i++; continue; }
    if (ch === '[') { bracket++; continue; }
    if (ch === ']') { bracket = Math.max(0, bracket - 1); continue; }
    if (bracket) continue;
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0) out += ch;
  }
  return out;
}
const unescapeIdent = s => s.replace(/\\([0-9a-fA-F]{1,6}) ?/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1');

function selectorMatches(selector, vocab) {
  const s = stripGroups(selector).replace(/::?[-\w]+/g, m => (m === ':root' ? ' ' : ''));
  if (/(?:^|[\s>+~])(?:html|body)(?![\w-])/.test(s) && !/[.#]/.test(s)) return true;
  if (/^\s*$/.test(s) && /:root/.test(selector)) return true;
  for (const m of s.matchAll(/\.((?:\\.|[\w-])+)/g)) if (!vocab.classes.has(unescapeIdent(m[1]))) return false;
  for (const m of s.matchAll(/#((?:\\.|[\w-])+)/g)) if (!vocab.ids.has(unescapeIdent(m[1]))) return false;
  const tagText = s.replace(/\.((?:\\.|[\w-])+)|#((?:\\.|[\w-])+)/g, ' ');
  for (const m of tagText.matchAll(/(?:^|[\s>+~,])([a-zA-Z][\w-]*)/g)) {
    if (!vocab.tags.has(m[1].toLowerCase()) && !['html', 'body'].includes(m[1].toLowerCase())) return false;
  }
  return true;
}

function critical(css, vocab) {
  const postcss = postcssFor();
  const tree = postcss.parse(css);
  const keyframes = new Map();
  tree.walkAtRules(/keyframes$/i, at => keyframes.set(at.params, at));
  const prune = container => {
    container.each(node => {
      if (node.type === 'rule') {
        if (node.parent.type === 'atrule' && /keyframes$/i.test(node.parent.name)) return;
        const keep = node.selectors.filter(sel => selectorMatches(sel, vocab));
        if (!keep.length) node.remove();
        else node.selectors = keep;
      } else if (node.type === 'atrule') {
        const name = node.name.toLowerCase();
        if (/keyframes$/i.test(name)) node.remove(); // re-added below when referenced
        else if (node.nodes && !['font-face', 'page', 'property', 'counter-style'].includes(name)) {
          prune(node);
          if (!node.nodes.length) node.remove();
        }
      }
    });
  };
  prune(tree);
  // Re-add only the keyframes the kept declarations reference.
  const used = new Set();
  tree.walkDecls(/^(?:-webkit-)?animation(?:-name)?$/i, d => d.value.split(/[\s,]+/).forEach(v => used.add(v)));
  for (const [name, at] of keyframes) if (used.has(name)) tree.append(at.clone());
  return tree.toString();
}

function main() {
  if (!fs.existsSync(htmlFile)) throw new Error(`inline-home-critical-css: ${htmlFile} not found, run next build first`);
  const html = fs.readFileSync(htmlFile, 'utf8');
  if (html.includes('data-home-critical-css')) { console.log('inline-home-critical-css: already applied'); return; }
  const match = html.match(LINK);
  if (!match) throw new Error('inline-home-critical-css: global-public stylesheet link not found in out/index.html');
  const href = match[1];
  const cssFile = path.join(outDir, href);
  if (!fs.existsSync(cssFile)) throw new Error(`inline-home-critical-css: ${cssFile} not found`);
  const full = fs.readFileSync(cssFile, 'utf8');
  const css = critical(full, pageVocabulary(html)).replace(/<\/style/gi, '<\\/style');
  if (!css.includes('@font-face') && !css.includes(':root')) throw new Error('inline-home-critical-css: critical CSS looks empty');
  // data-next-head keeps the tag equal to Next's own on hydration once the swap below has restored it.
  const restore = "this.media='all';this.removeAttribute('media');this.removeAttribute('onload')";
  const replacement = `<style data-home-critical-css>${css}</style>`
    + `<link rel="stylesheet" href="${href}" media="print" onload="${restore}" data-next-head=""/>`
    + `<noscript><link rel="stylesheet" href="${href}"/></noscript>`;
  fs.writeFileSync(htmlFile, html.replace(LINK, () => replacement));
  console.log(`inline-home-critical-css: inlined ${(Buffer.byteLength(css) / 1024).toFixed(1)} KB of ${(Buffer.byteLength(full) / 1024).toFixed(1)} KB`);
}

main();
