# Website clean baseline — 14 December 2026

Audited production source 85a3fa47ed78fd0233e2710e37a3b622cee30ebe; Amplify job 1452 succeeded. PR #3290 merged at ff72ade1ea9c829b2113725b34dcf950b5e7680a. Public-first, workspace-second. No historical URL registry.

## Verified read-only audit
- Public API published-only list returned 1,424 posts; all six previously unpublished duplicates were absent. Production SEO table: 2,854 total records, 1,424 published blog posts, six drafts, 1,424 derived SEO records. All 24 scan pages exhausted. Full string attribute scan for known retired brand names and old Wix domain patterns returned zero matching rows.
- Current sitemap: 1,529 distinct apex URLs: all 37 registered pages, 1,424 posts, 59 additional blog listing URLs and nine additional shop URLs. No tested retired-brand paths, protected namespace URLs, query or fragment URLs.
- Repository history contains earlier Wix cutover commits; no verified complete Wix website archive in current source or examined public-media S3 paths. Three remaining legacy catalogue slugs are active transaction identities, not marketing names. Preserve them pending a dependency-safe migration.
- FAQ table empty; translation cache 232 rows with zero tested brand matches; catalogue 48 rows, three active identity matches only. Do not delete entire tables or draft products without exact owner-approved scope.
- Public media key scan: 3,351 current objects across the two examined disjoint prefixes, no tested retired-brand key matches. A retired public prefix contains no current objects but has historical object versions and delete markers. No version purge authorized. Historical Search Console results are reporting, not website storage.
- Previous cleanup unpublished six duplicate posts and deleted six derived SEO records. No additional database or S3 deletion in this read-only audit. Retain Sinch RCS, templates, notification delivery and permissions. SMS egress stack requires separate dependency review.

## Current-only sitemap
Registered static pages or recognized dynamic shapes; actual exported HTML; exactly one apex self-canonical; no noindex or refresh. Exclude workspace, ws, API, authentication, checkout, protected files, short links, request and missing pages. Retain public Orders if indexable. Existing empty-blog safeguard and robots consistency check retained. Both crawler groups exclude /ws/. Focused route/head fixtures are part of the existing release contract runner.

## Outstanding
Full Amplify build/export and live sitemap verification of this source change are required. PR CI is no-op, not test evidence. WWW change set remains separate. Do not purge historical Git commits, customer/payment records, notification history, active short links, backups or media without approved exact scope. Public development follows cleanup.

## Follow-up — owner-approved cleanup
- The six retired drafts were subsequently verified absent: 1,424 published posts and 1,424 derived SEO records remain.
- The reviewed retired public storage prefix was purged: 69 object versions and 75 delete markers removed; zero versions remain. The 13 current WhatsApp media objects were verified unchanged.
- Public-only sitemap PR #3291 merged; Amplify #1454 and #1455 succeeded. Live sitemap contained 1,529 unique current public URLs and no tested retired-brand or protected paths. A later bulk blog API request timed out, so do not claim a new full API comparison for that request.
- This change removes the two auxiliary AI discovery exports and their generator/configuration, and consolidates robots.txt into one shared crawler group. Static verification refuses the retired files and still requires all registered pages to exist. Public sitemap, RSS and site search remain in the build. Live removal requires a successful deployment of this revision.
- The historic catalogue identity migration remains separate and pending. Do not change product primary keys, variant IDs or transaction history during website cleanup.
