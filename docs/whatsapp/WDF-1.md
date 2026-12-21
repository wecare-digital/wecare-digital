# WDF-1 Flight acceptance

## 21 December 2026 · replacement asset cutover prepared

Meta published `1-WA-WD-Flight` (`1829483885020943`) and deprecated `1701410018383986`. The new asset is the WDF-1 product's intended canonical Flow; see [guarded cutover](FLIGHT-CUTOVER-2026-12-21.md). AWS registry staging was owner-approved and verified by consistent read-back: replacement PUBLISHED, old DEPRECATED, Flight trigger disabled pending release. Endpoint health passed in Meta; complete JSON comparison and deployment acceptance remain pending. Keep all historic IDs and submissions unchanged; do not send the deprecated asset. WDF-2 remains paused.

## 21 December 2026 · Fare alert removal

[PR 3904](https://github.com/wecare-digital/wecare-digital/pull/3904) merged as `a17cf9c5a`. Amplify 1837 and CodeBuild 729 succeeded. Live browser checks at 390 and 1440 px found no alert form, signup copy or alert requests. WhatsApp sharing remained available. [PR 3905](https://github.com/wecare-digital/wecare-digital/pull/3905) was closed without merging. Preserve privacy disclosures and existing unsubscribe handling. This website verification does not close handset or latency acceptance.

## 21 December 2026 · Airport lookup release

**Handset acceptance remains open. Keep WDF-2 paused.** [PR 3900](https://github.com/wecare-digital/wecare-digital/pull/3900) merged as 5d5b66a15. Amplify 1833 and CodeBuild 725 succeeded. Live inbound WhatsApp 314 and business API 532 matched the merged journey, response and description modules. Travel flights stayed on version 24. No Meta asset or keyword change.

- Before release, the itinerary exchange took 2,226 ms. Two concurrent airport Lambda invocations both started cold, with upstream calls of 707 and 722 ms. The last observed Meta latency activation had a p90 of 1,695 ms across six requests against a 1,000 ms threshold. Verify recovery with a later Meta event and fresh handset timings. A quiet CloudWatch alarm alone does not establish recovery.
- The cache holds successful public airport choices for known locations and codes for up to 24 hours. It uses a hashed key and checks expiry on read. An uncached location still requires the original provider lookup. The owner-only local replay against live data went from two remote airport calls to zero on repeat and returned distinct pages. This is separate from production handset evidence.
- The live flight Lambda received 20 requests under one synthetic test IP in one minute. Ten returned 200, ten returned 429 with Retry-After and an independent synthetic IP returned 200. Browser tests checked the friendly error separately. No proxy or flight limit changes.
- Live website checks returned 26 one-way, 11 return and 17 multi-city offers across 390 and 1440 px with no horizontal overflow. Counts are observations only. Browser fixtures covered no service, the booking window, keyboard search and throttling. Privacy-safe click logging, share tokens, alert confirmation and unsubscribe passed offline contracts. No live email was sent. Existing website Activities returned ten options each for Paris, France and Ubud, Indonesia using coded and uncoded city lookup respectively.
- A fresh WDF-1 launch was delivered to the approved owner handset. Require a new submission with visible direction and date confirmation, results and a More options tap within 15 minutes, followed by a distinct second page. Record the actual observation separately from API and delivery receipts. Never store customer text or test identities here.

### Release check and rollback

Run `python scripts/check_wdf1_airport_limits.py` with read access before changing either Lambda or its configuration and after publishing. The check compares live and staged travel settings with the cache contract. Both must use the same TTL counter table and the same 24 airport lookups per minute per sender. This is a manual check. Configuration changes are not automatically synchronised. The fare search cap is separate.

Respect the release lock. If the current versions still match this release, revert PR 3900 through the reviewed release path or restore business API alias 531 and inbound alias 313 with the approved rollback. Leave the standalone flight alias unchanged. Cache rows expire automatically. Verify the restored packages and owner-only path. Do not roll back unrelated later releases.

## Historical evidence · 20 December 2026

[Flight fare changes in PR 3872](https://github.com/wecare-digital/wecare-digital/pull/3872) merged as efd4b95f15b7b69c6c5640089b7a01e7b045daa4. Amplify 1811 and CodeBuild 705 succeeded. Published Flow 1701410018383986 and its FLIGHT route were unchanged.

## Release and acceptance status

Deployed and verified at the API and web layers. **Handset acceptance remains open.** Meta reported sent and delivered for the single authorised test launch at 16:32 UTC. A delivery receipt does not confirm form completion or chat rendering. Check a new submission, airport and date prefill, passenger counts, received results and More options on the authorised handset before closing.

Live package comparisons matched flight version 23, inbound WhatsApp 312 and WhatsApp business API 530. The flight alias was updated after the release lock cleared. The live API replay used the approved test identity and the same two edit paths. It returned four pages with reconciled adult, child and lap infant amounts and an explicit 15 kg checked allowance on the lowest fare. The supplier omitted refund rules for that fare. No refund promise was shown. No additional Flow or keyword was enabled.

## Evidence

- The Python core suite passed 464 tests with one skipped. The six flight JavaScript checks and two travel contract scripts passed. Required GitHub checks passed.
- The captured round-trip sample contained 20 quotes. Grouping before truncation yielded 12 options. The cheapest price is kept for each combination of seller, currency, ordered flight details, cabin and displayed terms. Distinct fare codes may be grouped when these details match. This does not certify that undisclosed conditions are identical.
- Chromium loaded the deployed flight page at 390 × 920 and 1440 × 920 CSS pixels. Intercepted data covered a return, one-way and multi-city journey, keyboard submission from a focused Search button, no results, HTTP 429 and a booking-window response for a date 13 months ahead. Both layouts passed horizontal overflow checks. The refund fee was simulated. These checks do not establish native device behaviour or a provider-side rate-limit burst.
- An owner-only backend replay used the published screen contract, city lookup and a captured fare fixture. It recognised the spelling variant, preserved the itinerary and passenger counts through both edit paths, confirmed the search and traversed four result pages. No customer records, phone numbers or tokens are included here.

## Display boundaries

Show checked baggage when one consistent allowance covers every flight in the direction. Omit partial or conflicting allowances. Only describe pre-departure refunds with explicit reliable conditions. A quoted maximum fee applies per passenger. Missing rules do not establish refundability. Long WhatsApp options may omit terms to preserve flight times and totals within the message limit. No payment or checkout logic changed.

## Historical rollback for PR 3872

Respect the release lock and verify the current revision and subsequent changes first. Restore the previous flight alias target 22 only if the live version still matches this release. Revert PR 3872 through the normal reviewed release path to undo the website and shared WhatsApp changes. Previous website build 1810 and WhatsApp versions 311 (inbound) and 529 (business API) are historical reference points. Avoid overwriting unrelated later releases. Recheck the alias targets, API response, website and chat with the owner after rollback.
