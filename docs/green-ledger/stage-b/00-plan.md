# Stage B plan: GL-S01 factory energy saving and emissions assessment

Branch: `feat/green-ledger-energy-calculator` (from `docs/green-ledger-india-research` at `6b1f45076`).
Owner approval: "approve Stage B" received 2026-11-30 for parts A to D only. Server (part E) and AI (part F) are not approved and are not built.
No deploy, no push, no AWS, IAM or billing change. The feature is browser-only and needs no AWS resource.

## 1. Baseline (before any Stage B code)

Environment: Node v22.23.4 in the sandbox (`.nvmrc` says 26; CI uses `.nvmrc`). Python 3.11.15.

| Command | Result |
|---|---|
| `npm ci` | OK. "found 0 vulnerabilities" |
| `npm run typecheck` (`tsc --noEmit`) | OK, exit 0, no output |
| `node scripts/check_lint_warning_ratchet.mjs` | OK, exit 0. "✖ 237 problems (0 errors, 237 warnings)". Also prints "Warnings decreased. Run node scripts/check_lint_warning_ratchet.mjs --prune and commit the lower budget." for `src/components/Header.tsx: react-hooks/exhaustive-deps 1 -> 0`, `src/components/NanoClimateLive.tsx: @next/next/no-img-element 4 -> 3`, `src/components/get/GetPage.tsx: react-hooks/set-state-in-effect 1 -> 0`. Pre-existing, not caused by Stage B, left as is |
| `node scripts/check_nano_climate_refinement.mjs` (system python, no boto3) | FAILS, pre-existing environment issue: "boto3 is required: pip install boto3 (or use .venv/bin/python)" from `scripts/stage_nano_climate_package.py`. The first two stages printed "Nano Climate gateway: offline bounds, provider parameters and cache tests passed." and "Historical weather bounds and coverage passed." |
| Same check after `python3 -m venv /tmp/glvenv && /tmp/glvenv/bin/pip install --require-hashes -r requirements-ci.txt` (as CI does) with the venv first on `PATH` | OK. Ends "Nano Climate: offline refinement regression tests passed." It also prints a React warning "Received `true` for a non-boolean attribute `jsx`." which is pre-existing |
| `node --test` on a trivial `.ts` test importing a `.ts` module | OK under Node 22.23.4 ("# pass 1", "# fail 0") with no flag and no warning shown |

Regression command used in later features: `PATH=/tmp/glvenv/bin:$PATH node scripts/check_nano_climate_refinement.mjs`.

## 2. Design sources read and how they agree

Read: stage-a 08, 10, 11, 12, 13, 14, 20 and `.kiro/specs/green-ledger/` (requirements, design, tasks; gitignored, local only). Doc 20 section 5 is the primary contract.

They agree on: browser-only deterministic engine, decimal arithmetic (no binary floats), blank is UNKNOWN and never 0, NOT_ACHIEVED distinct from UNKNOWN, no cross-carrier sums, only the SI prefix relation 1 MWh = 1000 kWh, SYNTHETIC fixtures with `SYN-` ids and `synthetic: true`, banned report words, no em dashes, three local exports (print, CSV, JSON).

Discrepancies and how Stage B resolves them:

1. The user asks for an "emissions assessment". Doc 20 5.3 and tasks.md say no factor source is ACTIVE (OQ-1). Resolution: build the emissions path through the doc 08 registry with all use-time checks, but ship the production bundle with zero factors. The page shows emissions as UNKNOWN with `NO_AUTHORISED_FACTOR` and "No registered, reviewed emission factor is available in this version". The compute path is exercised only by tests with a `SYN-` registry.
2. Product name is pending (OQ-2 open). Resolution: one constant, `src/lib/greenLedger/productName.ts`, default "Green Ledger".
3. OQ-5 (engine language and decimal library) is open. Resolution: TypeScript with a small BigInt decimal in `src/lib/greenLedger/decimal.ts`, no new npm dependency. Revisit if OQ-5 decides otherwise.
4. Doc 20 leaves display places and rounding mode to design review (R-36). Resolution: 2 places for INR, up to 3 for quantities, round half to even, stated in the report. Flagged for Gate 9 review.
5. Sensitivity on tariff and hours is in FEAT-002 but not in doc 20 5.8. It is added as an extra that reuses the same engine, with no new formula.
6. SYN-E18 (browser and server harness agree) needs a server engine. Part E is out of scope, so E18 is not run. The same TypeScript runs in both Node tests and the browser, which covers the determinism part.

## 3. Test runner decision

`node --test` on `.ts` files with Node's built-in type stripping, imports with explicit `.ts` extensions. This works on Node 22.23.4 and on Node 26 (CI), adds no dependency, and does not touch tsc. Library code must use only erasable TypeScript syntax (no `enum`, no namespaces, no parameter properties) so type stripping works. If `tsc` rejects `.ts` import extensions, add `allowImportingTsExtensions` only if `noEmit` already holds, otherwise fall back to an esbuild bundle as in `scripts/check_nano_climate_refinement.mjs`.

Command: `node --test tests/green-ledger/` (exact glob fixed in FEAT-002). CI gets a named step "Green Ledger engine tests" after the Nano Climate step in `.github/workflows/ci.yml`.

## 4. Route and registration

Route: `/atmos/green-ledger/energy-calculator/` (file `src/pages/atmos/green-ledger/energy-calculator.tsx`; `next.config` has `trailingSlash: true`; the existing `src/pages/atmos/green-ledger.tsx` stays and keeps `/atmos/green-ledger/`).

