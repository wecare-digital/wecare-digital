# Design tokens

Canonical source: [src/styles/tokens.css](../../../../src/styles/tokens.css) (CSS custom properties). The TypeScript view in [src/lib/design-tokens.ts](../../../../src/lib/design-tokens.ts) is generated from it into `src/lib/design-tokens.generated.ts` by `node scripts/generate_design_tokens.mjs`; `scripts/check_design_token_source.mjs` fails CI when the generated file is stale. Change a value in `tokens.css`, regenerate, commit both. Overlay layers (`--z-menu`, `--z-menu-scrim`, `--z-overlay-popover`), safe-area insets (`--safe-*`) and motion (`--motion-duration-*`, `--transition-*`, which collapse under `prefers-reduced-motion`) live there too. The values below were copied from those files; if they differ, the files win and this page needs updating.

Use `var(--token)` in CSS and the TS exports only where a CSS variable is impractical. Do not add hex values to components. Owner direction (19 December 2026): no dark-filled UI surfaces. Use forest green as ink for text/icons/focus, white for base surfaces and existing lime/tonal lime for actions and selection. Preserve accessible semantic states and system forced colors. Audit special-purpose provider previews and other remaining consumers separately.

## Brand and surface colours

| CSS token | TS export | Value |
| --- | --- | --- |
| `--text` | `colors.text`, `colors.primary` | `#1a3a2a` (forest ink) |
| `--text-secondary`, `--text-muted` | `colors.textSecondary`, `colors.textMuted` | `#52635a` |
| `--text-light` | `colors.textLight` | `#9ca3af` |
| `--lime` | `colors.lime` | `#d1f470` |
| `--lime-hover` | `colors.limeHover` | `#c5e866` |
| `--bg`, `--surface` | `colors.bg`, `colors.surface` | `#ffffff` |
| `--public-hover-surface` (`--bg-hover`) | `colors.bgHover` | `#f2f9de` |
| `--border` | `colors.border` | `#e5e7eb` |
| `--border-dark` | `colors.borderDark` | `#d1d5db` |
| `--border-light` | `colors.borderLight` | `#f0f0f0` |

## Semantic colours

The UI uses no red. Failure is charcoal, success is forest green, and warning is neutral. Do not encode state by colour alone; keep the text or icon.

| CSS token | Value |
| --- | --- |
| `--danger` | `#374151` (TS `colors.danger`; `dangerHover` `#1f2937`) |
| `--danger-light` | `#f5f5f5` |
| `--warning` | `#52635a` |
| `--warning-light` | `#f3f5f0` |
| `--info` | `#1d4ed8` |
| `--info-light` | `#eff6ff` |

## Grey ramp

`--color-grey-50` `#fafafa`, `100` `#f5f5f5`, `200` `#e5e7eb`, `300` `#d1d5db`, `400` `#9ca3af`, `500` `#6b7280`, `600` `rgba(0, 0, 0, 0.54)`, `700` `#374151`, `800` `#1f2937`, `900` `rgba(0, 0, 0, 0.95)`.

## Status colours (TS `status`)

| State | fg | bg | solid |
| --- | --- | --- | --- |
| sent | `#1d4ed8` | `#eff6ff` | `#3b82f6` |
| delivered | `#0f766e` | `#f0fdfa` | `#14b8a6` |
| read | `#15803d` | `#f0fdf4` | `#22c55e` |
| pending | `#52635a` | `#f3f5f0` | `#6b7280` |
| queued | `#6b7280` | `#f9fafb` | `#9ca3af` |
| failed | `#1f2937` | `#f5f5f5` | `#52635a` |

## Typography

| Token | Value |
| --- | --- |
| `--font-sans` | `'Inter', ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` |
| `--font-mono` | `'SF Mono', Monaco, Consolas, monospace` |
| `--text-xs` / `sm` / `md` / `base` | 12px / 13px / 14px / 16px |
| TS `fontSize` | xs 12, sm 13, md 14, base 16, lg 16, xl 18, 2xl 21, 3xl 24, h1 32, h2 26, h3 21, h4 18 |
| TS `fontWeight` | normal 400, medium 500, semibold 600, bold 700 |
| TS `lineHeight` | tight 1.15, normal 1.5, relaxed 1.6 |

Public scale roles: hero `clamp(36px, 4.3vw, 60px)`, section `clamp(28px, 3.2vw, 40px)`, body 20px, card 22px, supporting 16px, data 17px, meta 14px. Phone deltas: hero 40px, section 32px, card 24px, CTA 18px. Enlarged-text roles: body 22px, form 18px, CTA 18px (the value Home renders; V6 actions and the public token agree).

