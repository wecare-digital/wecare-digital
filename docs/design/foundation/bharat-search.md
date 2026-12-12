# Bharat Search — approved initial public release

Eight static public subpages and 111 topic tabs. JanData is renamed Jan Suvidha; there is no Research page. The existing parent family menu and curved child arrows remain canonical. One V14 control shelf per page, one controlled query for topic and source discovery, stable palette, keyboard behavior, local ranking, existing progress and Stay Connected dock. Deep links share only the allowlisted tab ID.

## Data scope

The source catalogue lives in `src/content/bharatSearch.json`. It is a curated discovery directory, not a live government database or securities feed. External URLs link to the named publisher; source accessibility, category routing and content remain subject to the publisher. No account credentials, Aadhaar, PAN, personal tax, pension or portfolio records are collected, no provider requests are made from directory search, and no automated eligibility decision, stock recommendation or transaction is made. Yojana points to the official myScheme category and eligibility tools; Jan Suvidha points to UMANG and the National Portal alongside relevant agencies. All user-specific actions take place at the source.

## Future authorized data gateway

Evaluate each API Setu publisher subscription, lawful public-use entitlement, data redistribution terms, freshness, source license and consent requirements before enabling an adapter. AWS account inventory did not reveal matching integration names for the approved providers. No infrastructure, secrets, financial data subscription or backend permission change in this release. Subsequent adapters should be server-side, bounded, rate-limited, and independently tested; no fabricated fallback data. Store only data explicitly permitted for public display.

## Verification

Run existing release gates and `scripts/check_bharat_search.mjs`, typecheck/static build, then verify all eight exported routes and direct tab links. Browser-test single-row rail, keyboard navigation, RTL, responsive widths, actual official links and share URLs. Production success must be confirmed against the deployed Amplify commit, not merely PR state.
