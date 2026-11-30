# 13 Test strategy and fixtures (deliverables R, S)

Repo facts: pytest with `testpaths = tests/python`; CI runs only named pytest files, so each new test file must be added to `.github/workflows/ci.yml`; there is no JS `test` script, offline checks are `scripts/check_*.mjs` (e.g. `check_nano_climate_refinement.mjs`); mocked DynamoDB once hid a wrong key shape (`rate_limit.py:28-30`), so key schemas are pinned in tests (01 section 3). Nothing was run in Stage A.

## Principles

- The same fixtures run against the browser engine and the server harness, proving one engine.
- Property-based tests where appropriate (steering addendum section 9): unit round trips, UNKNOWN propagation, allocation sums, journal balance, determinism.
- Test names carry requirement ids (see requirements.md).

## Fourteen categories

| # | Category | Scope | Examples of must-pass cases |
|---|---|---|---|
| 1 | Unit | each pure function | decimal add and multiply; unit conversion registry; date and period checks |
| 2 | Reference | hand-calculated or published worked examples | energy saving example (SYNTHETIC); a published worked example only if reuse is allowed (see below) |
| 3 | Version | registry bundle and method versions | report pinned to bundle B1 reproduces after B2 is published; rollback restores B1 default |
| 4 | Jurisdiction | geography and rule applicability | unsupported geography gives UNSUPPORTED_GEOGRAPHY; unknown applicability never becomes "not applicable" |
| 5 | Unknown-value | UNKNOWN never becomes zero | missing tariff, missing quantity, missing factor; totals marked incomplete |
| 6 | Ledger | double-entry rules | imbalance rejected; parts must sum to total; reversal entries; renewable instrument not applied twice; gross not netted with offsets |
| 7 | PCF | product footprint | missing BOM line flagged; allocation sums; boundary recorded |
| 8 | CBAM | method versioning | version change gives new revision; no output without registered method |
| 9 | Guest security | token and isolation | token A cannot read B; guessable id rejected; expired session denied; hash-only storage |
| 10 | Abuse | quotas | atomic quota under concurrency; fail closed when counter store errors; oversize body rejected; token-guess rate |
| 11 | AI failure | boundary | timeout, schema fail, unknown tool name, injection text, quota exhausted, circuit open: deterministic results and exports unchanged |
| 12 | Accessibility | forms and reports | keyboard-only completion, labels, error summary focus, contrast of tokens, screen-reader names, reduced motion |
| 13 | Regression | design and behaviour | design check script for tokens and public-page compatibility; golden JSON export round trip |
| 14 | Cost | budget | request count per standard assessment measured against the design budget; local mode makes zero backend calls except static bundle; load test under quota |

Additional: privacy test (log output scanned for emails, phones and field values), export and reimport round trip (hash check, version warning), deletion test (all classes removed).

## S. Fixtures

Two separate directories, never mixed (proposed paths: `tests/fixtures/green-ledger/published/` and `.../synthetic/`).

### Published reference fixtures

Allowed only when (a) the source was fetched, (b) the licence allows reuse in tests and redistribution, and (c) the locator is recorded. In Stage A no such source was fetched (E-028 to E-031 failed; E-023 and E-024 are information pages without worked examples). Result: the published fixture set is EMPTY. No example is claimed to be official.

### SYNTHETIC fixtures

- Id prefix `SYN-`, status UNVERIFIED in the registry, flag `synthetic: true` in every record and export.
- Values are chosen to make hand calculation easy (round numbers) and carry no resemblance claim to any real factor. They must not appear in the production bundle. A bundle check fails the build if any `SYN-` entry is present in a production bundle.
- Reports generated from synthetic data are watermarked SYNTHETIC.
- Each synthetic case lists its hand calculation in the test file.

Never invent factors: if a test needs a factor, it uses a SYN- factor with an obviously artificial value, never a plausible real one.
