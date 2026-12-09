# Visual acceptance

Check each item against the live gallery and the touched screens. Record the commit, browser and viewport with the result.

- [ ] Colours, radius, spacing and shadows come from [tokens](../tokens/README.md); no new hex values.
- [ ] No red appears anywhere. Failure is charcoal with text or icon, success is forest green.
- [ ] Labelled actions are 54px high with 13px radius; icon targets are at least 44px (V6, PR #3101).
- [ ] V8: segmented tabs show a clear selected state; switch off colour is `#e0e5db`; checkbox and radio resting states are visible against white and the lime surface.
- [ ] V9: Modal variants and footer alignment match the gallery; Popover opens on the correct side in LTR and RTL.
- [ ] V11: EmptyState (default and compact), Spinner with label and tone, and InfoTooltip match the gallery.
- [ ] No horizontal scroll at 320px width. Text up to 200% zoom does not clip or overlap.
- [ ] Focus ring (3px) is visible on every control and not cut off by an overflow container.
- [ ] Public URLs, titles and metadata are unchanged.

Contract checks: `node scripts/check_public_design_reference.cjs`, `node scripts/check_action_ui_contracts.cjs`. The Playwright check `scripts/verify_public_design_reference.mjs` needs a browser.
