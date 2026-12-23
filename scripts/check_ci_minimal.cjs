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
  assert.deepEqual(workflows, ['auto-merge-repair.yml', 'auto-merge.yml', 'ci.yml'],
    'Keep PR validation, auto-merge and conflict repair in dedicated workflows');
  const ci = read('.github/workflows/ci.yml');
  const steps = [...ci.matchAll(/^\s+- (?:name|uses): (.+)$/gm)].map(m => m[1].trim());
  assert.deepEqual(steps, [
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7', 'Check tested revision', 'Plan PR checks',
    'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7', 'Install dependencies',
    'actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0 # v7',
    'Install Python dependencies', 'Run PR checks',
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7', 'Check tested revision',
    'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7', 'Install dependencies',
    'Build checkout export', 'Install checkout browsers', 'Run checkout browsers',
  ], 'CI must validate the exact revision and run the scoped policy');
  const uses = [...ci.matchAll(/^\s+- uses: (\S+)/gm)].map(m => m[1]);
  assert.ok(uses.length > 0, 'ci.yml must reference actions');
  for (const ref of uses) {
    assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `Pin ${ref} to a full commit SHA`);
  }
  assert.match(ci, /name: Public release regression checks/);
  assert.match(ci, /pull_request:\s*\n\s*branches: \[wecare\.digital\]/);
  assert.match(ci, /permissions:\s*\n\s*contents: read/);
  assert.match(ci, /persist-credentials: false/);
  assert.match(ci, /test "\$\(git rev-parse HEAD\^2\)" = "\$HEAD_SHA"/);
  assert.match(ci, /echo "TESTED_BASE=\$\(git rev-parse HEAD\^1\)" >> "\$GITHUB_ENV"/);
  assert.match(ci, /python3 scripts\/check_pr_contracts\.py --base "\$TESTED_BASE" --plan/);
  assert.match(ci, /python3 scripts\/check_pr_contracts\.py --base "\$TESTED_BASE"[ \t]*$/m);
  assert.doesNotMatch(ci, /qa_release_gate|types: \[[^\]]*\b(labeled|unlabeled|edited)\b/);
  const [scoped, browsers] = ci.split('  checkout:\n');
  assert.doesNotMatch(ci, /continue-on-error:\s*true|pull_request_target/i);
  assert.doesNotMatch(browsers, /^\s*if:|continue-on-error/m);
  for (const required of ['name: Checkout browsers', 'persist-credentials: false',
    'test "$(git rev-parse HEAD^2)" = "$HEAD_SHA"', 'run: npm run build',
    'run: ./node_modules/.bin/playwright install --with-deps chromium firefox webkit',
    'run: bash scripts/check_checkout_browsers.sh']) {
    assert.ok(browsers.split('\n').some(line => line.trim() === required), required);
  }
  assert.doesNotMatch(scoped, /continue-on-error:\s*true|pull_request_target|npm run build|playwright|chromium/i);
  const auto = read('.github/workflows/auto-merge.yml');
  // Owner decision 23 Dec 2026: merge only after both required checks passed on the exact head,
  // never touch drafts, and stop when the release switch is not on.
  assert.match(auto, /workflow_run:\s*\n\s*workflows: \[CI\]\s*\n\s*types: \[completed\]/);
  assert.doesNotMatch(auto, /actions\/checkout|gh pr ready|--admin|pull_request_target/);
  assert.match(auto, /--match-head-commit "\$head"/);
  assert.match(auto, /commits\/\$head\/check-runs/);
  assert.match(auto, /"Public release regression checks", "Checkout browsers"/);
  assert.match(auto, /draft; never auto-merged/);
  assert.match(auto, /--name \/wecare\/release\/automatic/);
  assert.match(auto, /if: steps\.switch\.outputs\.enabled == 'true'/);
  assert.match(auto, /changes payments or sign-in; the owner merges it/);
}
const policy = read('scripts/check_pr_contracts.py');
assert.match(policy, /run\(sys\.executable, "scripts\/check_release_contracts\.py"\)/);
assert.match(policy, /run\("node", "scripts\/check-retired-public-pages\.cjs"\)/);
assert.match(policy, /run\(sys\.executable, "scripts\/checkout_release_check\.py", "--source-only"\)/);
const gen3Build = read('scripts/gen3_build.sh');
assert.match(gen3Build, /check_release_contracts\.py/);
console.log('Scoped CI policy guard passed; full Gen 3 release gate retained.');
