# Current website cleanup status — 14 December 2026

Public pages first, workspace second. No historical URL registry.

## Verified production baseline
- PR #3296 merged at e21578b79ba47f1b1eca9f2f759fac739af77c40; Amplify #1459 BUILD, DEPLOY and VERIFY succeeded.
- Both retired AI discovery files and former Shop pagination return HTTP 404. Revision file removal verified previously. Simplified robots policy is live. WWW deep path goes directly to apex Home.
- Live sitemap: 1,526 distinct apex URLs, including 1,424 posts; no Shop pagination, protected paths or tested old-brand strings. Current registration: 37 pages; 78 page templates, including 27 workspace templates.
- Production SEO table: 1,424 published posts and 1,424 derived SEO rows; zero retired drafts. Retired public storage prefix purged: 69 versions and 75 delete markers removed. Current WhatsApp media retained.

## Aastha identity migration complete
- Current slugs: aastha-panchang, aastha-vidhi and aastha-samagri. Current native Panchang key: native:aastha-panchang. Other two UUID keys unchanged.
- All 57 occurrences in 18 identified source files replaced and the merged files reread with zero old identifier matches. Exact-SKU price fixture passed. Conditional four-operation DynamoDB transaction completed only after verified deployment. ProductsTable remains 48 rows; all nonidentity product fields and the other 45 rows were verified unchanged.
- Post-transaction scan covered all 78 listed us-east-1 DynamoDB tables using bounded, paginated consistent scans; 5,606 rows observed, zero tested former-brand matches. The public prices API returned all three current slugs, existing SKUs, ₹99/₹399/₹899 base prices and no former-brand keys. The canonical pages rendered current names, and all three former Shop aliases returned 404. No payment was initiated.
- Additional standalone old public search term, chat prefill and seed image name removed in this follow-up. The two catalogue artwork objects were copied under current names with identical ETags, sizes and metadata; active Panchang image references updated and verified with other fields unchanged. The former live object names may be retired after merge and dependency checks. Historic noncurrent object versions remain subject to retention. No actual chat or RCS message was sent; external routing still requires normal functional verification.

## Remaining partial items
- Owner decision: retire the historical URL inventory and individual historical crawl from the active checklist; retain the generic missing-page 404-to-Home contract. Historical source/backup and archive deletion require separate exact-scope remediation.
- Sinch RCS send and DLR Lambdas are active and have no VPC config returned. The retired SMS egress stack is DELETE_FAILED due to two attached Lambda ENIs in its two private subnets; the ENIs are described as belonging to the temporary egress probe, whose function and versions are not found. Do not force-detach network interfaces or delete RCS resources; full Lambda version dependency enumeration exceeded API-call bounds. Separate safe network remediation required.
- Full backend, security and product journeys remain untested. Protect active payment, short-link, Vault and RCS services. Public product development after cleanup; workspace redesign deferred.

## Public registration update (candidate)
- Keep `/orders/` indexable as a generic public entry; customer order data and exact-file access remain authenticated.
- Register `/udyam-bids/` and `/get-kosh/` in the public metadata, crawl allowlist and generated catalogue; both remain explicitly not launched. Add Blog to the shared public menu. Check every registered page is represented in the menu and sitemap.
- Full export and live verification pending; do not claim deployment success based on this source update.
