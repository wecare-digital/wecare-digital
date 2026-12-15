# Regenerate visual QA on demand

Generated QA screenshots are disposable. Generate fresh evidence from the exact revision when needed.

- Use `npm run qa:public-design` for the provider-free gallery. Set `PUBLIC_DESIGN_OUTPUT` outside the tracked source tree.
- Use `scripts/verify_public_browser.mjs` and `scripts/verify_foundation_adoption.mjs` with `PUBLIC_QA_OUTPUT` outside the tracked tree.
- Use `node scripts/check_layout_overflow.cjs --base http://localhost:3000 --routes /,/contact/ --widths 280,320,390,768` for overflow checks. Supply a temporary `--shots` directory only when images are needed.
- Record revision, browser, viewport and test results. Never commit generated captures, customer information or temporary unauthenticated pages.

Preserve [original design references](../samples/originals/) and [component inventory](../component-inventory.md). Create a fresh explicit comparison baseline only when required.
