# Release status — 2026-12-14

Inspected source a2ff2e694c5d6e2eb2c6f6cfa0950ccb500e8ce3.

| Release | Evidence |
|---|---|
| [#3299](https://github.com/wecare-digital/wecare-digital/pull/3299) | merged; public SEO reverified |
| [#3301](https://github.com/wecare-digital/wecare-digital/pull/3301) | merged; public missing-media 404 and protected alias 401 reverified |
| Amplify #1462, #1463 | previous AWS SUCCEED |
| Amplify #1464 | previous AWS RUNNING; current status unknown |
| Catalogue media/native catalogue | previous v10/v50; HTTP behavior verified, alias not refreshed |

Use private build evidence and exact successful Amplify job to prove source/deployment equality. No public revision marker. New fixture runner needs execution evidence, not merge-only sign-off.

## Verification update — 2026-12-15
- PR #3319 merged after the required public release regression check passed. Amplify job 1481 succeeded for that merge revision. A subsequent deployment was observed in progress; confirm the latest successful release before a fresh Cloud QA execution. The previously verified 12/12 QA applies only to release 1479 until exact revision evidence for a newer run is available.
