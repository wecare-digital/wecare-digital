'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { validateWorkspaceScope } = require('./workspace-css-scope.cjs');
const valid = [
  [
    ".workspace-shell { color: red }",
    1,
    1
  ],
  [
    ".workspace-shell .foo:is(h1,h2), .workspace-shell [data-test='a,b'] { color: red }",
    1,
    2
  ],
  [
    "/* comment { */ @media(max-width:767px) { @supports selector(:has(*)) { .workspace-shell.foo { color:red; } } }",
    1,
    1
  ],
  [
    ".workspace-shell { background: url('data:image/svg+xml,<svg>{}</svg>') }",
    1,
    1
  ],
  [
    ".workspace-shell .a\\,b { color:red }",
    1,
    1
  ],
  [
    "@media (min-width: 500px), (orientation: landscape) { .workspace-shell {color:red} }",
    1,
    1
  ]
];
const invalid = [
  "body { color:red }",
  ".workspace-shell, body { color:red }",
  ":is(.workspace-shell, body) { color:red }",
  ".workspace-shell-other { color:red }",
  ".workspace-shell\u00a0other { color:red }",
  "@keyframes a { from {opacity:0} }",
  "@import 'remote.css'; .workspace-shell { color:red }",
  ".workspace-shell { body {color:red} }",
  ".workspace-shell { color:red",
  "@supports (display:grid) { body {color:red} }",
  ".workspace-shell\\2d other { color:red }",
  "/* unclosed",
  ".workspace-shell { color: red } }"
];
for (const [css, rules, selectors] of valid) test('accept: ' + css, () => assert.deepEqual(validateWorkspaceScope(css, 'fixture'), { rules, selectors }));
for (const css of invalid) test('reject: ' + css, () => assert.throws(() => validateWorkspaceScope(css, 'fixture'), /^Error: fixture:/));
for (const name of ['workspace.css', 'workspace-shell.css']) test('actual source: ' + name, () => {
  const stats = validateWorkspaceScope(readFileSync(join(__dirname, '..', 'src', 'styles', name), 'utf8'), name);
  assert.ok(stats.rules > 0 && stats.selectors >= stats.rules);
  console.log(name, stats);
});
