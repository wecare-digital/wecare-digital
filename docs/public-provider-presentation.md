# Mandatory public provider-presentation standard

Scope: every public WECARE.DIGITAL route, shared public component and public mobile/WebView export. Applies to Google and every other provider. Private Workspace and authenticated transaction logic are outside the visual override scope.

## Owner decision and limits (2026-12-06)

The earlier uncluttered treatment in #2921, #2923 and #2924 suppressed provider-owned attribution and source remarks. No written licensing exception was verified. In the requested compliance recovery, retain the existing map controls and owned UI but remove attribution suppression and restore required visible credits. This is a presentation correction, not a certification of the applicable commercial agreement or the full provider integration.

| Surface | Required presentation |
| --- | --- |
| /contact/ | SDK-provided logo, copyright, terms and reporting controls remain visible and unobscured; fallback frame remains provider-owned |
| /atmos/nano-climate/ | SDK attribution visible on side and legacy map canvases; no styling aimed at provider attribution nodes |
| Nano Climate current, detail, forecast/history and comparison | Restore the existing provider-credit component near actual readings; retain regional credits and original warning issuers |
| Places search | Retain result counts and legible Google Maps attribution when provider predictions are present |
| Weather notifications | Original official warning issuer and provider source remark remain present |

Preserve map controls, pins, readiness/retry, scientific readings, heatmaps, search counts, all warning issuers, provider credentials and billing. Do not change any provider network or product behavior merely to pass the attribution check. The historical decision is superseded only for required attribution.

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

Google's standard policies require visible provider attribution and additional regional weather credits for Japan and South Korea. The previous suppression is being corrected through the normal release process. Actual pinned-revision browser evidence and review of the applicable provider agreement are still required. Any future omission requires a verified written exception or a different provider whose terms permit it.

## Proposed Google-only exception capability (review required)

The requester states that WECARE.DIGITAL has a special Google licence. No written agreement or its scope has been independently verified. This proposed implementation keeps standard attribution as the default. `NEXT_PUBLIC_GOOGLE_ATTRIBUTION_EXEMPTION=true` is a build-time opt-in, limited to Contact and Nano Climate Google logos and Google-only source remarks (Air, Weather, Places, comparison and session notifications). Do not enable it in Amplify or promote the exempt presentation until the applicable written agreement is verified and recorded. It deliberately retains map-data copyright, Terms, reporting links, third-party regional Weathernews credits, original warning issuers and the cross-origin fallback; those are not assumed covered by a Google-only exception. Use exact revision-pinned source and browser checks for both settings. Unknown SDK markup and the fallback cannot be certified logo-free. A change to this presentation decision requires an explicit reviewed PR, not a silent CSS restoration or blanket policy bypass.
