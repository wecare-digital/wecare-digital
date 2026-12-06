# Mandatory public provider-presentation standard

Scope: every public WECARE.DIGITAL route, shared public component and public mobile/WebView export. Applies to Google and every other provider. Private Workspace and authenticated transaction logic are outside the visual override scope.

## Owner decision and limits (2026-12-06)

The owner requested an uncluttered provider presentation on Contact and Nano Climate. Record the existing deployed decisions from PRs #2921, #2923 and #2924. Future UI refactors, dependency updates, provider SDK updates and component migrations must not silently change the recorded presentation. Review changes against this register and the relevant provider agreement. This internal design standard does not override copyright, contractual terms, mandatory legal notices or regulatory requirements. No separate license permitting the current Google attribution suppression has been verified; it conflicts with the standard published Google policies and is an outstanding compliance issue, not an approved exception from Google.

| Surface | Recorded presentation | Implementation | Limitation |
| --- | --- | --- | --- |
| /contact/ | Owner-requested JS map branding/credit suppression | ContactLocation.tsx, scoped .cl-frame SDK selectors | Cross-origin fallback iframe is not controlled by host CSS |
| /atmos/nano-climate/ | Same map treatment in Air and Weather, including legacy canvas | VayuLokLive.tsx, scoped side/legacy map canvases | SDK DOM is undocumented and may change |
| Nano Climate current, forecast/history, comparison and search | No separate Google source-credit remarks or search branding | VayuLokLive.tsx and VayuLokCompare.tsx omit credit rows and labels | Google and regional Weathernews attribution obligations remain unresolved |
| Nano Climate session notifications | No duplicate Google provider suffix | VayuLokSessionAlerts.tsx | Preserve original official warning issuer/publisher names |

Do not change map controls, pins, readiness/retry, scientific readings, heatmaps, search counts, official warning issuers, legal links outside the reviewed map treatment, third-party rights information elsewhere, or provider credentials/billing as part of presentation work. Keep the existing VayuLokAttribution component available for a compliant implementation; do not erase source provenance or alter API payloads.

## Adding or updating a provider

1. Identify the exact routes, owned component, SDK-generated nodes, data sources, region-specific requirements and current agreement. Record the provider's applicable attribution, copyright, logo, link and reporting requirements with links and review date. Obtain written license evidence for any exception; an owner design preference is not provider permission.
2. Use the shared visual system for owned surfaces. Avoid redundant optional marketing labels. Keep required attribution legible and associated with its content unless an applicable written agreement expressly permits omission. If the required presentation conflicts with the design goal, resolve the conflict with the provider or choose a compatible data source. Do not add a blanket global hide rule or apply an existing provider override to unrelated content.
3. For an approved presentation change, update this register, the owning scoped component, and its source/browser assertions together in the same PR. Record the owner decision and license review. A provider policy or SDK change must trigger review rather than a silent restoration or suppression. Never delete checks or skip a failing release gate to obtain a pass.
4. Run the existing release checks, full build, and revision-pinned browser acceptance on desktop, phone, landscape and fold profiles, including Air and Weather, comparison/search, deferred load, retry and fallback. Review visible provider elements after actual map tiles load, after switching modes and after a hard refresh. Inspect any new SDK markup and region-specific credits. Keep exact revision, deployment ID, screenshots and unresolved findings in the acceptance record.

## Mandatory regression coverage

- `python3 scripts/check_release_contracts.py` runs `scripts/check_public_acceptance_contracts.mjs` in the Public release verification workflow. It checks the recorded scoped map CSS and existing Air/Weather, comparison, search and notification presentation assertions. Source regression checks protect the reviewed baseline; they are not a legal compliance certification.
- `scripts/audit_public_acceptance.mjs` and `scripts/audit_nano_climate.mjs` record actual known SDK attribution-node visibility and Climate source-credit regressions. Unknown/new markup, cross-origin iframe, missing key or failed tiles do not prove an attribution-free map. Inspect new markup manually. Do not weaken read-only provider/network protections.
- Use the existing revision-pinned live acceptance dispatch as described in [Phase 7](execution/phase-7-public-acceptance.md). Browser acceptance is separate evidence, not a claim that every live provider path was tested by CI.

## Provider policy references (reviewed 2026-12-06)

- [Google Maps JavaScript API](https://developers.google.com/maps/documentation/javascript/policies)
- [Google Weather API](https://developers.google.com/maps/documentation/weather/policies)
- [Google Air Quality API](https://developers.google.com/maps/documentation/air-quality/policies)
- [Google Places API](https://developers.google.com/maps/documentation/places/web-service/policies)
- [Google Geocoding API](https://developers.google.com/maps/documentation/geocoding/policies)

Google's standard policies require visible provider attribution and additional regional weather credits for Japan and South Korea. The current presentation decisions need an applicable written exception or a compliant alternative provider to resolve the conflict. Do not describe a passing CSS regression check as permission to suppress required attribution.
