import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { colors } from '../src/lib/design-tokens.ts';

// This is a palette contract, not a claim about rendered component focus.
// Resolve the actual declarations, including compatibility aliases.
const css = readFileSync('src/styles/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const declarations = new Map([...css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)\s*(?:;|})/g)].map(match => [match[1], match[2].trim()]));
function resolve(name, seen = new Set()) {
  assert.ok(!seen.has(name), 'Cyclic colour alias: ' + name);
  const value = declarations.get(name);
  assert.ok(value, 'Missing colour role: ' + name);
  const alias = value.match(/^var\((--[\w-]+)\)$/);
  return alias ? resolve(alias[1], new Set([...seen, name])) : value.toLowerCase().replace(/\s/g, '');
}
const roles = {
  '--accent': '#1a1a1a', '--accent-hover': '#1a1a1a',
  '--public-brand-green': '#1a1a1a', '--public-brand-lime': '#d1f470',
  '--bg': '#ffffff', '--bg-secondary': '#ffffff',
  '--bg-hover': '#f2f9de', '--bg-active': '#d1f470',
  '--public-control-surface': 'rgba(209,244,112,0.22)',
  '--public-card-surface': '#ffffff', '--public-status-neutral-surface': '#ffffff',
};
for (const [name, expected] of Object.entries(roles)) {
  test('Home palette role ' + name, () => assert.equal(resolve(name), expected));
}
test('JavaScript and CSS ordinary surface and ink roles agree', () => {
  for (const [property, role] of Object.entries({
    primary: '--accent', primaryHover: '--accent-hover', lime: '--lime',
    bg: '--bg', bgSecondary: '--bg-secondary', bgHover: '--bg-hover', bgActive: '--bg-active',
  })) assert.equal(colors[property], resolve(role), property);
});
