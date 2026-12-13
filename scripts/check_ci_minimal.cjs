#!/usr/bin/env node
'use strict';
// Owner decision (14 Dec 2026): no PR CI. ci.yml keeps only the required job
// name as a no-op; the full predeploy suite still runs in every Amplify build.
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
  assert.deepEqual(steps, ['No PR checks'],
    'Owner decision: PR CI is a single no-op step (release contracts run in Amplify)');
  assert.match(ci, /name: Public release regression checks/);
  assert.match(ci, /pull_request:\s*\n\s*branches: \[wecare\.digital\]/);
  assert.match(ci, /permissions:\s*\n\s*contents: read/);
  assert.doesNotMatch(ci, /actions\/checkout|pull_request_target|npm |pip |python|pytest|playwright|chromium|secrets\./i);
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
