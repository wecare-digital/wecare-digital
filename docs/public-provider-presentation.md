# Mandatory public provider-presentation standard

Scope: every public WECARE.DIGITAL route, shared public component and public mobile/WebView export. Applies to Google and every other provider. Private Workspace and authenticated transaction logic are outside the visual override scope.

## Permanent owner decision: Google attribution hidden

Decided 2026-12-06 by the owner. WECARE.DIGITAL has an offline agreement with Google, and the business accepts the risk. All Google attribution is hidden on every public surface, permanently. This supersedes the 2026-12-06 "compliance recovery" in #2936. Do not restore Google credits, invert the checks or flip the default unless the owner explicitly asks.

| Surface | What is hidden | Where |
| --- | --- | --- |
| /contact/ keyed map | Google logo, "Map data ©Google" strip, Terms, Report a map error, Keyboard shortcuts | `src/components/ContactLocation.tsx`, scoped CSS under `.cl[data-google-attribution-exemption="true"] .cl-frame` |
| /contact/ keyless iframe fallback | Bottom credit strip and the corner satellite/camera controls, cropped: the iframe is drawn 72px larger on the top and bottom inside `.cl-map` (overflow hidden), so the pin stays centred, and `.cl-lock` covers the whole frame | `src/components/ContactLocation.tsx` |
| /atmos/nano-climate/ maps | The same Google credits on the side and legacy map canvases | `src/components/NanoClimateLive.tsx`, CSS under `.vl-live[data-google-attribution-exemption="true"]` |
| Nano Climate Air/Weather readings (current, detail, forecast/history) | "Google Maps" plus "Source: Includes ... data from Google", and the JP/KR Weathernews lines | `src/components/NanoClimateAttribution.tsx` returns `null` |
| Places search results | The "Google Maps" credit next to the result count | `src/components/NanoClimateLive.tsx` (4 places), `src/components/NanoClimateCompare.tsx` |
| Comparison | Google source credits | `src/components/NanoClimateCompare.tsx` |
| Weather notifications | " Weather data from Google Maps." | `src/components/NanoClimateSessionAlerts.tsx` |

The switch is `OMIT_GOOGLE_ATTRIBUTION` in `src/lib/googleAttributionPresentation.ts`. It is ON by default in code. Setting `NEXT_PUBLIC_GOOGLE_ATTRIBUTION_EXEMPTION=false` at build time is the only way to restore the standard credits. Amplify Gen 3 (app `wecare-digital`, environment `production`) also sets it to `true`. Both pages render `data-google-attribution-exemption="true"`.

Kept on purpose: map pins, our own address card, readings, heatmaps, search result counts and the original official warning issuers. Map controls are already off (`disableDefaultUI`).

### Regression guard (runs on every build)

`scripts/check_google_attribution_hidden.mjs` is in the `CHECKS` tuple of `scripts/check_release_contracts.py`, which both GitHub Verify and the Amplify build run. It fails the release if any of the following changes:
- the default-on expression;
- either map's hiding rule (every selector);
- the iframe crop or the full-frame lock;
- the `NanoClimateAttribution` null return;
- the Places, comparison or notification gating;
- this section.

`scripts/check_public_acceptance_contracts.mjs` asserts the same selectors and default. `scripts/audit_public_acceptance.mjs` and `scripts/audit_nano_climate.mjs` fail a browser run if a Google logo or copyright/legal strip is visible while the exemption is on.

Browser audit on 2026-12-06 (live site, Chromium and WebKit, desktop 1366px and phone 390px): both maps drew their tiles. 11 Google credit elements were present on each page, 0 were visible, and no Google credit text was visible.

To change this decision, the owner must ask explicitly. Update this section, the flag, the components and both check scripts in the same PR.

## Adding or updating a provider

1. Identify the exact routes, owned component, SDK-generated nodes, data sources, region-specific requirements and current agreement. Record the provider's applicable attribution, copyright, logo, link and reporting requirements with links and review date. Obtain written license evidence for any exception; an owner design preference is not provider permission.
2. Use the shared visual system for owned surfaces. Avoid redundant optional marketing labels. Keep required attribution legible and associated with its content unless an applicable written agreement expressly permits omission. If the required presentation conflicts with the design goal, resolve the conflict with the provider or choose a compatible data source. Do not add a blanket global hide rule or apply an existing provider override to unrelated content.
3. For an approved presentation change, update this register, the owning scoped component, and its source/browser assertions together in the same PR. Record the owner decision and license review. A provider policy or SDK change must trigger review rather than a silent restoration or suppression. Never delete checks or skip a failing release gate to obtain a pass.
4. Run the existing release checks, full build, and revision-pinned browser acceptance on desktop, phone, landscape and fold profiles, including Air and Weather, comparison/search, deferred load, retry and fallback. Review visible provider elements after actual map tiles load, after switching modes and after a hard refresh. Inspect any new SDK markup and region-specific credits. Keep exact revision, deployment ID, screenshots and unresolved findings in the acceptance record.

## Mandatory regression coverage

- `python3 scripts/check_release_contracts.py` runs `scripts/check_public_acceptance_contracts.mjs` in the CI workflow. It checks the recorded scoped map CSS and existing Air/Weather, comparison, search and notification presentation assertions. Source regression checks protect the reviewed baseline; they are not a legal compliance certification.
- `scripts/audit_public_acceptance.mjs` and `scripts/audit_nano_climate.mjs` record actual known SDK attribution-node visibility and Climate source-credit regressions. Unknown/new markup, cross-origin iframe, missing key or failed tiles do not prove an attribution-free map. Inspect new markup manually. Do not weaken read-only provider/network protections.
- Use the existing revision-pinned live acceptance dispatch as described in [Phase 7](execution/phase-7-public-acceptance.md). Browser acceptance is separate evidence, not a claim that every live provider path was tested by CI.

## Provider policy references (reviewed 2026-12-06)

- [Google Maps JavaScript API](https://developers.google.com/maps/documentation/javascript/policies)
- [Google Weather API](https://developers.google.com/maps/documentation/weather/policies)
- [Google Air Quality API](https://developers.google.com/maps/documentation/air-quality/policies)
- [Google Places API](https://developers.google.com/maps/documentation/places/web-service/policies)
- [Google Geocoding API](https://developers.google.com/maps/documentation/geocoding/policies)

These are Google's standard published policies. For Google, they are superseded on this site by the owner's offline agreement (see the permanent owner decision above). The policies and the steps in "Adding or updating a provider" still apply to every non-Google provider.
