#!/usr/bin/env bash
# Exercise the exact static build with synthetic checkout responses only.
set -euo pipefail
tmp=$(mktemp -d)
cleanup() {
  if [[ -n ${server:-} ]]; then kill "$server" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
export PUBLIC_QA_TLS_KEY="$tmp/key" PUBLIC_QA_TLS_CERT="$tmp/cert"
export PUBLIC_QA_BASE=https://127.0.0.1:4173/ PUBLIC_QA_SNAPSHOT=1 PUBLIC_QA_PORT=4173
export PUBLIC_QA_REVISION="$(git rev-parse HEAD)" PUBLIC_QA_EVIDENCE_FILE="$tmp/build.json"
unset PUBLIC_QA_F004_ONLY
PUBLIC_SEO_REPORT="$tmp/seo.json" node scripts/verify_static_seo.mjs
node scripts/visa/check-export.mjs
node scripts/verify_custom_checkout_adapter.mjs
openssl req -x509 -nodes -newkey rsa:2048 -keyout "$PUBLIC_QA_TLS_KEY" -out "$PUBLIC_QA_TLS_CERT" \
  -days 1 -subj /CN=127.0.0.1 -addext 'subjectAltName=IP:127.0.0.1' 2>"$tmp/openssl.log"
python3 scripts/public_build_evidence.py --export-dir out --revision "$PUBLIC_QA_REVISION" --output "$PUBLIC_QA_EVIDENCE_FILE"
node scripts/serve_public_qa.mjs out &
server=$!
curl --retry 5 --retry-connrefused --retry-delay 1 -kfSs "$PUBLIC_QA_BASE" -o /dev/null
kill -0 "$server"
failed=0
node scripts/verify_public_fold_foundation.mjs --inventory || failed=1
# Run the focused dock matrix across all engines before the longer checkout suite.
for engine in chromium firefox webkit; do
  PUBLIC_QA_ENGINE="$engine" node scripts/verify_public_experience.mjs || failed=1
  PUBLIC_QA_ENGINE="$engine" node scripts/verify_public_shared_motion.mjs || failed=1
  PUBLIC_QA_ENGINE="$engine" node scripts/verify_public_fold_foundation.mjs || failed=1
  PUBLIC_QA_ENGINE="$engine" node scripts/verify_header_responsive.mjs || failed=1
  PUBLIC_QA_ENGINE="$engine" node scripts/verify_stay_connected_motion.mjs || failed=1
done
for engine in chromium firefox webkit; do
  export PUBLIC_QA_ENGINE="$engine" PUBLIC_QA_OUTPUT="$tmp/$engine"
  node scripts/verify_checkout_fixture.mjs || failed=1
  node --input-type=module <<'JS' || failed=1
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const j=JSON.parse(readFileSync(process.env.PUBLIC_QA_OUTPUT+'/checkout-fixture.json'));
assert.equal(j.engine,process.env.PUBLIC_QA_ENGINE);
assert.equal(j.revision,process.env.PUBLIC_QA_REVISION);
assert.equal(j.mode,'immutable-export');
assert.equal(j.syntheticOnly,true);
assert.deepEqual(j.failures,[]);
assert.ok(j.evidence.length>=84,'Incomplete checkout coverage');
for (const scene of j.evidence) {
  assert.equal(scene.engine,j.engine);
  assert.ok(!('axeSkipped' in scene));
  assert.deepEqual(scene.violations,[]);
}
JS
done
# Flight search, booking request and trips: mocked API, own static server on the same export.
node scripts/check_flight_e2e.mjs || failed=1
exit "$failed"
