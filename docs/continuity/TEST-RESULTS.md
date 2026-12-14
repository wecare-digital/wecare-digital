# Test results — 2026-12-14

## Fresh public observations

| Check | Result |
|---|---|
| Orders/GetKosh/UdyamBids metadata and sitemap | index, follow; all present |
| Sitemap | 1,470 URL observations, 1,424 articles; no numbered pagination or private namespace URLs observed |
| /llms.txt, /llms-full.txt, /revision.txt | 404 each |
| /blog/page/2/, /shop/page/2/ | 404 each |
| Missing catalogue artwork | 404 |
| Unauthenticated /api/catalog/products | 401 |
| Private /get/ probe | Home fallback |
| Source menu | 39 static + six canonical shop product destinations |
| Rendered Contribute | Not established; browser QA pending |

Previous session: configured short link redirected to Contact, unknown to Home, synthetic link and click removed. Media v10 returned valid image 200 and missing key 404. Anonymous Vault and unsigned webhook 401. These are not new AWS tests.

Added release gates: synthetic media error outcomes; read-only catalogue alias role seam; existing checkout handoff and Vault directory fixtures. Full runner execution and exact deployment evidence pending. Synthetic auth is not actual Cognito or a signed provider callback.

## Verification update — 2026-12-15

- Production Amplify job 1479 succeeded at revision `adcd5faa8a4a2f30852075b474fc8d3475aeb50d`.
- Standard production Cloud QA completed successfully on the same revision; all 12 reported checks passed. Public HTTP inventory 39/39, anonymous browser smoke 38/38.
- Four dedicated provider-free documentation-image concurrency tests rerun locally against the relevant deployed source functions: 4/4 passed; the suite is part of the release contract invoked by Amplify.
- The scoped public-root npm, CI Python and docs-scraper Python scan returned zero high/critical findings. This does not certify all manifests, Lambda layers, container images or mobile dependencies.
- Isolated authenticated business regressions passed with mocked AWS/provider operations. Real staff/customer login, OTP, MFA, authenticated file ownership, payment callback and message delivery acceptance remain separate.
- Recovery job completion alone is not file-integrity evidence. Keep private restore verification evidence and open any outstanding checks.
