import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import generator from './generate-global-css.cjs';
import { colors, status, font, fontSize, fontWeight, lineHeight, space, radius } from '../src/lib/design-tokens.ts';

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
  '--accent': '#1a3a2a', '--accent-hover': '#1a3a2a',
  '--public-brand-green': '#1a3a2a', '--public-brand-lime': '#d1f470',
  '--public-forest-ink': '#1a3a2a', '--public-forest-active-ink': '#1a3a2a',
  '--public-nav-active-ink': '#1a3a2a', '--public-action-fill': '#d1f470', '--public-button-hover': '#c5e866',
  '--text': '#1a3a2a', '--public-text': '#1a3a2a', '--public-heading': '#1a3a2a', '--public-body': '#1a3a2a',
  '--text-secondary': '#52635a', '--text-muted': '#52635a', '--public-muted': '#52635a',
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


test('Shared TypeScript delivery status palette agrees with CSS', () => {
  for (const [name,role] of Object.entries(status)) {
    assert.equal(role.fg,resolve('--status-'+name+'-fg'),name+' foreground');
    assert.equal(role.bg,resolve('--status-'+name+'-bg'),name+' background');
    assert.equal(role.solid,resolve('--status-'+name),name+' solid');
  }
});
test('Canonical base typography, spacing and radius mirrors agree; responsive overrides remain separate', () => {
  const base = new Map();
  for(const match of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)\s*(?:;|})/g)) {
    if(!base.has(match[1])) base.set(match[1],match[2].trim());
  }
  const equal = (key, expected) => assert.equal(base.get(key),String(expected),key);
  equal('--font-sans',font.sans);equal('--font-mono',font.mono);
  for(const [key,value] of Object.entries(fontSize)) equal(/^h[1-4]$/.test(key)?'--'+key:'--text-'+key,value+'px');
  for(const [key,value] of Object.entries(fontWeight)) equal('--font-'+key,value);
  for(const [key,value] of Object.entries(lineHeight)) equal('--leading-'+key,value);
  for(const [key,value] of Object.entries(space)) equal('--space-'+key,value+'px');
  for(const [key,value] of Object.entries(radius)) equal('--radius-'+key,value+'px');
  equal('--public-form-value-size','var(--public-body-size)');
  assert.equal(resolve('--public-form-value-size'),'18px');
  const forms=readFileSync('src/styles/public-commerce-foundation.css','utf8');
  assert.match(forms,/\.phone-control > input\{[^}]*font:var\(--public-body-weight\) var\(--public-form-value-size\)/);
  assert.match(forms,/\.phone-control \.country-trigger\{[^}]*font-size:var\(--public-form-value-size\)/);
});
test('Both global variants use the same forest/lime role definitions', () => {
  const variants = generator.assembleGlobalStyles(process.cwd());
  for (const stylesheet of Object.values(variants)) {
    assert.match(stylesheet, /--text:\s*#1a3a2a;/);
    assert.match(stylesheet, /--lime:\s*#d1f470;/);
    assert.match(stylesheet, /--public-heading:\s*var\(--text\);/);
    assert.match(stylesheet, /--public-body:\s*var\(--text\);/);
    assert.doesNotMatch(stylesheet, /:root\{--public-brand-green:var\(--public-forest-ink\)/);
  }
  const header = readFileSync('src/components/Header.tsx', 'utf8');
  assert.match(header, /\.nav-item\.active\{font-weight:800;background:var\(--public-brand-lime\);color:var\(--public-nav-active-ink\)\}/);
});
test('Workspace and selection controls inherit the common palette', () => {
  const ws = readFileSync('src/components/ws/WsNotionTheme.tsx', 'utf8');
  assert.match(ws, /--ws-ink:var\(--public-forest-ink\)/);
  assert.match(ws, /--ws-green:var\(--public-forest-ink\)/);
  assert.match(ws, /--ws-selected:var\(--public-brand-lime\)/);
  const controls = readFileSync('src/styles/form-controls.css', 'utf8');
  for (const mark of ['tick','dot','dash']) {
    // Data-URI values contain ';charset=', which the generic declaration parser truncates; read the whole url(...) token.
    const token = css.match(new RegExp('--control-' + mark + '\\s*:\\s*(url\\([^)]*\\))'));
    assert.ok(token && token[1].includes('%231a3a2a'), '--control-' + mark + ' must draw in forest ink');
    assert.match(controls, new RegExp('background-color: var\\(--lime\\);\\s*border-color: var\\(--lime\\);\\s*background-image: var\\(--control-' + mark + '\\)'));
  }
  assert.equal(colors.textSecondary, resolve('--text-secondary'));
  assert.equal(colors.textMuted, resolve('--text-muted'));
});

// Scoped to the reviewed shared shell surfaces. Historical comments are not
// active declarations, and scientific/provider/status colours are not covered.
const sharedInkFiles = [
  'src/components/Header.tsx',
  'src/components/Footer.tsx',
  'src/components/BrandLockup.tsx',
  'src/components/BrandBadge.tsx',
  'src/components/SearchClearButton.tsx',
  'src/components/VoiceSearchMic.tsx',
  'src/components/PublicProgress.tsx',
  'src/components/PublicSearchDropdown.tsx',
  'src/components/PublicShare.tsx',
  'src/components/WorkspaceShell.tsx',
  'src/components/ws/WsShell.tsx',
  'src/lib/icons.tsx',
  'src/pages/auth.tsx',
  'src/components/ErrorState.tsx',
  'src/components/ErrorBoundary.tsx',
  'src/components/SettingsGear.tsx',
  'src/components/ui/Table.tsx',
  'src/contexts/ConfirmContext.tsx',
  'src/components/BlogTags.tsx',
  'src/components/AuthShell.tsx',
  'src/components/ws/WsAuthShell.tsx',
  'src/components/ws/WsNotionTheme.tsx',
  'src/components/SupportWidget.tsx',
  'src/styles/button.css',
  'src/styles/Layout.css',
  'src/styles/flex-layout.css',
  'src/styles/workspace.css',
  'src/pages/post/[slug].tsx',
  'src/pages/hilos/index.tsx',
  'src/components/seo/InstructionsContent.tsx',
  'src/components/get/GetPage.tsx',
  'src/components/ElsewhereTravelAssistant.tsx',
  'src/components/wa/selectors.tsx',
  'src/components/ws/inbox/InboxView.tsx',
  'src/components/ws/collect/CollectCreatePanel.tsx',
  'src/components/security/TotpSetup.tsx',
  'src/components/ws/customers/CustomerEditor.module.css',
  'src/components/ws/collect/VaultPanel.tsx',
  'src/components/ws/collect/CollectLogPanel.tsx',
  'src/components/ws/commerce/PriceCatalogPanel.tsx',
  'src/components/ws/settings/FreshStartPanel.tsx',
  'src/components/ws/customers/CustomerActionsSheet.tsx',
  'src/pages/ws/commerce/index.tsx',
  'src/pages/ws/index.tsx',
  'src/pages/ws/collect/index.tsx',
  // Retired forest ink removed from remaining public, Nano Climate UI and Workspace surfaces.
  'src/components/EmbeddedSignupPanel.tsx',
  'src/components/SearchModal.tsx',
  'src/components/TemplateSender.tsx',
  'src/components/NanoClimateLive.tsx',
  'src/components/NanoClimateMapLayerControl.tsx',
  'src/components/NanoClimatePollutantInfo.tsx',
  'src/components/orders/OrdersPage.tsx',
  'src/components/workspace/channels/Sms.tsx',
  'src/components/workspace/channels/Voice.tsx',
  'src/components/workspace/channels/VoiceIn.tsx',
  'src/components/workspace/customers/ConsentPanel.tsx',
  'src/components/workspace/platform/DesignReference.tsx',
  'src/components/workspace/whatsapp/calling.tsx',
  'src/components/workspace/whatsapp/flow-hub.tsx',
  'src/components/workspace/whatsapp/migration.tsx',
  'src/components/workspace/whatsapp/templates.tsx',
  'src/components/workspace/whatsapp/waba-dashboard.tsx',
  'src/lib/capacitor.ts',
  'src/pages/_app.tsx',
  'src/panels/workspace/customers/index.tsx',
  'src/pages/ws/settings/index.tsx',
  'src/styles/Dashboard.css',
  'src/styles/Pages.css',
  'src/styles/inner-pages.css',
  'src/styles/inner-ux.css',
];
const retiredInk = /(?:#|%23)(?:1a3a2a|0f2a1d|0a1f15)\b|rgba?\(\s*(?:26\s*,\s*58\s*,\s*42|15\s*,\s*42\s*,\s*29|10\s*,\s*31\s*,\s*21)\s*(?:[,)]|\/)/i;
for (const path of sharedInkFiles) {
  test('No component-local forest hardcode in ' + path, () => {
    const source = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(source, retiredInk, path);
  });
}
test('Shared icon ink matches the CSS text role', () => {
  assert.equal(colors.text, resolve('--public-text'));
  const icons = readFileSync('src/lib/icons.tsx', 'utf8');
  assert.match(icons, /color:\s*colors\.text/);
  assert.match(icons, /color\s*=\s*colors\.text/);
});
