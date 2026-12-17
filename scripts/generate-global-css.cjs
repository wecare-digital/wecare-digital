#!/usr/bin/env node
'use strict';
// Experimental source-order-preserving global CSS variants for Pages Router.
// No network or new dependencies. Do not promote without compiled-size,
// client-navigation and browser acceptance evidence.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { validateWorkspaceScope } = require('./workspace-css-scope.cjs');
const EARLY = ['amplify-base.css', 'Pages.css', 'Layout.css', 'Dashboard.css',
  'inner-pages.css', 'inner-ux.css', 'flex-layout.css', 'button.css'];
const WORKSPACE = ['workspace.css', 'workspace-shell.css'];
const LATE = ['form-controls.css', 'public-interactions.css',
  'public-button-theme.css', 'public-commerce-foundation.css'];
const ORDER = [...EARLY, ...WORKSPACE, ...LATE];
const withoutComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
function validateStandalone(css, name) {
  const clean = withoutComments(css);
  assert.doesNotMatch(clean, /@(?:import|charset|namespace)\b/i, 'Unexpected CSS directive: ' + name);
  for (const match of clean.matchAll(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]+))\s*\)/gi)) {
    const url = match[1] ?? match[2] ?? match[3];
    assert.match(url.trim(), /^data:/i, 'Unexpected URL requiring rebasing: ' + name);
  }
}
function assembleGlobalStyles(root) {
  const read = name => fs.readFileSync(path.join(root, 'src', 'styles', name), 'utf8');
  const sources = new Map(ORDER.map(name => {
    let css = read(name);
    if (name === 'Layout.css') {
      const importLine = "@import './tokens.css';";
      assert.equal(css.split(importLine).length, 2, 'Layout token import changed');
      const tokens = read('tokens.css');
      validateStandalone(tokens, 'tokens.css');
      css = css.replace(importLine, () => tokens);
    }
    validateStandalone(css, name);
    if (WORKSPACE.includes(name)) validateWorkspaceScope(css, name);
    return [name, css];
  }));
  const join = names => names.map(name => '/* source: ' + name + ' */\n' + sources.get(name)).join('\n');
  return {
    // Shared forest/lime tokens apply identically in both stylesheet variants.
    public: join([...EARLY, ...LATE]),
    workspace: join(ORDER),
  };
}
// Public pages have none of these staff-only roots (Layout, WorkspaceShell,
// PayFlow and workspace customer surface/modal). Remove only positively scoped
// rules from its generated variant; mixed selector lists, globals, keyframes
// and unsupported nesting remain intact. Preserve original public and workspace
// variants byte-for-byte for private handoff and authenticated routes.
function pruneStaffLayoutRules(css) {
  // Use the PostCSS version already pinned by Next in the root lockfile.
  const postcss = require(require.resolve('postcss', { paths: [path.dirname(require.resolve('next/package.json'))] }));
  const tree = postcss.parse(css);
  let removed = 0;
  tree.walkRules(rule => {
    let parent = rule.parent;
    while (parent && parent.type !== 'root') {
      if (parent.type !== 'atrule' || !['media','supports'].includes(parent.name.toLowerCase())) return;
      parent = parent.parent;
    }
    if (!parent || rule.nodes.some(node => node.type !== 'decl' && node.type !== 'comment')) return;
    if (rule.selectors.every(selector => /^\.(?:layout|workspace-shell|pf-auth-surface|contacts-auth-surface|contacts-auth-modal|whatsapp-inbox|waba-selector|floating-agent-container|pf-preset-table|pf-item-fields)(?=$|[ \t\r\n\f.:#\[>+~])/.test(selector.trim()))) {
      rule.remove(); removed++;
    }
  });
  return { css: tree.toString(), removed };
}
// Classes injected by third-party scripts or the Amplify UI kit never appear in our source.
const THIRD_PARTY_CLASS = /^(?:amplify-|gm-|goog|pac-|rzp|razorpay|material-|skiptranslate|grecaptcha|gsi-|fb_)/i;
// A dead class inside :not()/:is()/:where()/:has() does not make the selector unmatchable.
const LOGICAL_PSEUDO = /:(?:not|is|where|has|matches|-webkit-any|-moz-any)\(/i;
const CLASS_IN_SELECTOR = /\.(-?[_a-zA-Z][\w-]*)/g;
const SOURCE_DIRS = ['src', 'shared', 'content', 'public', 'packages', 'amplify'];
const SOURCE_FILE = /\.(?:tsx?|jsx?|mjs|cjs|html|json|md|mdx)$/;
function sourceClassVocabulary(root) {
  const tokens = new Set();
  const dynamicPrefixes = new Set();
  const dynamicSuffixes = new Set();
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.next', 'out', '.git', 'vendor'].includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      if (!SOURCE_FILE.test(entry.name) || fs.statSync(file).size > 5e6) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const t of text.match(/[A-Za-z0-9_-]+/g) || []) tokens.add(t);
      for (const m of text.matchAll(/([A-Za-z0-9_-]*-)(?:\$\{|['"`]\s*\+)/g)) if (m[1].length >= 3) dynamicPrefixes.add(m[1]);
      for (const m of text.matchAll(/\}(-[A-Za-z0-9_-]+)/g)) dynamicSuffixes.add(m[1]);
    }
  };
  for (const dir of SOURCE_DIRS) if (fs.existsSync(path.join(root, dir))) walk(path.join(root, dir));
  return { tokens, dynamicPrefixes, dynamicSuffixes };
}
// Drop only rules in which EVERY selector names a class that appears nowhere in application
// source (no exact token, no dynamic `prefix-${x}` / `${x}-suffix` construction, not third party).
// Selectors without classes (:root, element, keyframe steps) are always kept.
function pruneUnreferencedClassRules(css, root) {
  const postcss = require(require.resolve('postcss', { paths: [path.dirname(require.resolve('next/package.json'))] }));
  const vocab = sourceClassVocabulary(root);
  const referenced = cls => vocab.tokens.has(cls) || THIRD_PARTY_CLASS.test(cls)
    || [...vocab.dynamicPrefixes].some(p => cls.startsWith(p))
    || [...vocab.dynamicSuffixes].some(x => cls.endsWith(x));
  const cache = new Map();
  const live = cls => { if (!cache.has(cls)) cache.set(cls, referenced(cls)); return cache.get(cls); };
  const tree = postcss.parse(css);
  let removed = 0;
  tree.walkRules(rule => {
    if (rule.parent && rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
    const dead = rule.selectors.every(sel => !LOGICAL_PSEUDO.test(sel) && [...sel.matchAll(CLASS_IN_SELECTOR)].some(m => !live(m[1])));
    if (dead) { rule.remove(); removed++; }
  });
  tree.walkAtRules(rule => { if (['media', 'supports'].includes(rule.name.toLowerCase()) && rule.nodes && rule.nodes.every(n => n.type === 'comment')) rule.remove(); });
  return { css: tree.toString(), removed };
}
function compilePublicLiteStyles(root) {
  const staff = pruneStaffLayoutRules(assembleGlobalStyles(root).public);
  assert.ok(staff.removed > 0, 'Expected staff layout CSS rules');
  const {css} = pruneUnreferencedClassRules(staff.css, root);
  const result = require('esbuild').transformSync(css, {loader:'css', minify:true, legalComments:'inline'});
  assert.equal(result.warnings.length, 0, JSON.stringify(result.warnings));
  return result.code;
}
function compileGlobalStyles(root) {
  const esbuild = require('esbuild');
  const assembled = assembleGlobalStyles(root);
  return Object.fromEntries(Object.entries(assembled).map(([name, css]) => {
    const result = esbuild.transformSync(css, { loader: 'css', minify: true, legalComments: 'inline' });
    assert.equal(result.warnings.length, 0, 'CSS transform warnings: ' + name + ' ' + JSON.stringify(result.warnings));
    return [name, result.code];
  }));
}
function globalStylesheetName(name, css) {
  assert.ok(['public', 'workspace'].includes(name), 'Unknown global stylesheet variant');
  return 'global-' + name + '.' + createHash('sha256').update(css).digest('hex') + '.css';
}
function globalStylesheetUrls(root, versioned) {
  const vendor = path.join(root, 'public', 'vendor');
  return Object.fromEntries(['public', 'workspace'].map(name => {
    const stable = 'global-' + name + '.css';
    if (!versioned) return [name, '/vendor/' + stable];
    const css = fs.readFileSync(path.join(vendor, stable));
    const filename = globalStylesheetName(name, css);
    assert.ok(fs.readFileSync(path.join(vendor, filename)).equals(css), 'Versioned stylesheet bytes differ: ' + filename);
    return [name, '/vendor/' + filename];
  }));
}
function publicLiteStylesheetUrl(root, versioned) {
  // Development stays on the full stable alias for hot reload.
  if (!versioned) return '/vendor/global-public.css';
  const vendor = path.join(root, 'public', 'vendor');
  const css = fs.readFileSync(path.join(vendor, 'global-public-lite.css'));
  const filename = globalStylesheetName('public', css);
  assert.ok(fs.readFileSync(path.join(vendor, filename)).equals(css), 'Versioned lite stylesheet bytes differ');
  return '/vendor/' + filename;
}
function writeGlobalStyles(root, destination = path.join(root, 'public', 'vendor'), {versioned = true} = {}) {
  const variants = compileGlobalStyles(root);
  fs.mkdirSync(destination, { recursive: true });
  for (const [name, css] of Object.entries(variants)) {
    // Stable aliases preserve development hot-reload and old export compatibility.
    // Production HTML/JS uses the exact content hash, not these mutable aliases.
    fs.writeFileSync(path.join(destination, 'global-' + name + '.css'), css, 'utf8');
    if (versioned) fs.writeFileSync(path.join(destination, globalStylesheetName(name, css)), css, 'utf8');
    console.log('global-css:', name, Buffer.byteLength(css), 'compiled bytes');
  }
  const lite = compilePublicLiteStyles(root);
  assert.ok(Buffer.byteLength(lite) < Buffer.byteLength(variants.public), 'Lite stylesheet must be smaller');
  fs.writeFileSync(path.join(destination, 'global-public-lite.css'), lite, 'utf8');
  if (versioned) fs.writeFileSync(path.join(destination, globalStylesheetName('public', lite)), lite, 'utf8');
  console.log('global-css: public-lite', Buffer.byteLength(lite), 'compiled bytes');
  return variants;
}
module.exports = { EARLY, WORKSPACE, LATE, ORDER, assembleGlobalStyles, compileGlobalStyles, writeGlobalStyles, globalStylesheetName, globalStylesheetUrls, pruneStaffLayoutRules, pruneUnreferencedClassRules, compilePublicLiteStyles, publicLiteStylesheetUrl };
if (require.main === module) writeGlobalStyles(path.resolve(__dirname, '..'));
