# Exact-source acceptance for Amplify #1329

Production: 982d4cebfbbe7184f42ca782a5e6e036a4690fdc, PR #3149. Amplify #1329 is verified active and successful. Required CI #1520 passed but did not execute pytest or either browser suite. The earlier separate browser workflow was cancelled during a Chromium download and subsequently removed from the merge candidate.

This branch runs independent QA only: checkout the deployed Git SHA, rebuild the static export, run the existing Python suite and both existing provider-free Chromium suites (40 + 43 cases), using a version-matched Playwright container with preinstalled browser binaries. The generated export is a fresh rebuild of the exact source, not a byte-for-byte copy of the deployed artifact. No production PR, credentials, real transaction or customer operation. Both suites retain partial evidence and fail on any unsuccessful assertion. Review actual screenshots before acceptance.

This QA branch must not merge into production. Existing production CI and branch protection are unchanged. Amplify's automatic development-branch creation may build a preview for the QA branch; it does not change the production branch.

Next cleanup is gated on the test evidence. Distinguish remaining source-pattern occurrences from actual defects: 359 raw button occurrences, 2 checkbox selector strings, 9 local toggle class patterns; ordinary action/selection adoption still needs classification, editorial and Workspace presentation still need work, authenticated fixtures and physical devices/AT/field metrics remain separate.
