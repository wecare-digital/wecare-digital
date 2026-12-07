# Intelligent search refinement implementation plan

> Execute through the existing verified GitHub/Amplify release workflow. No new paid search services.

**Goal:** Improve relevance, intent recognition, results grouping, match emphasis, homepage typography and search focus without replacing #3032's approved menu.

**Architecture:** Keep the public navigation graph, static content index, existing authorized data sources, and shared controls. Use two-pass lexical ranking: strict matches first, bounded typo fallback only when none exist; curated menu-only intent rules resolve existing labels, not new destinations. Group menu results by source family, promote exact matches, and highlight literal Unicode words using React text nodes. Apply a tonal public search focus and a contrasting keyboard-only inner indicator; retain forced-colour focus and the lime microphone.

**Global constraints:** No new dependencies or AWS resources. Preserve distinct customer actions that share an Orders URL, authentication, original SVGs, translations, card layout, sticky search header, divider, native scroll and 44px hit targets.

## Tasks
- [ ] Add provider-free regression tests for ranking, typo fallback, Hindi/Bengali, bounded intent, groups and safe literal highlights; run them before and after changes.
- [ ] Wire the existing menu, blog, post, Shop and product blog search consumers to the new ranking/highlighting helpers; keep existing browsing and route handlers.
- [ ] Update shared public search surface and Inter homepage typography; keyboard focus uses a visible inner underline instead of a dark outer ring; retain system focus in forced colours.
- [ ] Align the affected browser/source contracts with the revised visual specification and retain behaviour assertions; run full release checks and browser acceptance before production release.

## Review focus
- Ambiguous order versus shipment requests; missing destination must not be invented.
- Distinct actions with shared route must not be collapsed.
- No fuzzy-only distractions when strict results are available; typo fallback still finds genuine records.
- Literal highlighting preserves Unicode, spacing and plain text.
- Keyboard and forced-colour focus, extreme viewport widths and translated labels remain usable.

## Execution constraints
Local checkout cannot reach GitHub DNS. Focused tests can run on an isolated extracted TypeScript module; full repository build and browser acceptance must run against the exact GitHub revision. Do not claim full sitewide/workspace coverage without evidence.
