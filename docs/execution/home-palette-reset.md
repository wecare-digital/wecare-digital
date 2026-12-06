# Home-derived palette reset — staged implementation

Owner direction: no new brand colours, no forest-green or grey general-interface palette; reuse the existing Home identity. Keep the Home typography, layout, bright lime CTA and existing subject-specific hero accents. This is a colour-role migration, not a redesign of the geometry.

| Role | Existing Home value |
| --- | --- |
| Page, cards, secondary surfaces | #ffffff |
| Shared ink, navigation, icon and button labels | #1a1a1a (existing --text) |
| Headings and body | existing rgba(0,0,0,.95) and rgba(0,0,0,.898) |
| Primary/selected action fill | #d1f470 |
| Ordinary field surface | rgba(209,244,112,.22) |
| Hover surface | #f2f9de |
| Lime action hover | #c5e866 |

Keep the old public-brand-green custom property name temporarily as a compatibility alias for the existing black ink. Preserve named semantic message/delivery states, real scientific AQI/UV/weather/map colours, provider-owned surfaces and brand/category illustrations. No replacement colour is introduced. Existing semantic errors and warnings remain explicit, not lime success states.

## Stage 1 (this draft)

Align the CSS root roles and TS mirrors; update legacy global role declarations that override the root. Normal public error panels use white rather than the former grey-tinted shared control surface, while retaining the existing alert text, icon, ink and semantics. Preserve Home's action geometry, native controls and current focus indications until the replacement focus design is tested.

The earlier checksum-verified acceptance export (9d9d7962258960810b8542dd61c7391a835dd53e) was used for an offline computed-style experiment. Baseline 2/11 proposed role checks passed; applying the eight role replacements in the exported CSS yielded 11/11 in each public and Workspace stylesheet fixture. This is a prototype using a real earlier export, not the full candidate build. The added release contract checks actual committed root roles and TS parity.

## Remaining before the reset can be released

- Inventory and replace direct #1a3a2a / #0f2a1d literals, RGBA equivalents, encoded SVG colours, old grey UI backgrounds and local overrides in both public and Workspace components. Preserve functional data colours; review every occurrence rather than globally replacing scientific or provider colours.
- Make ordinary fields borderless in all states, including keyboard focus. Use the existing Home lime surfaces and an unmistakable existing black/white focus indicator outside the field outline (for example a label marker). Lime fill alone is insufficient. Preserve forced-colors system indicators, keyboard interaction, validation and native date/file/select affordances.
- Update real browser assertions for the intended new colours and visible focus treatment (not merely remove assertions). Check Home, authentication, checkout, search, all shared controls and Workspace/WS, plus existing responsive/RTL/reduced-motion/forced-colors checks. Rebuild and compare the exact candidate revision before making the PR eligible for merge.

This is deliberately a draft; the full reset and borderless focus are not yet implemented or accepted. Do not ship a partially migrated palette as complete.
