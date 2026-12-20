#!/usr/bin/env bash
# Run from the repo root with PUBLIC_QA_REVISION, PUBLIC_QA_EVIDENCE_FILE
# and a new PUBLIC_QA_OUTPUT directory. Production HTML, mocked transactions.
# --check-marker tests only the isolated download endpoint and cleanup.
set -euo pipefail
case "${1:-}" in
  --check-marker) ;;
  '')
    : "${PUBLIC_QA_REVISION:?Provide the deployed commit SHA}"
    : "${PUBLIC_QA_EVIDENCE_FILE:?Provide private build evidence}"
    : "${PUBLIC_QA_OUTPUT:?Choose a new evidence directory}"
    [[ ! -e "$PUBLIC_QA_OUTPUT" ]] || { echo "Output already exists" >&2; exit 1; }
    ;;
  *) echo "Usage: bash scripts/check_live_webkit.sh [--check-marker]" >&2; exit 2 ;;
esac
umask 077
tmp=$(mktemp -d)
cleanup() {
  if [[ -n ${server:-} ]]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
unset PUBLIC_QA_SNAPSHOT PUBLIC_QA_F004_ONLY PUBLIC_QA_CACHE_CONFIG
export PUBLIC_QA_BASE=https://wecare.digital/ PUBLIC_QA_ENGINE=webkit
export PUBLIC_QA_ALL_CHECKOUT=1 PUBLIC_QA_PREPARED_RECOVERY=1 PUBLIC_QA_PORT=4173
export PUBLIC_QA_TLS_KEY="$tmp/key" PUBLIC_QA_TLS_CERT="$tmp/cert"
openssl req -x509 -nodes -newkey rsa:2048 -keyout "$PUBLIC_QA_TLS_KEY" \
  -out "$PUBLIC_QA_TLS_CERT" -days 1 -subj /CN=127.0.0.1 \
  -addext 'subjectAltName=IP:127.0.0.1' 2>"$tmp/openssl.log"
# The export root is empty. No customer files, API proxy or secrets are served.
mkdir "$tmp/empty"
node scripts/serve_public_qa.mjs "$tmp/empty" &
server=$!
marker='https://127.0.0.1:4173/qa-fixture/invoice?X-Amz-Signature=synthetic-only'
curl --noproxy '*' --cacert "$PUBLIC_QA_TLS_CERT" --retry 4 --retry-connrefused \
  --retry-delay 1 --max-time 5 -fsS -D "$tmp/headers" "$marker" -o "$tmp/body"
kill -0 "$server"
grep -Fqi 'Content-Disposition: attachment; filename="synthetic-checkout-fixture.txt"' "$tmp/headers"
grep -Fxq 'SYNTHETIC CHECKOUT QA ONLY - NOT AN INVOICE' "$tmp/body"
if [[ ${1:-} == --check-marker ]]; then echo 'WebKit marker verified'; exit 0; fi
node scripts/verify_checkout_fixture.mjs
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const result = JSON.parse(readFileSync(process.env.PUBLIC_QA_OUTPUT + '/checkout-fixture.json'));
assert.equal(result.mode, 'live-observation');
assert.equal(result.engine, 'webkit');
assert.equal(result.revision, process.env.PUBLIC_QA_REVISION);
assert.equal(result.syntheticOnly, true);
assert.deepEqual(result.startFingerprint, result.endFingerprint);
assert.deepEqual(result.failures, []);
assert.ok(result.evidence.length >= 84);
for (const scene of result.evidence) {
  assert.equal(scene.engine, 'webkit');
  assert.ok(!('axeSkipped' in scene));
  assert.deepEqual(scene.violations, []);
}
JS
