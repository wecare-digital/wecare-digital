// One canonical token source (src/styles/tokens.css), shared motion tokens, and no duplicated
// SVG drawings. Fails on a stale generated file, a hand-copied TypeScript value, a token
// redeclared in Pages.css, or the same drawing repeated across components.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const { has } = createRequire(import.meta.url)('./lib/source_match.cjs');
const read = p => readFileSync(p, 'utf8');
const strip = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

// generated TypeScript view is current
execFileSync(process.execPath, ['scripts/generate_design_tokens.mjs', '--check'], { stdio: 'pipe' });

const gen = await import('./generate_design_tokens.mjs');
const css = read('src/styles/tokens.css');
const props = gen.parseCustomProperties(css);
const tokens = await import('../src/lib/design-tokens.ts');
const generated = await import('../src/lib/design-tokens.generated.ts');

// every generated entry resolves to the CSS value, and design-tokens.ts re-exports it unchanged
for (const [group, entries] of Object.entries(gen.GROUPS)) {
  const out = generated[group + 'Tokens'];
  assert.ok(out, 'missing generated group ' + group);
  for (const [key, [name, convert]] of Object.entries(entries)) {
    assert.deepEqual(out[key], convert(gen.resolveProperty(props, name)), group + '.' + key + ' <- ' + name);
  }
}
for (const group of ['colors', 'fontSize', 'space', 'radius', 'shadow', 'motion', 'layout']) {
  assert.deepEqual({ ...tokens[group] }, { ...generated[group + 'Tokens'] }, group + ' is the generated object');
}
assert.deepEqual({ ...tokens.zIndex }, { base: 0, ...generated.zIndexTokens });
assert.equal(tokens.zIndex.overlayPopover, 10001);
assert.ok(tokens.zIndex.overlayPopover < 10002, 'a popover stays under the 10002 toast band');
assert.ok(tokens.zIndex.menuScrim < tokens.zIndex.menu);

// design-tokens.ts carries no literal for a value that tokens.css owns
const source = strip(read('src/lib/design-tokens.ts'));
const owned = ['colors', 'fontSize', 'space', 'radius', 'shadow', 'motion', 'layout'];
for (const name of owned) assert.doesNotMatch(source, new RegExp('export const ' + name + ' = \\{'), name + ' must come from the generated file');
assert.doesNotMatch(source, /export const zIndex = \{[^}]*\d{3,}/, 'z-index numbers come from --z-* tokens');
assert.match(source, /from '\.\/design-tokens\.generated\.ts'/);

// shared motion tokens: durations collapse once under reduced motion, transitions are built from them
for (const name of ['--motion-duration-fast', '--motion-duration-normal', '--motion-duration-slow']) {
  assert.ok(props.has(name), name + ' is declared');
  assert.match(strip(css), new RegExp('prefers-reduced-motion: reduce\\)\\s*\\{[\\s\\S]*?' + name + ':\\s*0\\.01ms'), name + ' is reduced under prefers-reduced-motion');
}
assert.match(props.get('--transition-fast'), /var\(--motion-duration-fast\)/);
assert.match(props.get('--transition-normal'), /var\(--motion-duration-normal\)/);
assert.match(props.get('--transition-slow'), /var\(--motion-duration-slow\)/);
assert.ok(props.has('--transition-page'));

// Pages.css loads before tokens.css, so its copies were dead; they stay deleted
const pages = strip(read('src/styles/Pages.css'));
assert.doesNotMatch(pages, /^\s*--(?:transition|shadow)-[a-z-]+\s*:/m, 'Pages.css must not redeclare tokens.css motion or shadow tokens');

// layer and safe-area tokens exist and are the ones the overlay surfaces read
for (const name of ['--z-menu', '--z-menu-scrim', '--z-overlay-popover', '--safe-top', '--safe-right', '--safe-bottom', '--safe-left']) assert.ok(props.has(name), name);
assert.ok(has(read('src/components/ui/Modal.tsx'), 'var(--safe-bottom,0px)'));
assert.ok(has(read('src/components/WorkspaceShell.tsx'), 'var(--z-menu-scrim,1190)'));
assert.ok(has(read('src/styles/form-controls.css'), 'var(--ui-popover-z'), 'Popover z-index declaration is unchanged');

// JavaScript reads reduced motion in one place
const motion = read('src/lib/motion.ts');
assert.ok(has(motion, "'(prefers-reduced-motion: reduce)'"));
const scattered = [];
for (const file of walk('src')) {
  if (!/\.(ts|tsx)$/.test(file) || file.endsWith('src/lib/motion.ts')) continue;
  const text = read(file);
  if (/matchMedia\(\s*['"]\(prefers-reduced-motion/.test(text)) scattered.push(file);
  if (/behavior:\s*['"]smooth['"]/.test(strip(text))) scattered.push(file + ' (literal smooth scroll)');
}
// Public Home/Shop motion readers predate src/lib/motion.ts and keep their approved behaviour.
// This list may only shrink; new code uses prefersReducedMotion() / scrollBehavior().
const LEGACY_MOTION_READERS = new Set([
  'src/components/Footer.tsx', 'src/components/Header.tsx', 'src/components/RotatingPill.tsx',
  'src/hooks/useHomeMotionReplay.ts', 'src/hooks/usePublicMotionReveal.ts', 'src/lib/closingBandMotion.ts',
  'src/pages/post/[slug].tsx', 'src/components/WorkflowTerminal.tsx', 'src/lib/scroll-to-end.ts',
]);
assert.deepEqual(scattered.filter(f => !LEGACY_MOTION_READERS.has(f)), [], 'use src/lib/motion.ts');

// the same SVG drawing is defined once
const bodies = new Map();
for (const file of walk('src')) {
  if (!file.endsWith('.tsx') || file.endsWith('src/lib/iconGlyphs.tsx')) continue;
  for (const m of read(file).matchAll(/<svg\b[^>]*>([\s\S]*?)<\/svg>/g)) {
    const body = m[1].replace(/\s+/g, ' ').replace(/\s*\/>/g, '/>').replace(/>\s+</g, '><').trim();
    if (body.length < 25 || body.startsWith('{')) continue;
    if (!bodies.has(body)) bodies.set(body, new Set());
    bodies.get(body).add(file);
  }
}
const repeated = [...bodies].filter(([, files]) => files.size > 1).map(([body, files]) => body.slice(0, 60) + ' -> ' + [...files].join(', '));
assert.deepEqual(repeated, [], 'SVG drawings repeated across files; move them to src/lib/iconGlyphs.tsx');
const glyphs = read('src/lib/iconGlyphs.tsx');
for (const name of ['search', 'plus', 'close', 'chevronDown', 'chevronRight', 'whatsapp', 'signOut']) assert.ok(has(glyphs, name + ': ('), name);
for (const file of ['src/components/ui/Button.tsx', 'src/components/ui/EmptyState.tsx', 'src/lib/icons.tsx', 'src/components/ws/WsShell.tsx', 'src/pages/ws/index.tsx']) {
  assert.ok(has(read(file), "iconGlyphs'"), file + ' renders shared glyphs');
}

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
console.log('Design token source: generated TypeScript matches tokens.css, motion tokens reduce once, no duplicate SVG drawings passed.');
