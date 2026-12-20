#!/usr/bin/env node
// Generates src/lib/design-tokens.generated.ts from src/styles/tokens.css, the one canonical
// token source. TypeScript no longer carries its own copy of values that exist in CSS.
//   node scripts/generate_design_tokens.mjs           write the file
//   node scripts/generate_design_tokens.mjs --check   fail when the file is out of date
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cssPath = join(root, 'src/styles/tokens.css');
const outPath = join(root, 'src/lib/design-tokens.generated.ts');

/** Every top-level custom property declaration; the first declaration wins (the base :root). */
export function parseCustomProperties(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const props = new Map();
  for (const match of clean.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/gi)) {
    if (!props.has(match[1])) props.set(match[1], match[2].trim());
  }
  return props;
}

export function resolveProperty(props, name, seen = new Set()) {
  if (seen.has(name)) throw new Error('Circular token ' + name);
  const value = props.get(name);
  if (value === undefined) throw new Error('Missing token ' + name + ' in tokens.css');
  const next = new Set(seen).add(name);
  // Substitute every var(--x) reference so aliases and composites such as
  // "var(--motion-duration-fast) ease" resolve to literal values.
  return value.replace(/var\((--[a-z0-9-]+)\)/gi, (_, ref) => resolveProperty(props, ref, next));
}

const px = value => { const m = value.match(/^(-?\d+(?:\.\d+)?)px$/); if (!m) throw new Error('Not px: ' + value); return Number(m[1]); };
const num = value => { if (!/^-?\d+(?:\.\d+)?$/.test(value)) throw new Error('Not a number: ' + value); return Number(value); };
const raw = value => value;