Files needing a new route entry, mirroring `/atmos/green-ledger`:

| File | Change |
|---|---|
| `src/pages/_app.tsx` | Add `'/atmos/green-ledger/energy-calculator'` to `PUBLIC_PAGE_META` (around line 406). This map is also the exact-match public allowlist; without it the page renders an empty body at HTTP 200 |
| `scripts/generate-public-pages.js` | Add `{ path: '/atmos/green-ledger/energy-calculator', group: 'platform' }` near line 131, then run `node scripts/generate-public-pages.js` |
| `config/public-pages.json` | Generated by the script above (writes `CATALOG_PATH`). Do not edit by hand; commit the regenerated file |
| `scripts/generate-sitemap.js` | Add the path to the route list near line 47 |
| `src/components/workspace/seo/Tools.tsx` | Line 16 lists `/atmos/green-ledger`; add the new path if that list is the set of tracked public pages (check during FEAT-003) |
| `src/pages/atmos/green-ledger.tsx` or `src/content/productChildren.ts` | One truthful link to the calculator |
| `src/components/Header.tsx` | Line 98 has the Green Ledger menu item. No change planned; menu changes need owner approval |
| `customHttp.yml` | No change. Nano Climate has `no-store` patterns because of Nano Climate iframe caching; Green Ledger has none, so the general `/atmos/**` rules apply |
| `amplify.yml` | No change. Only Nano Climate stages a Lambda package; this feature has no backend |

## 5. Files to add or modify

FEAT-002 (engine, registry, tests):

- `src/lib/greenLedger/decimal.ts`: BigInt decimal, parse, add, sub, mul, div with scale, integer pow, compare, format with half-to-even.
- `src/lib/greenLedger/units.ts`: unit registry, kWh/MWh prefix relation, `UNSUPPORTED_UNIT`.
- `src/lib/greenLedger/value.ts`: Known, UNKNOWN (reason, missing field ids), NOT_ACHIEVED.
- `src/lib/greenLedger/engine.ts`: modes A and B, period and annual saving, INR cost, net saving, payback, NPV, validation codes, `ENGINE_VERSION`, `inputsHash` (pure TS SHA-256 over canonical JSON).
- `src/lib/greenLedger/sha256.ts`: pure TS SHA-256 (works in Node and browser without WebCrypto async).
- `src/lib/greenLedger/sensitivity.ts`: tariff and hours grid over the same engine.
- `src/lib/greenLedger/registry/types.ts`, `registry/loader.ts`, `registry/bundle.json` (production bundle, zero factors).
- `src/lib/greenLedger/emissions.ts`: registry use-time checks and the UNKNOWN path.
- `src/lib/greenLedger/productName.ts`: product name constant.
- `tests/fixtures/green-ledger/synthetic/*.json`: SYN-E01 to E11 inputs and a SYN- factor registry.
- `.github/workflows/ci.yml`: one named step.

FEAT-003 (page, report, exports, docs):

- `src/pages/atmos/green-ledger/energy-calculator.tsx` and components under `src/components/greenLedger/` (form, report, exports).
- `src/lib/greenLedger/report.ts` (report model and fixed wording), `src/lib/greenLedger/exports.ts` (CSV, JSON, import validation).
- `scripts/check_green_ledger_ui.mjs` plus a CI step.
- Route registration files in section 4.
- `docs/green-ledger/stage-b/01-implementation-evidence.md`, `02-security-accessibility.md`, `03-cost-estimate.md`, `04-rollback-and-open-issues.md`.

## 6. Tests to add

Under `tests/green-ledger/`:

| File | Covers |
|---|---|
| `decimal.test.ts` | parse, arithmetic, division scale, pow, half-to-even display, no float path |
| `units.test.ts` | kWh to MWh to kWh, `UNSUPPORTED_UNIT`, no cross-carrier conversion |
| `engine.reference.test.ts` | SYN-E01 to E11 with hand calculations (E01 NPV displays 97,370.40; E02 displays 72,501.88) |
| `engine.unknown.test.ts` | blank never 0, NOT_ACHIEVED versus UNKNOWN, partial sum label "known lines only, incomplete", load fraction bounds |
| `registry.test.ts` | NOT_ACTIVE, FACTOR_EXPIRED, FACTOR_LICENCE_UNKNOWN, FACTOR_LICENCE_RESTRICTED, UNIT_INCOMPATIBLE, GEOGRAPHY_MISMATCH, METHOD_MISMATCH, GWP_MISMATCH, UNVERIFIED SYN entries, historical factor valid for its own period, production bundle has zero factors and no SYN- id |
| `emissions.test.ts` | SYN-E12 (no emission unit text when UNKNOWN), SYN registry compute path records factor and method versions |
| `determinism.test.ts` | SYN-E13 hash stability, property tests with a seeded PRNG |
| `sensitivity.test.ts` | centre cell equals base result, UNKNOWN propagates |
| `report.test.ts` and `exports.test.ts` (FEAT-003) | SYN-E14 and E15 wording, CSV writes UNKNOWN, JSON round trip and rejection of edited results |

SYN-E16 and E17 (no network, keyboard completion) need a browser. They run only if a headless browser works offline in the sandbox; otherwise the evidence doc states they were not run in a browser. SYN-E18 is not run (no server engine, part E).
