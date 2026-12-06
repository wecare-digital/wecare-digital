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
    // Restore the earlier public brand/label ink without changing Workspace,
    // narrative text, semantic states or the shared TypeScript palette.
    public: join([...EARLY, ...LATE]) + '\n:root{--public-brand-green:var(--public-forest-ink);--public-nav-active-ink:var(--public-forest-active-ink);}\n',
    workspace: join(ORDER),
  };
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
  return variants;
}
module.exports = { EARLY, WORKSPACE, LATE, ORDER, assembleGlobalStyles, compileGlobalStyles, writeGlobalStyles, globalStylesheetName, globalStylesheetUrls };
if (require.main === module) writeGlobalStyles(path.resolve(__dirname, '..'));
