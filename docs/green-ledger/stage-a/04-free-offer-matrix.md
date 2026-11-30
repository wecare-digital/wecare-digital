# 04 Free-offer matrix

Retrieval date 2026-11-30. Evidence IDs in [06-evidence-register.md](06-evidence-register.md). Reconciled with the master prompt definitions (previous version left categories UNASSIGNED).

## Categories (exact)

| Code | Category |
|---|---|
| A | PUBLIC NO-LOGIN TOOL |
| B | FREE ACCOUNT/FREEMIUM |
| C | TIME-LIMITED TRIAL |
| D | GUIDED DEMO/PRODUCT TOUR |
| E | PAID SUBSCRIPTION |
| F | SALES-CONTACT/PRICE NOT PUBLIC |
| G | PUBLIC EDUCATIONAL RESOURCE |

## Rules

- A no-login or no-cost status is never inferred from a public marketing page. An offer is classified VERIFIED only if the offer itself was opened or its terms read.
- Statuses: YES VERIFIED, PARTIAL VERIFIED, NOT ESTABLISHED, UNVERIFIED.
- "NOT TESTED" in a test column means the offer was not opened in a clean session in Stage A. It is not a negative result. The column is not filled with a guess.
- Category shown is the category the offer would belong to if the stated fact holds. Where the fact is unconfirmed the Status column says so.

## Matrix

Test columns (13): usable now (U), email required (Em), company details (Co), card (Cd), salesperson (Sp), own real data (Rd), export (Ex), API (Ap), retained (Rt), usage cap (Cap), trial length (Tr), exclusions (Xc), active today (Act).

| # | Vendor and offer | Cat | U | Em | Co | Cd | Sp | Rd | Ex | Ap | Rt | Cap | Tr | Xc | Act | Status | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Newtral paid plans (Starter, Pro; Enterprise custom) | E | n/a | NOT TESTED | NOT TESTED | NOT TESTED | No for Starter and Pro (published price) | n/a | NOT TESTED | NOT TESTED | Starter "Audit Vault 1-year retention" (page text) | Starter 300 Noa Actions/month (page text) | none stated | not tested | Page live on retrieval date | YES VERIFIED (price list) | E-003, E-006 |
| 2 | Newtral "Book a demo" | D | n/a | NOT TESTED | NOT TESTED | NOT TESTED | Yes (booking) | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | n/a | not tested | Link seen | PARTIAL VERIFIED (link seen, not opened) | E-003, E-004 |
| 3 | Newtral free tier | B | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | NOT ESTABLISHED (none on pricing page only; rest of site unchecked) | E-004 |
| 4 | SAP Sustainability portfolio contact | F | n/a | NOT TESTED | NOT TESTED | NOT TESTED | Yes ("Contact us", "Request a demo") | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | n/a | not tested | Page live | YES VERIFIED (no public price shown) | E-007, E-009, E-011 |
| 5 | SAP "Try now" (Footprint Management, Green Token) | C or B (not determined) | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | not tested | Link seen | UNVERIFIED | E-008, E-014 |
| 6 | SAP product tours | D | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | n/a | not tested | Listed | PARTIAL VERIFIED (listing only) | E-017 |
| 7 | SAP "View trials" | C | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | not tested | Listed | UNVERIFIED | E-017 |
| 8 | SAP CBAM carbon emissions calculator page | A claimed by page name only | Not established: page offers "Request a demo" | NOT TESTED | NOT TESTED | NOT TESTED | Yes (demo request) | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | n/a | not tested | Page live | NOT ESTABLISHED as category A (D or F seen) | E-018 |
| 9 | Salesforce Net Zero Cloud "Try for free" | C (candidate) | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | NOT TESTED | not tested | Link seen | UNVERIFIED (terms not fetched) | E-019, E-022 |
| 10 | Salesforce Net Zero Cloud editions | F | n/a | n/a | n/a | n/a | Yes ("Contact us for pricing") | n/a | n/a | n/a | n/a | n/a | n/a | n/a | Page live | YES VERIFIED (no public list price) | E-021 |
| 11 | European Commission CBAM information page | G | Yes (public page read) | No (read in fetch) | No | No | No | n/a | n/a | n/a | n/a | n/a | n/a | n/a | Live | YES VERIFIED as an educational resource, not a tool | E-023 |
| 12 | IFRS S2 standard page | G | Yes (page read) | No | No | No | No | n/a | n/a | n/a | n/a | n/a | n/a | n/a | Live | YES VERIFIED as a resource (standard text itself may need IFRS terms, not checked) | E-024 |

## Gap observed (testable positioning only)

No fetched page establishes a category A tool (no-login, own real data, export) for India MSME energy or emissions assessment. Absence on fetched pages is not proof of absence elsewhere. A Green Ledger free offer would be category A only if all of these hold on the live page: usable without sign-in, no email, no company details, no card, no salesperson, and the user can enter real data and export results. Each is a Stage B acceptance test (see 15-risk-register-gates.md, Gate 10).

## Tests still required before any NOT TESTED cell is filled

1. Open the offer in a clean browser session. Record whether sign-in or a form is needed.
2. Record usage limit, time limit, data retention and export restriction.
3. Record whether output downloads without an account.
4. Record the terms URL and its retrieval date.
