# Website clean baseline — 14 December 2026

Audited production source 85a3fa47ed78fd0233e2710e37a3b622cee30ebe; Amplify job 1452 succeeded at 05:43 IST. This record is an operational handoff, not an old-URL registry.

## Verified
- Six active Amplify rules; no individual historical page redirects.
- Public revision file and a synthetic missing path returned HTTP 404. Sample retired article returned 404.
- Live sitemap contained 1,529 URLs (1,424 post URLs); no tested retired-brand strings in the sitemap, Home, or llms.txt.
- Current static marketing registration: 37 entries; current page templates: 79, including 27 authenticated workspace templates.
- Search Console domain property, 2025-08-14 through 2026-12-11: 633 page dimension rows, 198 not matched to the current sitemap after trailing-slash normalization, including 158 WWW rows. Those rows include URL variants and are NOT a deletion list. One retired keyword had 2 clicks / 516 impressions historically and zero reported rows in the last 28 days. Historical reporting is not a stored website snapshot and is not a deletion target.
- Six previously approved duplicate blog records were conditionally changed from published to draft in one DynamoDB transaction. Six regenerable derived SEO rows for those drafts were deleted. All six retained replacements were verified published; all six retired single-post API requests returned 404. Original draft text and other records were retained.
- Three catalogue slugs retain historical stable commerce identities. Do not mutate them without a reviewed migration across checkout, catalogue, order history and provider integrations.

## Proposed source cleanup
- Remove stale SEO instructions, invalid search-route schema example and unused retired image-generation category.
- Remove the blog merge alias file and filter after confirming the native published-only API listing. Draft PR: the bulk-list HTTP verification timed out and must be completed before merging.
- Record current route templates in PAGE-INVENTORY.json. Do not carry forward a historical URL registry.

## Outstanding before public-page development
- Review the prepared WWW-to-Home change set (www-home-only-85a3fa47); it has not been executed. The live WWW deep-path test still reaches the same path on apex. Preserve canonical short links and the six Amplify rules.
- Verify the bulk public blog listing, run the full Amplify build for the source PR and recheck the sitemap, RSS, blog search and llms exports.
- Full historical branches, all binary artwork, complete SEO metadata scan and all S3 object versions were not verified. No bulk customer, payment, audit log, or backup deletion is authorized by a website content cleanup.
- Public product pages next; workspace consolidation only afterward.
