#!/usr/bin/env node
'use strict';
// Owner-approved scoped CI policy. Keep the required job name, the full
// predeploy suite, and fail-closed validation on every PR.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const workflowDir = path.join(ROOT, '.github', 'workflows');
if (fs.existsSync(workflowDir)) {
  const workflows = fs.readdirSync(workflowDir).filter(f => /\.ya?ml$/.test(f)).sort();
  assert.deepEqual(workflows, ['auto-merge.yml', 'ci.yml'],
    'Keep a single PR validation workflow and the existing auto-merge workflow');
  const ci = read('.github/workflows/ci.yml');
  const steps = [...ci.matchAll(/^\s+- (?:name|uses): (.+)$/gm)].map(m => m[1].trim());
  assert.deepEqual(steps, [
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
    'Check tested revision', 'Plan PR checks',
    'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0',
    'Install dependencies',
    'actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0 # v7.1.0',
    'Install Python dependencies', 'Run PR checks',
  ], 'CI must validate the exact revision and run the scoped policy');
  assert.match(ci, /name: Public release regression checks/);
  assert.match(ci, /pull_request:\s*\n\s*branches: \[wecare\.digital\]/);
  assert.match(ci, /permissions:\s*\n\s*contents: read/);
  assert.match(ci, /persist-credentials: false/);
  assert.match(ci, /python3 scripts\/check_pr_contracts\.py --base "\$BASE_SHA" --plan/);
  assert.match(ci, /python3 scripts\/check_pr_contracts\.py --base "\$BASE_SHA"\s*$/);
  assert.doesNotMatch(ci, /continue-on-error:\s*true|pull_request_target|npm run build|playwright|chromium/i);
  const auto = read('.github/workflows/auto-merge.yml');
  assert.match(auto, /REQUIRED_CHECK: Public release regression checks/);
}
const policy = read('scripts/check_pr_contracts.py');
assert.match(policy, /run\(sys\.executable, "scripts\/check_release_contracts\.py"\)/);
assert.match(policy, /run\("node", "scripts\/check-retired-public-pages\.cjs"\)/);
assert.match(policy, /run\(sys\.executable, "scripts\/checkout_release_check\.py", "--source-only"\)/);
const amplify = read('amplify.yml');
assert.match(amplify, /python3 scripts\/check_release_contracts\.py\s*>/);
console.log('Scoped CI policy guard passed; full Amplify release gate retained.');
