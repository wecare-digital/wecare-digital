#!/usr/bin/env bash
# Isolated developer QA tools; no cloud changes, deploys, or production load tests.
# Run from the repository root: bash scripts/setup_devtools.sh --install
# macOS/Linux; native CLIs are installed with Homebrew only if it already exists.
set -euo pipefail
mode=${1:---check}
case "$mode" in --check|--install) ;; *) echo 'Usage: bash scripts/setup_devtools.sh [--check|--install]' >&2; exit 2;; esac
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
[[ -f "$repo/package.json" && -f "$repo/scripts/verify_public_browser.mjs" ]] || { echo 'Run from the WECARE.DIGITAL repository.' >&2; exit 2; }
qa_home=${WECARE_QA_HOME:-"$HOME/.local/share/wecare-digital/qa-tools"}
export PATH="$qa_home/node_modules/.bin:$PATH"
export PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-"$qa_home/browsers"}
packages=(playwright @axe-core/playwright lighthouse @usebruno/cli aws-cdk)
check() {
  printf 'Repository: %s\nQA tools: %s\n' "$repo" "$qa_home"
  for tool in git node npm python3 docker aws cdk terraform trivy k6 lighthouse bru; do
    if command -v "$tool" >/dev/null 2>&1; then printf 'AVAILABLE  %s\n' "$tool"; else printf 'MISSING    %s\n' "$tool"; fi
  done
  for pkg in "${packages[@]}"; do
    if [[ -f "$qa_home/node_modules/$pkg/package.json" ]]; then printf 'AVAILABLE  %s (isolated)\n' "$pkg"; else printf 'MISSING    %s (isolated)\n' "$pkg"; fi
  done
  for pkg in playwright @axe-core/playwright; do
    if [[ -f "$repo/node_modules/$pkg/package.json" ]]; then printf 'AVAILABLE  %s (repository import)\n' "$pkg"; else printf 'MISSING    %s (repository import)\n' "$pkg"; fi
  done
  [[ ! -f "$repo/.github/workflows/ci.yml" ]] || echo 'PRESENT    GitHub Actions CI configuration'
  [[ ! -f "$repo/.github/dependabot.yml" ]] || echo 'PRESENT    Dependabot configuration'
  echo 'OpenTelemetry requires application-specific SDK, exporter and sampling configuration.'
}
if [[ "$mode" == --check ]]; then check; exit 0; fi
for tool in git node npm; do command -v "$tool" >/dev/null || { echo "Install $tool first." >&2; exit 2; }; done
expected=$(tr -d '[:space:]' < "$repo/.nvmrc")
actual=$(node -p 'process.versions.node.split(".")[0]')
[[ "$actual" == "$expected" ]] || { echo "Use Node $expected (repository .nvmrc) before installing." >&2; exit 2; }
(cd "$repo" && git check-ignore -q node_modules/) || { echo 'node_modules must be ignored by Git.' >&2; exit 2; }
mkdir -p "$qa_home"
if [[ ! -f "$qa_home/package.json" ]]; then
  printf '%s\n' '{"name":"wecare-local-qa-tools","version":"1.0.0","private":true}' > "$qa_home/package.json"
fi
# Persist exact package resolutions in the isolated lockfile, never in the app lockfile.
if [[ -f "$qa_home/package-lock.json" ]] && node -e 'const p=require(process.argv[1]); if (!process.argv.slice(2).every(n=>p.dependencies?.[n])) process.exit(1)' "$qa_home/package.json" "${packages[@]}"; then
  npm --prefix "$qa_home" ci --no-audit --no-fund
else
  npm --prefix "$qa_home" install --save-exact --no-audit --no-fund "${packages[@]}"
fi
"$qa_home/node_modules/.bin/playwright" install chromium
# Resolve existing ESM QA scripts without replacing dependencies or editing app manifests.
for pkg in playwright @axe-core/playwright; do
  src="$qa_home/node_modules/$pkg"; dest="$repo/node_modules/$pkg"
  [[ -f "$src/package.json" ]] || { echo "Missing isolated package $pkg" >&2; exit 1; }
  if [[ -e "$dest" || -L "$dest" ]]; then
    echo "Leaving existing $dest unchanged."
  else
    mkdir -p "$(dirname "$dest")"; ln -s "$src" "$dest"
  fi
done
if command -v brew >/dev/null 2>&1; then
  for formula in awscli trivy k6; do
    if ! brew list --formula "$formula" >/dev/null 2>&1; then brew install "$formula"; fi
  done
else
  echo 'Native tools (use official instructions; no automatic sudo):'
  echo 'AWS CLI: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html'
  echo 'Trivy: https://trivy.dev/latest/getting-started/installation/'
  echo 'k6: https://grafana.com/docs/k6/latest/set-up/install-k6/'
fi
if ! command -v docker >/dev/null 2>&1; then echo 'Docker: https://docs.docker.com/get-docker/'; fi
if ! command -v terraform >/dev/null 2>&1; then echo 'Optional Terraform: https://developer.hashicorp.com/terraform/install'; fi
printf '\nFor your current shell:\n'
printf 'export PATH=%q:$PATH\n' "$qa_home/node_modules/.bin"
printf 'export PLAYWRIGHT_BROWSERS_PATH=%q\n' "$PLAYWRIGHT_BROWSERS_PATH"
check
echo 'No cloud mutations or tests against live services performed.'
echo 'npm ci in the application can remove QA symlinks; rerun this installer afterward.'
