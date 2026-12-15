/**
 * Design Tokens — WECARE.DIGITAL (TypeScript view of the canonical token source)
 *
 * src/styles/tokens.css is the ONE canonical source. Every value that exists there (colours,
 * type, space, radius, shadow, motion, z-index, layout) is generated into
 * ./design-tokens.generated.ts by scripts/generate_design_tokens.mjs, and this file re-exports
 * it. Do not type a value here that exists in tokens.css; scripts/check_design_token_source.mjs
 * fails CI on a stale generated file or a hand-copied value.
 * Use these in inline styles / JS where CSS variables are awkward, instead of
 * hardcoding hex values per file. For CSS, prefer the var(--token) equivalents.
 *
 * Theme: Home lime (#d1f470) and forest ink (#1a3a2a) on white. Minimal, high
 * contrast, professional. WCAG 2.1 AA targeted.
 */

import {
    colorsTokens, fontSizeTokens, spaceTokens, radiusTokens, shadowTokens, motionTokens, zIndexTokens, layoutTokens,
} from './design-tokens.generated.ts';
/* ── Color palette ─────────────────────────────────────────────────────── */
export const colors = colorsTokens;
/**
 * Status colors for message/delivery/job states. Distinct hues so users can
 * tell states apart at a glance (the brand greens alone can't convey this).
 * Each has a foreground (fg), background (bg), and solid (dot/border) value.
 */
export const status = {
    sent: { fg: '#1d4ed8', bg: '#eff6ff', solid: '#3b82f6' }, // blue
    delivered: { fg: '#0f766e', bg: '#f0fdfa', solid: '#14b8a6' }, // teal
    read: { fg: '#15803d', bg: '#f0fdf4', solid: '#22c55e' }, // green
    pending: { fg: '#52635a', bg: '#f3f5f0', solid: '#6b7280' }, // neutral, with explicit label
    queued: { fg: '#6b7280', bg: '#f9fafb', solid: '#9ca3af' }, // grey
    failed: { fg: '#1f2937', bg: '#f5f5f5', solid: '#52635a' }, // charcoal
} as const;

/* ── Typography ────────────────────────────────────────────────────────── */
export const font = {
    sans: "'Inter', ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    mono: "'SF Mono', Monaco, Consolas, monospace",
} as const;

export const fontSize = fontSizeTokens;
export const fontWeight = { normal: 400, medium: 500, semibold: 600, bold: 700 } as const;

export const lineHeight = { tight: 1.15, normal: 1.5, relaxed: 1.6 } as const;

/* ── Spacing (4px base scale) ──────────────────────────────────────────── */
export const space = spaceTokens;
/* ── Radius ────────────────────────────────────────────────────────────── */
export const radius = radiusTokens;
/* ── Elevation / shadows ───────────────────────────────────────────────── */
export const shadow = shadowTokens;
/* ── Motion ────────────────────────────────────────────────────────────── */
export const motion = motionTokens;
/* ── Z-index scale ─────────────────────────────────────────────────────── */
/**
 * `base` is a TS-only anchor. Everything else is generated from the --z-* tokens.
 * overlayPopover (--z-overlay-popover) is the one entry whose number comes from the app rather than
 * the 1000-1700 scale. Its derivation:
 *
 * A Popover rendered INSIDE the Confirm dialog, and the only entry in this scale whose
 * number comes from the app rather than from the scale.
 *
 * BRACKETED BY TWO MEASURED NUMBERS. Below it: ConfirmContext's backdrop, inline
 * `zIndex: 10000` (design 5.1 cites ConfirmContext.tsx:89; measured on this tree it is
 * ConfirmContext.tsx:215), whose dialog card is a non-positioned child - so 10001 paints
 * above the card. Above it: the toast band at 10002 (Layout.css:1718, inner-ux.css:776),
 * which correctly still wins, because a toast must be readable over an open menu.
 *
 * `popover: 1500` cannot serve this case and `dropdown: 1000` cannot serve the ordinary
 * one: 1000 TIES with the mobile sidebar (Layout.css `.sidebar` at <=768px) and would
 * resolve on DOM order. The rest of this scale is aspirational - the app's real overlay
 * band is 9998-10002 - and reconciling it is a separate task, not a prerequisite for a
 * dropdown.
 *
 * TWO CALL SITES PASS IT, and both are controls that did not work without it: the Brand
 * Select in pay/flow's invoice-edit modal and the expiry DateField in link's create/edit
 * modal. Both modals are `position: fixed; inset: 0` overlays at `z-index: 9999`
 * (inner-ux.css `.pf-modal-overlay`, the former Links modal overlay) with no
 * stacking context between them and the root, so a Popover portalled to document.body at
 * 1500 painted UNDER the veil - clickable-through in the first case, invisible in the
 * second. src/test/OverlayPopoverLayer.test.ts resolves every layered control against
 * this scale and fails any that needs this entry without passing it.
 */
export const zIndex = { base: 0, ...zIndexTokens } as const;
/* ── Layout ────────────────────────────────────────────────────────────── */
export const layout = layoutTokens;
/* ── Breakpoints (px) ──────────────────────────────────────────────────── */
export const breakpoints = { sm: 480, md: 768, lg: 1024, xl: 1280 } as const;
const mq = {
    sm: `@media (max-width: ${breakpoints.sm}px)`,
    md: `@media (max-width: ${breakpoints.md}px)`,
    lg: `@media (max-width: ${breakpoints.lg}px)`,
} as const;

/**
 * Back-compat alias for the inline `C` object historically used in pages like
 * design-reference.tsx. Prefer importing `colors` directly in new code.
 */
export const C = {
    primary: colors.primary,
    primaryHover: colors.primaryHover,
    lime: colors.lime,
    limeHover: colors.limeHover,
    white: colors.white,
    bg2: colors.bgSecondary,
    bgHover: colors.bgHover,
    text: colors.text,
    text2: colors.textSecondary,
    textMuted: colors.textLight,
    border: colors.border,
    borderDark: colors.borderDark,
    danger: colors.danger,
    dangerLight: colors.dangerLight,
} as const;

const tokens = {
    colors, status, font, fontSize, fontWeight, lineHeight,
    space, radius, shadow, motion, zIndex, layout, breakpoints, mq, C,
};
export default tokens;
