#!/usr/bin/env bash
# Amplify Gen 3 build entry point (amplify.jsonc deploy.build).
#
# Runs the release safety gates around the
# unchanged `npm run build`. Any gate failure exits non-zero, which fails the
# Gen 3 deployment, so nothing is published. Every gate is offline (no AWS calls):
# one hash-pinned pip install (requirements-ci.txt) for boto3/pytest, imported but never called.
#
# Steps of the retired classic build (deleted 23 Dec 2026) intentionally NOT ported (see git history of docs/runbooks/gen3-cutover.md):
#   - source revision check: needs AWS_COMMIT_ID, which Gen 3 does not set. Replaced
#     by the Gen 3 source-revision gate below.
#   - Google Maps key fetch from Secrets Manager: Gen 3 production holds the secret
#     variable NEXT_PUBLIC_GOOGLE_BROWSER_KEY; the build only requires it to be set.
#   - S3 upload of build evidence / asset audit: evidence is still generated and checked
#     locally; cloud QA reads the live site and release automation, not this bucket.
#   - fetch_libatomic.py / nvm / npm pin install: Gen 3 provides Node 24 and the pinned npm
#     check below runs instead.
set -euo pipefail
cd "$(dirname "$0")/.."

gate() { printf '\n== GEN3 GATE: %s ==\n' "$1"; }

gate "toolchain (node >= 24, python >= 3.10, pinned npm)"
node_major="$(node -p 'process.versions.node.split(".")[0]')"
test "$node_major" -ge 24 || { echo "Node 24 or newer required, got $(node -v)" >&2; exit 1; }
# The Gen 3 image (Amazon Linux 2023) ships Python 3.9 only; the release contracts need 3.10+
# (PEP 604 annotations in the Lambda sources). Install Python 3.12 from the distribution repo
# (build runs as root, ~1 minute, network needed as for npm ci).
PY=python3
if ! python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null; then
  command -v python3.12 >/dev/null || dnf install -y -q python3.12 python3.12-pip >/dev/null
  PY=python3.12
fi
command -v "$PY" >/dev/null || { echo "Python 3.10+ is required by the release gates" >&2; exit 1; }
"$PY" --version
pinned_npm="$(node -p 'require("./package.json").packageManager.split("@").pop()')"
echo "node $(node -v), npm $(npm --version), pinned npm $pinned_npm"
"$PY" -m pip --version 2>&1 || true
echo "arch $(uname -m); build env variable NAMES (values never printed): $(env | cut -d= -f1 | grep -E '^(AWS|AMPLIFY|CI|GIT)' | sort | tr '\n' ' ')"
if [ "$(npm --version)" != "$pinned_npm" ]; then
  echo "WARNING: build image npm differs from packageManager pin; npm ci already ran with it." >&2
fi

gate "python dependencies (requirements-ci.txt, hash-pinned, same file as GitHub CI)"
# check_release_contracts.py imports boto3 (and its test modules import pytest) but makes no AWS calls.
"$PY" -m pip --version >/dev/null 2>&1 || "$PY" -m ensurepip --user >/dev/null 2>&1 || true
pydeps="$(mktemp -d /tmp/wecare-pydeps.XXXXXX)"
"$PY" -m pip install --quiet --disable-pip-version-check --require-hashes --no-deps \
  --target "$pydeps" -r requirements-ci.txt
export PYTHONPATH="$pydeps${PYTHONPATH:+:$PYTHONPATH}"
"$PY" -c "import boto3, pytest; print('boto3', boto3.__version__, 'pytest', pytest.__version__)"

gate "source revision"
# A deployment uploaded from a git worktree carries a `.git` pointer file whose target does not
# exist in the build sandbox; contract tests treat a present `.git` as a usable repository.
# Remove it only inside the Gen 3 build sandbox (never on a developer machine).
if [ -f .git ] && ! git rev-parse HEAD >/dev/null 2>&1 && [ -n "${AWS_LAMBDA_MICROVM_IMAGE_ARN:-}" ]; then
  echo "removing dangling .git pointer file from the build sandbox copy"
  rm -f .git
fi
revision="${AWS_COMMIT_ID:-}"
if ! printf '%s' "$revision" | grep -Eq '^[0-9a-f]{40}$'; then
  if git rev-parse HEAD >/dev/null 2>&1; then
    revision="$(git rev-parse HEAD)"
  else
    # Gen 3 uploads a source archive without Git metadata. Derive a stable 40-hex id from
    # the exact source tree so evidence is pinned to this deployment's content.
    revision="$("$PY" - <<'PY'
import hashlib, os
h = hashlib.sha1()
skip = {"node_modules", ".next", "out", ".git", ".npm"}
for root, dirs, files in os.walk("."):
    dirs[:] = sorted(d for d in dirs if d not in skip)
    for f in sorted(files):
        p = os.path.join(root, f)
        h.update(p.encode()); h.update(open(p, "rb").read())
print(h.hexdigest())
PY
)"
  fi
fi
printf '%s' "$revision" | grep -Eq '^[0-9a-f]{40}$' || { echo "No pinned source revision" >&2; exit 1; }
echo "source revision: $revision (deployment ${AMPLIFY_DEPLOYMENT_ID:-unknown})"

gate "release contracts (check_release_contracts.py)"
"$PY" scripts/check_release_contracts.py

gate "browser key present"
test -n "${NEXT_PUBLIC_GOOGLE_BROWSER_KEY:-}" || { echo "NEXT_PUBLIC_GOOGLE_BROWSER_KEY is not set on this Gen 3 environment" >&2; exit 1; }
echo "NEXT_PUBLIC_GOOGLE_BROWSER_KEY is set (value not printed)"

gate "site build (npm run build)"
npm run build

gate "checkout release check (checkout_release_check.py --export-dir out)"
"$PY" scripts/checkout_release_check.py --export-dir out

gate "FAQ backend in sync (sync_faq.py --check)"
"$PY" scripts/sync_faq.py --check

gate "public bundle secrets (verify_public_bundle_secrets.py)"
"$PY" scripts/verify_public_bundle_secrets.py

gate "public build evidence (public_build_evidence.py, local only)"
rm -f out/revision.txt
evidence_dir="$(mktemp -d /tmp/wecare-build-evidence.XXXXXX)"
"$PY" scripts/public_build_evidence.py --export-dir out --revision "$revision" --output "$evidence_dir/build.json"
test -s "$evidence_dir/build.json"

gate "public asset audit (audit_public_assets.py, advisory like classic)"
if timeout 120s "$PY" scripts/audit_public_assets.py --export-dir out --revision "$revision" \
    --evidence "$evidence_dir/build.json" --output "$evidence_dir/assets.json"; then
  :
else
  echo "Public asset measurement incomplete; advisory only, not a release gate."
fi
rm -rf "$evidence_dir"
test ! -e out/revision.txt

printf '\nGEN3 GATES PASSED\n'
