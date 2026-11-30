# CBAM pack: regulatory statements and their status

These statements appear in the CBAM supplier pack. None was verified against a source when the pack was built. The Commission page [CBAM registry and reporting](https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/cbam-registry-and-reporting_en) did not return readable text to the build tooling on the build date (2026-11-30), so no fetch is recorded.

| Statement | Where | Status |
| --- | --- | --- |
| Template version of 18 December 2024 | `TEMPLATE_REFERENCE` in `src/lib/greenLedger/cbam.ts` | Unverified. Wording says it was not re-checked. |
| Definitive regime applies from 1 January 2026 | `CBAM_LIMITS_TEXT` | Unverified. Wording says "understood to apply". |
| O3CI module for operators outside the EU, cost | `O3CI_GUIDE` | Unverified. Wording points to the Commission page for terms and cost. |
| EU Login with two-factor authentication | `O3CI_GUIDE` | Unverified. Wording says "understood to need". |

Before relying on these, a reviewer should open the Commission page, record the fetch date and URL here, and correct any statement that differs.
