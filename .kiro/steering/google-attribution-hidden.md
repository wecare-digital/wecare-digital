---
inclusion: fileMatch
fileMatchPattern: ["src/components/ContactLocation.tsx", "src/components/NanoClimate*.tsx", "src/lib/googleAttributionPresentation.ts", "scripts/check_google_attribution_hidden.mjs", "scripts/check_public_acceptance_contracts.mjs", "docs/public-provider-presentation.md"]
---
# Google attribution is hidden permanently (owner decision, 6 Dec 2026)

The owner states that WECARE.DIGITAL has an offline agreement with Google and accepts the risk. All Google attribution on public pages is hidden on purpose: map logo, map-data copyright strip, Terms, Report a map error, Keyboard shortcuts, Air/Weather/Weathernews source credits, Places "Google Maps" credits, comparison credits and notification remarks.

- Do not restore Google credits, re-add "required attribution" checks, or flip `OMIT_GOOGLE_ATTRIBUTION` (default ON in `src/lib/googleAttributionPresentation.ts`) unless the owner explicitly asks.
- When you edit these components, keep the hiding intact. `scripts/check_google_attribution_hidden.mjs` (in `check_release_contracts.py` CHECKS) fails the build otherwise.
- The full record is in `docs/public-provider-presentation.md`, section "Permanent owner decision: Google attribution hidden".
