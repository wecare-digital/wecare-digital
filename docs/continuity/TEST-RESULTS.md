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
