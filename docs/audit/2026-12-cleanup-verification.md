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

Total 83 of 83. A local self-signed certificate and the then-used local build marker (the HEAD SHA, untracked) were used to satisfy the revision guard.

Baseline failure fixed at its cause: `verify_foundation_adoption.mjs` clicked `group.locator('button[aria-pressed="false"]').first()` and then asserted on the same lazy locator. After the click it re-resolved to the next unselected button, so `aria-pressed` read `false`. The page behaved correctly (checked separately). The script now pins the clicked segment by index.

### Deployment 1329

No CI run 1329 exists on the current line. The number belongs to `.github/workflows/foundation-acceptance-1329.yml` on branch `qa/foundation-acceptance-1329` ("Exact production foundation acceptance"), whose runs 1 and 2 (head `3641cdf2`, `7464b52a`) failed in step "Run both acceptance suites". CI workflow run number 1329 is an old `CI` pull request run from 2026-12-01 (success). Amplify build numbers are not exposed through the GitHub API, so no Amplify deployment 1329 status could be verified. The likely cause of the acceptance branch failure is the test defect fixed above; that is not confirmed because the logs were not retrieved.

## Acceptance (FEAT-003, head `bc0bc4349`)

Fresh `npm run build` (exit 0), the exact `out/` export served by `scripts/serve_public_qa.mjs` on `https://127.0.0.1:4173`, Node 24, Playwright 1.56.1 Chromium headless shell. Synthetic data only.

### Verified

| Check | Result |
| --- | --- |
| `verify_public_task_containers.mjs` | 40 of 40 pass |
| `verify_foundation_adoption.mjs` | 43 of 43 pass |
| Browser scenarios total | 83 of 83 pass |
| Screenshots | 81 PNG files regenerated (1440, 768, 390 LTR; 390 and 280 RTL; 280 LTR). Viewed: Auth 390 LTR, Blog 390 LTR, Elsewhere Visa 280 RTL. No overflow, clipping or control regression seen in those three. The other captures were checked only through the scripts' overflow and selector assertions, not by eye |
| `check_legal_acceptance_contracts.cjs` | pass |
| `check_public_acceptance_contracts.mjs`, `check_public_site_foundation.mjs` | pass |
| `check_foundation_legacy_ratchet.cjs` | pass (rawButtonTags 229, rawCheckboxInputs 2, localToggleClasses 7) |
| `check_action_ui_contracts.cjs`, `check_contextual_feedback.cjs` | pass |
| `check_release_contracts.py` (venv interpreter) | exit 0 |
| `npm run verify:content` (in build) | sitemap 1525 URLs, 0 failures; blog archive 1424 posts, 0 failures |
| `audit_route_auth.py` | ran; reports 0 OPEN routes for the first API and one UNRESOLVED route (`GET /esg/v1/health`, handler source not found) |

### Not verified

- Live AWS or deployed backend behaviour (authenticated, payment, Lambda package match). The route auth audit reads the gateway through the sandbox role and does not prove the production account state.
- Real devices, WebKit, Firefox, physical foldables, screen readers (NVDA, VoiceOver, TalkBack, Narrator), 200% text and 400% zoom.
- Axe and the full multi-browser acceptance suite, `npm run qa:public-design` (needs `playwright` in the repo), `check_layout_overflow.cjs`, `audit_public_acceptance.mjs`.
- Authenticated Workspace screens in a browser (behind sign-in; covered only by source contracts and build).
- Field Core Web Vitals, Search Console, live `robots.txt`.
- Amplify deployment 1329 (see Baseline).

### Observations

- Logo images render as broken-image placeholders in the captures. The QA server serves a static export without the CDN, so this is not confirmed as a defect or as an artefact; check on a deployed build.

### Remaining

- Run the manual and multi-browser acceptance listed in the accessibility document.
- `rawButtonTags` 229 remain; classification is in `docs/design/foundation/component-inventory.md`.
- Browser acceptance is not in `.github/workflows/ci.yml`; left unchanged so the required job name and runtime stay as they are.

### Review follow-up (semantic review 2026-12-10)

- **Radius 13px to 8px (decided, kept):** `--control-radius` is the shared control radius (8px, `tokens.css`). Workspace buttons without icons, `.tab` and text inputs under `.layout .main-content` now use it on purpose. The 13px scale stays for cards and panels. This is a visible change of 5px on those controls and was not caught by any Workspace screenshot.
- **Legacy button rule vs `Button`:** the three icon-less button border rules in `inner-pages.css` now exclude `.btn`, so the shared `Button` keeps its own border and radius inside Workspace. Other legacy `!important` rules still apply to raw buttons and are not removed.
- **`form-controls.css` `!important` rules (86):** not removed. They define the shared V6/V7/V8 control skin that `Button`, `Switch` and form fields rely on, so they are intentionally kept. A per-rule consumer audit is deferred.
- **Editorial and presentation components:** deferred. The blog archive and article components contain no raw `<button>` elements and were already on the V6/V7/V8 classes at base `982d4ceb`. No change was needed or made.
- **`TemplateSender`:** `Switch` renders the label inside the button, so the label is clickable. The Single/Bulk toggle renders `Tabs variant="sub"` (`role="tablist"`) without a tabpanel. This is a known semantic gap and is not screen-reader tested.
- **229 raw buttons:** no `data-ui-raw` attributes were added. The ratchet (`config/foundation-legacy-ratchet.json`) and the classification table in `component-inventory.md` are the only guards.
- **Workspace in a browser:** still not rendered. Needs sign-in or a synthetic-data harness.
