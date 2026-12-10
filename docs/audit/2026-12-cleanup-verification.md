# December 2026 cleanup verification

Base: `982d4cebf` on `qa/foundation-cleanup-20261211`. Retains the V6, V7 and V8 foundation; no new foundation is introduced.

## Baseline

Environment: Node v24.22.1 (nvm; `.nvmrc` asks for 24), npm ci with 687 packages, Python 3.11 venv from `requirements-ci.txt` (`--require-hashes --no-deps`), Playwright 1.56.1 with Chromium Headless Shell 141 installed outside the repo (`PUBLIC_MOTION_QA_DEPS`). The Python contracts need `boto3`, so run them with the venv interpreter because the script re-invokes `sys.executable`.

| Check | Result |
| --- | --- |
| `python3 scripts/check_release_contracts.py` | exit 0 |
| `npm run lint` | exit 0, 0 errors, 249 warnings |
| `npm run typecheck` | exit 0 |
| `npm run build` (includes `verify:content`) | exit 0 |
| `check_foundation_legacy_ratchet.cjs` | exit 0 (rawCheckboxInputs 2, localToggleClasses 9) |
| `check_action_ui_contracts.cjs` | exit 0 |
| `check_contextual_feedback.cjs` | exit 0 |
| `npm run qa:public-design` | not run: needs `playwright` resolvable from the repo, which is kept out of `package.json` by design |

### Browser acceptance (Chromium, exact `out/` export on `https://127.0.0.1:4173`, synthetic data only)

| Suite | Cases | Passed | Failed |
| --- | --- | --- | --- |
| `scripts/verify_public_task_containers.mjs` | 40 | 40 | 0 |
| `scripts/verify_foundation_adoption.mjs` | 43 | 43 | 0 (after the fix below) |

Total 83 of 83. A local self-signed certificate and `out/revision.txt` (the HEAD SHA, untracked) were used to satisfy the revision guard.

Baseline failure fixed at its cause: `verify_foundation_adoption.mjs` clicked `group.locator('button[aria-pressed="false"]').first()` and then asserted on the same lazy locator. After the click it re-resolved to the next unselected button, so `aria-pressed` read `false`. The page behaved correctly (checked separately). The script now pins the clicked segment by index.

### Deployment 1329

No CI run 1329 exists on the current line. The number belongs to `.github/workflows/foundation-acceptance-1329.yml` on branch `qa/foundation-acceptance-1329` ("Exact production foundation acceptance"), whose runs 1 and 2 (head `3641cdf2`, `7464b52a`) failed in step "Run both acceptance suites". CI workflow run number 1329 is an old `CI` pull request run from 2026-12-01 (success). Amplify build numbers are not exposed through the GitHub API, so no Amplify deployment 1329 status could be verified. The likely cause of the acceptance branch failure is the test defect fixed above; that is not confirmed because the logs were not retrieved.
