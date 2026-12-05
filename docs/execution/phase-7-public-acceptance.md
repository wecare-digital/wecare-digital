# Phase 7 public acceptance

The restored Public acceptance audit is a scoped evidence workflow, not a second automatic release gate. It builds a checksum-verified static export of the tested merge revision with no production credentials; desktop, phone and fold Chromium profiles use that immutable export, and the synthetic checkout and Vault tests never submit real payments, OTPs, customer data or provider writes. The static job independently reports sitemap metadata, asset inventory and customer-route HTML. Keep failed assertions visible and investigate before merge. Artifacts contain synthetic/anonymous QA only.

After the PR is accepted, use manual dispatch with live_observation=true and the full SHA of a successful Amplify deployment for the separate read-only public observation. Verify that revision before and after; never mix deployments. Live provider behavior, real device and assistive-technology QA, actual payment/ownership and field Core Web Vitals remain separate gates. Record no new visual baseline without approval.

An administrator must require Public release regression checks on the wecare.digital branch with strict up-to-date merges. The GitHub integration lacks administration access. This PR changes QA only, not public styling or authentication.
