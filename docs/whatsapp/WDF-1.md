# WDF-1 Flight acceptance · 20 December 2026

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

## Rollback

Respect the release lock and verify the current revision and subsequent changes first. Restore the previous flight alias target 22 only if the live version still matches this release. Revert PR 3872 through the normal reviewed release path to undo the website and shared WhatsApp changes. Previous website build 1810 and WhatsApp versions 311 (inbound) and 529 (business API) are historical reference points. Avoid overwriting unrelated later releases. Recheck the alias targets, API response, website and chat with the owner after rollback.
