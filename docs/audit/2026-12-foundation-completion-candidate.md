# Foundation completion candidate (10 December 2026)

Base: ca7e24c734f92521f7261308ac157439b7055804 (#3148). The five original V6–V8 PNGs and approved gallery remain the design authority. No new design system.

## Changes in this candidate

- Main product Checkout uses the existing primary V6 variant; catalogue, cart identity, price verification and payment logic are unchanged.
- Shared Button now forwards the existing Cart focus ref. Migrate ordinary actions in Auth, Orders Request, invoice chooser, Submit Request, Order Service, Checkout Active/Due, Cart, Checkout Profile and four Green Ledger tools; preserve caller labels, handlers, native form semantics, disabled guards and busy state. Cart remove uses the shared neutral destructive IconButton. Historic PillButton delegates to Button/ActionLink.
- Blog categories preserve native links and aria-current; Anew categories reuse the existing PublicSegmentedControl with V8 segmented geometry. Elsewhere multi-choice preferences reuse the existing pressed-choice skin. Blog and Anew retry use Button. Article category metadata loses unnecessary capsule paint; topic links and reading cards share a 13px editorial radius. Preserve original content, colour sequence, card grouping, author, URLs, metadata and existing shelf hook.
- Existing V6/V7 colour values now have shared tokens. V6 focus follows the existing 3px token. Local layout selectors that formerly depended on native action markup now explicitly reach shared components.
- Legacy raw-button ratchet candidate: 434 -> 359 occurrences (including historical comment matches removed). Remaining native controls require individual classification; this is not a rendered-button count or a percentage of site completion.
- Required CI restores pytest and the exact-export task smoke; pins the compatible Ubuntu 24.04 runner and existing Playwright 1.56.1, installs only Chromium headless shell rather than repeating full browser/apt installation. Launch or test failures block the check. Adds 43 provider-free product/category cases and optional synthetic screenshots; no checkout clicks, real sessions or writes. No branch-protection, deployment, backend, auth/ownership or pricing changes.

## Acceptance status

This is a proposed candidate, not an accepted release. Source edits and contract assertions are not proof of a passed build, visual equivalence or successful deployment. Review required CI for exact head and base, the 40 task cases, all 43 adoption cases, screenshot artifact, and the existing gallery/full browser/transaction suites. The earlier archived screenshots are not current production evidence.

Remaining: classify and migrate legitimate ordinary actions among the remaining raw markup, including authenticated Workspace/WS controls and specialist controls with documented exceptions; remove remaining global legacy geometry only after comparing actual consumers; evaluate existing full archive/card presentation and all dynamic URLs; confirm authenticated synthetic customer and staff states, real device/assistive technology checks, legal/backend versioned acceptance, field Core Web Vitals and Search Console. Do not remove approved functional pills, scientific severity colours, Home hero/brand identity, native provider controls, accessibility indicators or public copy merely to achieve a zero count.

Keep the candidate on a QA branch (excluded by existing auto-merge) and do not deploy without explicit review of actual acceptance evidence.
