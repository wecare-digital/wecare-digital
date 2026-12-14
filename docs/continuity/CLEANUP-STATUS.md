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
- Sinch SMS cleanup: complete enumeration of 73 functions and 5,836 version entries located three obsolete notification-worker versions (68–70) retaining the VPC. They were deleted after alias, event-source, concurrency, schedule and policy checks. Live worker v109 and RCS send v104/DLR v105 remain Active. Stack record is now DELETE_COMPLETE with retained VPC, subnets, SG and two in-use ENIs still physically present. No force detach; verify AWS ENI cleanup and remove residual networking separately.
- Full backend, security and product journeys remain untested. Protect active payment, short-link, Vault and RCS services. Public product development after cleanup; workspace redesign deferred.

## Public registration update (live)
- Keep `/orders/` indexable as a generic public entry; customer order data and exact-file access remain authenticated.
- Register `/udyam-bids/` and `/get-kosh/` in the public metadata, crawl allowlist and generated catalogue; both remain explicitly not launched. Add Blog to the shared public menu. Check every registered page is represented in the menu and sitemap.
- Prior AWS evidence: Amplify #1462 succeeded. Fresh public observation confirms Orders, GetKosh and UdyamBids are indexable and present in the sitemap; 1,470 URL observations, 1,424 articles, no numbered Blog/Shop pagination or private namespaces observed.

## Targeted cleanup and API follow-up
- Eight user backups of deleted tables, each verified with zero items and bytes, permanently deleted; remaining 31 include 27 nonempty user backups and four system backups. Preserve active recovery and audit evidence until exact retention approval.
- Retired `bharat-rx-4096.png` noncurrent S3 version and its marker permanently deleted; zero versions remain for that key. Active products and customer files unchanged.
- Add Blog SVG and Contribute menu entry. Keep dynamic article/topic discovery in Blog, not thousands of global menu links.
- Missing approved-media keys: return 404 only when an exact-key scoped S3 listing proves absence; retain 503 for genuine storage failures. Catalog `/catalog/products` GET compatibility is staff-only and reads current native ProductsTable, not retired Meta catalogue management. Previously deployed media v10 and native catalogue v50; fresh public checks return missing-media 404 and anonymous catalogue alias 401.

## P0/P1 continuation
- Source revision a2ff2e694c5d6e2eb2c6f6cfa0950ccb500e8ce3: 39 registered static and six canonical /shop/ product destinations covered by source menu. Rendered Contribute entry not independently verified. Retired discovery files and numbered blog/shop paths return 404; private /get/ probe goes Home.
- AWS Core and AWS Data Analytics account connection rejected; #1464 and retained resources cannot be refreshed. The last-known AWS figures are historical, not a fresh inventory. See BLOCKERS.md and TEST-RESULTS.md.

## Shared-platform storage and network follow-up — 2026-12-15
- Earlier connection-rejection and residual primary-region SMS network observations are historical; subsequent live reads confirmed primary-region inventory and retirement of those residuals. Preserve active RCS delivery acceptance as outstanding.
- Six known private build-artifact/evidence prefixes were inventoried, using only object metadata. No completed artifact was deleted: age alone cannot establish that a release or recovery dependency is obsolete. Keep current and rollback releases, private QA evidence, and backup retention protected. A verified version-level manifest is required before deletion.
