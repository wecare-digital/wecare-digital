# Public presentation foundation — Phase 2

Approved reference: shared public card, action, typography, spacing and state design. This builds on [Phase 1](public-control-foundation.md), the existing tokens and public interactions. No second design framework.

| Role | Standard |
| --- | --- |
| Brand | Forest #1a3a2a, lime #d1f470 |
| Ordinary card / secondary surface | #f3f5f0; hairline #e5e8dd, no decorative lift or shadow |
| Weather surface | #edf5fc; retain weather-specific variants |
| Control / dropdown / standard card / feature | 6 / 8 / 16 / 20 px |
| Public type | Existing responsive Home hero, section 28–40, card 22, body 20, support 16, meta 14; retain deliberate compact and mobile variants |
| Numeric readings | Tabular figures; main air reading 36–64; temperature/clock and compact readings keep their own size roles |
| Spacing | Use existing 4px-based tokens, public card padding 24/20/12 for desktop/mobile/extreme reflow |
| Primary browse actions | Lime/dark green, 6px radius, no hover lift, visible focus; native links remain links |
| Public empty/loading/error panels | Explicit data-public-state, optional compact density; existing messages, live regions, retry actions and min-height reservations remain owned by callers |

Adopters: Blog/News listing via BlogIndexView, Shop, product perspectives, public browse buttons, RSS, Nano Climate main/current/context/measurement/utility/forecast/history/compare cards and Climate Clock, shared inline notice geometry. Retain editorial accent spines, the Home hero/dock, intentional climate clock illustration, heatmap and Phase 1 progress/picker controls. Selection lime is not a severity color; AQI/UV calculations, colors, missing-data handling and provider attribution are unchanged. No changes to requests, provider credentials, billing, quotas, routing, authentication flows or staff surfaces. Existing checkout/receipt card consumers inherit the shared radius and padding; verify them as part of regression QA.

## Review before merge

- Run the source release contract and existing Nano Climate presentation checks.
- Run typecheck/full production build.
- Compare Home, Blog/News, Shop, product pages, Nano Climate and checkout on desktop and mobile, including 160–340px reflow, translated labels and RTL.
- Test real search, pagination, forecasts, heatmap, retries, keyboard focus, disabled controls, forced colors and reduced motion. Check neutral/lime contrast; visible numerical values must remain readable.
- Source assertions are not proof of browser rendering or complete accessibility. Keep as draft until reviewed; no production deployment requested by this PR.

## Status palette (owner-approved)

No red or amber paint for general errors, warnings, pending/delayed or unavailable states. Use a neutral surface (#f3f5f0), charcoal error ink (#374151), muted green-grey warning ink (#52635a), and explicit state wording/icons. Keep lime for selection/actions/success and retain accessible focus and persistent error/warning feedback. Informational/processing notifications are neutral; successful notifications retain the established lime treatment. Preserve existing Home/category identity, provider attribution, scientific AQI/UV/weather-risk scales, and their severity semantics. This is a presentation-only rule, not a change to freshness thresholds, request behavior, or data.
