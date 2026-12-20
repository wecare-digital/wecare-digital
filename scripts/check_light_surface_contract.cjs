const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const read = path => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// The homepage workflow terminal has its own approved dark palette.
const terminal = read('src/components/WorkflowTerminal.tsx');
assert.match(terminal, /\.wt-window\s*\{[^}]*background:#000;/);
assert.match(terminal, /\.wt-bar\s*\{[^}]*background:#3b271a;/);
assert.match(terminal, /\.wt-play[^{}]*\{[^}]*color:#f0a818!important;/);
const examples = [
 ['src/pages/hilos/index.tsx', '.code-body', 'background:var(--bg-hover)'],
 ['src/components/security/TotpSetup.tsx', '.ts-code', 'background:var(--bg-hover)'],
 ['src/styles/Pages.css', 'pre', 'background: var(--danger-light)'],
 ['src/styles/Layout.css', '.agent-message.user .agent-message-content', 'background: var(--public-action-secondary-fill)'],
 ['src/components/ws/collect/CollectCreatePanel.tsx', '.cc-primary', 'background:var(--lime)'],
 ['src/styles/public-commerce-foundation.css', '.co-mark-paid', 'background: var(--public-action-secondary-fill)'],
];
for (const [path, selector, expected] of examples) {
 const s = read(path);
 assert.ok(s.includes(selector) && s.includes(expected), path + ': expected light surface');
}
const tokens = read('src/styles/tokens.css');
const val = key => tokens.match(new RegExp('--' + key + ':\\s*(#[0-9a-f]{6});', 'i'))?.[1];
function l(hex) {
 assert.ok(hex);
 const c = hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
 return c[0]*0.2126 + c[1]*0.7152 + c[2]*0.0722;
}
for (const bg of ['surface','public-action-secondary-fill','lime','danger-light']) for (const fg of ['text','text-secondary']) assert.ok((l(val(bg))+0.05)/(l(val(fg))+0.05) >= 4.5, bg + '/' + fg);
for (const path of ['src/components/ui/Modal.tsx','src/contexts/ConfirmContext.tsx','src/styles/public-commerce-foundation.css']) assert.ok(read(path).includes('var(--ui-light-scrim)'), path);
assert.ok(tokens.includes('--ui-light-scrim: rgba(255, 255, 255, 0.84)'));
console.log('Light surface contracts: 6 light surface fixtures and the dark home terminal, 8 contrast pairs, 3 overlay consumers passed.');
