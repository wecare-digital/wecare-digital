#!/usr/bin/env node
'use strict';
// Owner decision (Dec 2026): CI stays minimal for speed. Only ci.yml and
// auto-merge.yml exist, the required job runs install + release contracts, and
// slow work (site build, lint, pytest, browser/Playwright runs) is kept out of
// both CI and these release contracts. Amplify runs the production build.
// Change this guard only when the owner asks. See .kiro/steering/ci-minimal.md.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const workflowDir = path.join(ROOT, '.github', 'workflows');
if (fs.existsSync(workflowDir)) {
  const workflows = fs.readdirSync(workflowDir).filter(f => /\.ya?ml$/.test(f)).sort();
  assert.deepStrictEqual(workflows, ['auto-merge.yml', 'ci.yml'],
    'Only ci.yml and auto-merge.yml are allowed (owner: minimal CI). Found: ' + workflows.join(', '));
  const ci = read('.github/workflows/ci.yml');
  const steps = [...ci.matchAll(/^\s+- (?:name|uses): (.+)$/gm)].map(m => m[1].trim());
  assert.deepStrictEqual(steps, [
    'actions/checkout@v6', 'Check tested revision', 'actions/setup-node@v6', 'Install dependencies',
    'actions/setup-python@v6', 'Install Python dependencies', 'Check release contracts',
  ], 'ci.yml steps changed; owner wants only install + release contracts. Found: ' + steps.join(' | '));
  assert.doesNotMatch(ci, /pytest|playwright|chromium|eslint|npm run (build|lint|test)/i,
    'No build, lint, pytest or browser runs in CI (owner: minimal CI)');
}
const contracts = read('scripts/check_release_contracts.py');
assert.doesNotMatch(contracts, /lint|pytest|playwright|chromium|"--test"/i,
  'No lint, pytest, node --test or browser runs in release contracts (they also slow Amplify)');
console.log('Minimal CI guard passed.');
