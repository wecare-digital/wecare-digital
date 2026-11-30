# Stage B evidence: cost estimate per assessment

Compared with the proposed targets in `stage-a/14-cost-model.md` (proposed, not validated).

| Target (doc 14) | This build |
|---|---|
| Local calculator: zero backend | Met by construction and by measurement. 0 backend requests from using the calculator (browser run). No Lambda, DynamoDB, S3 write, API Gateway, Bedrock or logging call per assessment |
| Marginal cloud cost per standard assessment below INR 0.50 | Marginal cost per assessment is 0 for compute and storage. The only cost is delivery of the static page, below |
| New fixed-cost infrastructure | None. No new resource of any kind |
| Incremental budget INR 5,000 per month | Not consumed by this feature beyond static delivery |

## Static delivery (measured)

- Page JS chunk: 84,055 bytes (25,616 gzip). HTML: 154,135 bytes. Shared site chunks and CSS are already loaded by every page.
- Per first visit the page adds about 26 KB gzip of JS plus the HTML. Repeat use, exports and re-imports add 0 bytes of transfer (all local).
- Price: data transfer prices were not fetched (UNVERIFIED in doc 14), so no rupee figure is given. Order of magnitude: even 1,000,000 first visits at roughly 0.2 MB each is about 200 GB of transfer; the owner should price that with the AWS Pricing Calculator for the hosting region before relying on it. The existing Amplify hosting bill already carries the site.

## Not covered

Server save (E) and AI explanation (F) are not built, so their per-request costs do not exist yet. They remain gated by doc 14.
