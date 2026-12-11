# MatterCount industrial automation release — 2026-12-11

## Implemented and verified
- PR #3203: batch calculation preparation from Scope 1/2/3 reports, exact empty-field factor proposals, 12 additional published net-calorific combustion CO2 defaults, and explicitly labelled invoice field extraction. Net energy units are mandatory; no country-specific fuel density or calorific basis is inferred.
- PR #3210: supplier batch preparation, user-supplied 2026 CBAM legal-row matching, default free-allocation equation 6, distinct partial CO2 subtotals, BRSR evidence workbook, comparable baseline reduction, due-action view, and local recurring review calendar exports.
- All financial/regulatory calculations remain preparation estimates. Independently reviewed registry remains unchanged. Missing data stays unknown; no factor is represented as independently approved.
- Sources: EU 2018/2066 Annex VI Table 1 (https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32018R2066), EU 2025/2620 Eq. 6 (https://eur-lex.europa.eu/eli/reg_impl/2025/2620/oj/eng), Directive 2003/87/EC Article 10a(1a) (https://eur-lex.europa.eu/eli/dir/2003/87/2024-03-01/eng), EU 2026/1862 (https://eur-lex.europa.eu/eli/dec_impl/2026/1862/oj), SEBI 2024 BRSR Core industry standards (https://www.sebi.gov.in/legal/circulars/dec-2024/industry-standards-on-reporting-of-brsr-core_90091.html).
- Exact-source CodeBuild preflights c48a18b0-c4f2-49cc-a234-8f8fa0a61def and 5b10b925-2d41-46f7-bab5-b6a3ba862998 succeeded, including TypeScript, automation fixtures and release-contract suite.
- Backend package build 5d77dd81-5474-4e58-a7d8-c04923f03015 succeeded; source 5e3a65fb9640106ce0f801328f7f22a862750a14; artifact SHA-256 d14a8f8a60ea9beb866e6c99654dc233912ce86292d6f7b9205b96d1e0ca7b56; S3 immutable version 0LdEEZS9cKrZALUEdC2bJc4aUiad.InH. CloudFormation update complete, no replacements, live Lambda code digest matches, internal health reports 200. Temporary single-object build permission removed.
- Compared 74 relevant source files between package commit and merged frontend 273167c781dd51f9bf487e46addb4b5907e0d139; all hashes matched. Unrelated intervening changes were preserved.
- Existing primary storage, owner isolation, Cognito, scanning and API authorization are unchanged. No email or remote notification was sent.

## Outstanding acceptance and dependencies
- CEA redistribution rights, additional verified India-specific electricity/fuel/transport/material factors, independent review and complete CBAM legal datasets are not established. Do not release unverified data as legal defaults.
- BRSR evidence preparation is not full statutory disclosure/assurance; confirm applicable annex, current/prior period, PPP, denominator, and reporting boundary.
- Owner-only access remains; multi-user tenancy and facility RBAC need explicit membership management and authenticated security acceptance. Real OTP, two customer identities, real authenticated upload and isolation are not re-certified by this release.
- Recurring calendar export is opt-in; no background server schedule or delivery channel exists in this release.
- Backup configuration stays fail-closed pending the replacement AWS account and exact owned destination bucket. The retired destination must not be restored.