// TypeScript key -> [CSS custom property, converter]. Adding a token means adding one line here.
export const GROUPS = {
  publicType: {
    hero: ['--public-hero-size', raw], body: ['--public-body-size', raw],
    menu: ['--public-menu-row-size', raw], search: ['--public-menu-search-size', raw],
    description: ['--public-menu-description-size', raw], action: ['--public-cta-font-size', raw],
    supporting: ['--public-supporting-size', raw],
  },
  // Keep rendered palette values available for static markup and editorial exports.
  palette: {
    amberFill: ['--public-accent-amber-tint', raw], amberDot: ['--public-accent-amber', raw], amberEdge: ['--public-amber-edge', raw],
    purpleFill: ['--public-accent-purple-tint', raw], purpleDot: ['--public-accent-purple', raw], purpleEdge: ['--public-purple-edge', raw],
    greenFill: ['--public-accent-green-tint', raw], greenDot: ['--public-accent-green', raw], greenEdge: ['--public-green-edge', raw],
    blueFill: ['--public-accent-blue-tint', raw], blueDot: ['--public-accent-blue', raw], blueEdge: ['--public-blue-edge', raw],
  },
  colors: {
    primary: ['--text', raw], primaryHover: ['--text', raw], lime: ['--lime', raw], limeHover: ['--lime-hover', raw],
    white: ['--bg', raw], bg: ['--bg', raw], bgSecondary: ['--bg-secondary', raw], bgHover: ['--bg-hover', raw],
    bgActive: ['--bg-active', raw], surface: ['--surface', raw],
    text: ['--text', raw], textSecondary: ['--text-secondary', raw], textMuted: ['--text-muted', raw], textLight: ['--text-light', raw],
    border: ['--border', raw], borderDark: ['--border-dark', raw], borderLight: ['--border-light', raw],
    danger: ['--danger', raw], dangerHover: ['--color-grey-800', raw], dangerLight: ['--danger-light', raw],
    grey50: ['--color-grey-50', raw], grey100: ['--color-grey-100', raw], grey200: ['--color-grey-200', raw],
    grey300: ['--color-grey-300', raw], grey400: ['--color-grey-400', raw], grey500: ['--color-grey-500', raw],
    grey600: ['--color-grey-600', raw], grey700: ['--color-grey-700', raw], grey800: ['--color-grey-800', raw],
    grey900: ['--color-grey-900', raw],
  },
  fontSize: {
    xs: ['--text-xs', px], sm: ['--text-sm', px], md: ['--text-md', px], base: ['--text-base', px], lg: ['--text-lg', px],
    xl: ['--text-xl', px], '2xl': ['--text-2xl', px], '3xl': ['--text-3xl', px],
    h1: ['--h1', px], h2: ['--h2', px], h3: ['--h3', px], h4: ['--h4', px],
  },
  space: {
    1: ['--space-1', px], 2: ['--space-2', px], 3: ['--space-3', px], 4: ['--space-4', px], 5: ['--space-5', px],
    6: ['--space-6', px], 8: ['--space-8', px], 10: ['--space-10', px], 12: ['--space-12', px],
  },
  radius: { sm: ['--radius-sm', px], md: ['--radius-md', px], lg: ['--radius-lg', px], xl: ['--radius-xl', px], '2xl': ['--radius-2xl', px],
    btn: ['--radius-btn', px], full: ['--radius-full', px] },
  shadow: { sm: ['--shadow-sm', raw], md: ['--shadow-md', raw], lg: ['--shadow-lg', raw], xl: ['--shadow-xl', raw], focus: ['--shadow-focus', raw] },
  motion: {
    fast: ['--transition-fast', raw], normal: ['--transition-normal', raw], slow: ['--transition-slow', raw],
    easeOut: ['--ease-out', raw], easeInOut: ['--ease-in-out', raw],
    durationFast: ['--motion-duration-fast', raw], durationNormal: ['--motion-duration-normal', raw], durationSlow: ['--motion-duration-slow', raw],
  },
  zIndex: {
    dropdown: ['--z-dropdown', num], sticky: ['--z-sticky', num], header: ['--z-header', num], drawer: ['--z-drawer', num],
    modalBackdrop: ['--z-modal-backdrop', num], modal: ['--z-modal', num], popover: ['--z-popover', num],
    toast: ['--z-toast', num], tooltip: ['--z-tooltip', num],
    menuScrim: ['--z-menu-scrim', num], menu: ['--z-menu', num], overlayPopover: ['--z-overlay-popover', num],
  },
  layout: {
    maxWidth: ['--max-width', px], maxWidthWide: ['--max-width-wide', px], sidebarWidth: ['--sidebar-width', px],
    headerHeight: ['--header-height', px], tapTarget: ['--tap-min', px],
  },
};

export function buildSource(css) {
  const props = parseCustomProperties(css);
  const lines = [
    '/**',
    ' * GENERATED by scripts/generate_design_tokens.mjs from src/styles/tokens.css. Do not edit.',
    ' * tokens.css is the one canonical token source; change a value there and regenerate.',
    ' * `npm run` does not do this for you: scripts/check_design_token_source.mjs fails CI when stale.',
    ' */',
  ];
  for (const [group, entries] of Object.entries(GROUPS)) {
    lines.push('export const ' + group + 'Tokens = {');
    for (const [key, [name, convert]] of Object.entries(entries)) {
      const value = convert(resolveProperty(props, name));
      const field = /^[A-Za-z_$][\w$]*$/.test(key) || /^\d+$/.test(key) ? key : JSON.stringify(key);
      lines.push('  ' + field + ': ' + JSON.stringify(value) + ',');
    }
    lines.push('} as const;');
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const next = buildSource(readFileSync(cssPath, 'utf8'));
  if (process.argv.includes('--check')) {
    let current = '';
    try { current = readFileSync(outPath, 'utf8'); } catch { /* reported below */ }
    if (current !== next) {
      console.error('src/lib/design-tokens.generated.ts is out of date. Run: node scripts/generate_design_tokens.mjs');
      process.exit(1);
    }
    console.log('design-tokens.generated.ts matches tokens.css.');
  } else {
    writeFileSync(outPath, next);
    console.log('Wrote ' + outPath);
  }
}