Connected values consume `--public-form-value-size`: desktop 20px, approved phone/coarse-pointer/foldable role 18px. Tonal labels retain 15px. CSS base sizes, weights, line heights, families, spacing and radii are checked against the TypeScript mirror; mobile overrides are deliberate.

## Spacing, radius, shadow

| Scale | Values |
| --- | --- |
| `--space-1` to `--space-12` | 4, 8, 12, 16, 20, 24, 32, 40, 48 px (steps 1, 2, 3, 4, 5, 6, 8, 10, 12) |
| `--radius-sm` / `md` / `lg` / `xl` / `2xl` | 6 / 8 / 12 / 14 / 16 px |
| `--radius-btn` | 13px (canonical action radius) |
| `--legacy-action-radius` | 999px where inner-ux.css is loaded; compatibility only, pending authenticated consumer acceptance |
| `--radius-full` | 9999px |
| `--shadow-sm` | `0 1px 2px rgba(0, 0, 0, 0.04)` |
| `--shadow-md` | `0 2px 8px rgba(0, 0, 0, 0.06)` |
| `--shadow-lg` | `0 4px 12px rgba(0, 0, 0, 0.08)` |
| `--shadow-xl` | `0 8px 24px rgba(0, 0, 0, 0.12)` |
| TS `shadow.focus` | `0 0 0 3px rgba(209,244,112,0.45)` |

## Motion

`--ease-out` and TS `motion.easeOut`: `cubic-bezier(0.16, 1, 0.3, 1)`. `--ease-in-out`: `cubic-bezier(0.4, 0, 0.2, 1)`. TS durations: fast `0.1s ease`, normal `0.15s ease`, slow `0.25s cubic-bezier(0.16, 1, 0.3, 1)`.

## Layers

`--z-dropdown` 1000, `--z-sticky` 1100, `--z-header` 1200, `--z-drawer` 1300, `--z-modal-backdrop` 1400, `--z-modal` 1410, `--z-popover` 1500, `--z-toast` 1600, `--z-tooltip` 1700. TS `zIndex.overlayPopover` is 10001 for a Popover inside the Confirm dialog (see the comment in design-tokens.ts).

## Layout and breakpoints

| Token | Value |
| --- | --- |
| `--tap-min`, TS `layout.tapTarget` | 44px |
| `--public-content-max`, TS `layout.maxWidth` | 1300px |
| TS `layout.maxWidthWide` / `sidebarWidth` / `headerHeight` | 1400 / 240 / 60 px |
| `--public-reading-max` | 700px |
| `--public-page-gutter` / `--public-mobile-page-gutter` | 24px / 16px |
| `--public-section-gap` / `--public-mobile-section-gap` | 96px / 64px |
| TS `breakpoints` | sm 480, md 768, lg 1024, xl 1280 px |

## Action and control roles

| Token | Value |
| --- | --- |
| `--public-cta-height` | 54px |
| `--public-cta-radius` | 13px |
| `--public-cta-font-size` | 17px (mobile 18px) |
| `--public-action-secondary-fill` | `#f3f9e0` (ordinary V6 secondary) |
| `--public-action-primary-glyph-fill` | `#e8f5bd` (primary action circle) |
| `--public-policy-surface` | Alias of `--public-action-primary-glyph-fill` (`#e8f5bd`); PolicyDetails reverses Checkout's resting fill and circle only |
| `--public-action-processing-fill` | `#ebf5d2` (existing secondary hover) |
| `--public-focus-ring` | 3px |
| `--public-form-control-height` | 54px |
| `--public-search-height` / `--public-search-compact-height` | 52px / 46px |
| `--public-choice-height` | 44px |
| `--public-switch-off` | `#e0e5db` |
| `--public-control-boundary` | `#6f8440` |
| `--public-control-focus` | `#637b39` |
| `--public-progress-height` | 8px |
| `--public-card-radius` / `--public-feature-radius` | 16px / 20px |
| `--public-card-hairline` | `#e5e8dd` |

Toast tokens (`--wc-toast-*`) belong to the V7 feedback work in PR #3102 and are not described here.

V6: labeled actions 54px high (sm 44px, lg 58px), icon targets at least 44px (44/52 for sm/lg), type 17px desktop and 18px at 1024px and below or on coarse pointers.
