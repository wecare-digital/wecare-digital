# Phase 7 public acceptance

The restored Public acceptance audit is a scoped evidence workflow, not a second automatic release gate. It builds a checksum-verified static export of the tested merge revision with no production credentials; desktop, phone and fold Chromium profiles use that immutable export, and the synthetic checkout and Vault tests never submit real payments, OTPs, customer data or provider writes. The static job independently reports sitemap metadata, asset inventory and customer-route HTML. Keep failed assertions visible and investigate before merge. Artifacts contain synthetic/anonymous QA only.

After the PR is accepted, use manual dispatch with live_observation=true and the full SHA of a successful Amplify deployment for the separate read-only public observation. Verify that revision before and after; never mix deployments. Live provider behavior, real device and assistive-technology QA, actual payment/ownership and field Core Web Vitals remain separate gates. Record no new visual baseline without approval.

An administrator must require Public release regression checks on the wecare.digital branch with strict up-to-date merges. The GitHub integration lacks administration access. This PR changes QA only, not public styling or authentication.

## Phase 7 follow-up

The gallery's muted text on the approved tinted card surface was below 4.5:1. A public-only contrast token adjustment preserves the neutral palette. The Orders card now uses the 16px shared card radius at every viewport, and its synthetic browser assertion checks that approved geometry. The live PR preflight may wait briefly for Amplify to publish the exact base SHA; it still fails closed on a stale or superseded release. Re-run all relevant acceptance jobs; no browser failure is waived. The prior release had 1,524 sitemap URLs, 44 asset-audited routes and 37 customer-route checks with no static failures.

## Phase 7 remaining public acceptance

Blog and Shop already consume the corrected public-muted token; Activities keyboard hints now do as well. Legacy status/success links are required to recover at exactly `/checkout/?active=1` without other selectors or fragments. The Nano Climate audit exercises the current four/three-card reference layout, the solar clock, actual current Air/Weather cards and rendered forecast selection, local comparison, and the default-off map switch when ready. The immutable keyless export must display unavailable states, not invented readings; live reading/forecast fixtures are intercepted inside the browser. A map fallback is reported separately and does not certify provider map readiness. The previous CSS geometry and full axe checks remain. No provider write, real OTP/payment, or design reversion is permitted.
