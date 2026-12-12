# V14 Unified Contextual Control Shelf

Status: Option 4 approved by owner for production release; release checks and deployed browser acceptance must still be recorded.

## Decision
Reuse V4/V5 labelled tonal search, V6 control geometry, V7 contextual feedback, V8 Tabs accessibility, the five-slot Shop palette, the native shelf controller, and the original Stay Connected dock. Idle tabs share the search surface. The top label describes purpose (e.g. Measure or Research); the main text is the tool name. Labels and round glyphs retain their stable colour slot; selected tabs take the assigned tint and underline. Supporting descriptions are retained in feature search and panel context, not long navigation buttons. No new palette or independent page skin.

## Scope
- Activities and MatterCount use PublicControlShelf, not page-specific grids.
- Local feature search ranks names, descriptions, identifiers and curated synonyms. It does not send a provider query or index private documents. Existing travel composer and MatterCount private workflows remain separate.
- Search remains first; it is sticky at wide container sizes and scrolls naturally at narrow sizes. The existing progress slider appears on real overflow. Keyboard selection and deep links reveal the active tab without scrolling the document.
- Keep the global PublicShare dock. Only allowlisted public tool/mode identifiers may appear in shared links; discard every other query parameter and fragment.
- The EquityLens concept is a provider-free specimen in the master design reference. No new public product route, prices, data feeds, claims or regulatory assumptions are published.

## Acceptance (not yet browser-verified)
- Validate 280/320/390/768/1280px, folded viewports, 200% zoom, LTR/RTL, long translated labels, keyboard Home/End/arrows/Tab and forced colours.
- Search by carbon, supply chain, airport pickup and typo; confirm no API/provider call; clear and select search results. Voice permission, unavailable and error states retain existing V5 behavior. Gallery must never start speech recognition.
- Verify the search stays first on initial load, the rail alone scrolls, slider reflects actual travel, and the active tab is visible after selection and history navigation.
- MatterCount report, case handoff, privacy reset, export and print remain functional. Activities tab changes do not submit or purchase travel.
- Share selected tool/mode via copy, native share and WhatsApp; never include private IDs, typed queries or fragments. Check non-product share behavior and unchanged dock geometry.
- Run provider-free release contracts, typecheck, and the existing browser/design gallery acceptance. Use the existing CI-gated release workflow; record actual production revision and browser acceptance separately.
