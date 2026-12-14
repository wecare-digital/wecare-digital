# Current website cleanup status — 14 December 2026

Audited source 20a51e7653445af43b20060099eaa42be66979d5. Public pages first, workspace second. No historical URL registry.

## Production verified
- Both retired AI discovery files and Shop pagination are absent (HTTP 404 in sampled live probes); revision file removal verified previously. Simplified robots policy is live. WWW deep path goes directly to apex Home.
- Live sitemap: 1,526 distinct apex URLs; no Shop pagination, protected paths or tested retired-brand strings. Public registration: 37 pages. Page templates: 78, including 27 workspace templates.
- Production SEO table: 1,424 published posts and 1,424 derived SEO rows; zero retired drafts. Previous full keyword/content scan found no tested old brand strings. Preserve published content.
- Retired public storage prefix purged: 69 versions and 75 delete markers removed. Current WhatsApp media retained.
- Historical Search Console audit inventoried 142 distinct former apex/WWW paths and 30 other-host records; individual HTTP checks incomplete. No verified full Wix archive located.
- Sinch RCS send/DLR retained. Failed SMS egress stack requires separate dependency review.

## Current catalogue identity cutover
- Source migration uses the three current Aastha slugs, existing public paths, prices, exact variant IDs/display SKUs, and the current native Panchang product key. Vidhi and Samagri keep their UUID keys. Specialist pages must not generate duplicate Shop detail pages.
- The production catalogue and 20 related tables were checked. No matching stored references to the reviewed identities/variants were found in the 20 related tables. Browser-held carts, external systems and historic backups are not covered.
- Deploy this source revision successfully before atomically changing the three live catalogue rows. Current price reads use a unique exact variant SKU when a requested slug is absent; no historical alias registry. Do not change variant IDs, amounts, publication flags, customer/payment/order records or provider permissions.
- After the live transaction: scan ProductsTable for old identifiers, confirm 48 records and unchanged variant/price/path fields; read the public price map and check the three current pages. A source PR is not completion of the production cutover.

## Remaining
- Catalogue cutover and deployment verification; individual historical URL probes; unverified binary artwork and external caches; full backend and security functional review. Keep active payment, short-link, Vault and RCS services. Do not rewrite historical Git or purge backups.
- Continue public product development after cleanup; workspace redesign deferred.
