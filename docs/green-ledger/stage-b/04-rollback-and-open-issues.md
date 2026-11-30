# Stage B: rollback, production status and open issues

## Production changed?

No. Nothing was deployed or pushed. No AWS, IAM, billing, DNS or Amplify setting changed. All work is local commits on `feat/green-ledger-energy-calculator`.

## Rollback

- Before merge: discard the branch.
- After merge: revert the merge or squash commit with `git revert <sha>`. This removes the page, components, library additions, registration lines, the CTA on `/atmos/green-ledger/`, the CI step and the regenerated `config/public-pages.json` entry together. Run `node scripts/generate-public-pages.js --check` after a revert.
- There is no data, schema, queue or infrastructure to undo.
- Smaller rollback without revert: delete the `ctaLabel2` and `ctaHref2` lines in `src/content/productChildren.ts` to remove the link only; the route stays reachable by URL.

## Unresolved

| Item | State |
|---|---|
| OQ-1 emission factors | Open. Production registry has zero factors, so emissions show UNKNOWN with NO_AUTHORISED_FACTOR. Compute path tested with SYN registry only |
| OQ-2 product name | Open. Constant in `src/lib/greenLedger/productName.ts` ("Green Ledger"). Page title, hero badge and JSON-LD use it. `_app.tsx` meta, `config/public-pages.json` and `breadcrumbTrails.ts` hold the literal "Green Ledger" and must change with it |
| OQ-4 analytics review | Open. Site-wide analytics still loads on the page |
| OQ-5 engine language and decimal library | Open. TypeScript with BigInt decimal, no new dependency |
| Gate 9 | Expert review of formulas, rounding policy (R-36) and wording not done |
| Gate 10 | Wording audit by a person not done. Automated banned word check passes |
| Part E server and part F AI | Not built, not approved |
| SYN-E18 | Not run (needs server engine) |
| Public acceptance scripts | Not run locally (need Playwright package). Run in `public-acceptance.yml` |
| Browser coverage | Chromium headless only. No screen reader, Safari or Firefox |
| Menu | `Header.tsx` unchanged. The calculator is linked from the Green Ledger page only. A menu entry needs owner approval |
| Page tail | The shared policy tail is not shown for this route (no `PAGE_POLICY` entry). The free calculator sells nothing; owner may want one |
| Merge conflicts | PR #2684 (docs/green-ledger-stage-a) reported conflicts in stage-a docs. Not touched here |
