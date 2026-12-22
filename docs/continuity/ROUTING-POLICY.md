# Current routing policy

Owner decision, 14 December 2026.

- Canonical website: https://wecare.digital/. Current public pages resolve normally.
- WWW: removed (owner, 22 Dec 2026). www.wecare.digital has no DNS record, CloudFront distribution or redirect; stack wecare-home-fallback was deleted. Old subdomains (stack., ritual., hr. and every other name formerly caught by the *.wecare.digital wildcard) are removed from DNS and do not resolve. Existing explicit service hosts (mta-sts, sip, mail/DKIM and verification records) remain untouched.
- All missing paths, including retired products, Shop details and /workspace, return HTTP 404 and noindex. The browser immediately replaces the URL with / before hydration, dropping the query and fragment. No error screen or per-path exceptions. Without JavaScript a Home link remains available.
- Product catalogue rows with dedicated canonical product pages never generate a second Shop detail page. Only explicit canonical Shop destinations are exported; payment identities and the canonical destinations are unchanged.
- Keep the six existing Amplify rules and canonical /r/ short links. Active configured codes retain their destinations; unknown, inactive or expired codes go Home. No link records or customer/payment data are deleted.
- Do not publish the Git source revision as a website asset. Verify deployment through the successful Amplify job and matching private build evidence.
- All registered public pages (including Orders, GetKosh and UdyamBids) are indexable and listed in the public menu and sitemap. Orders content requires an authenticated customer session; private request, checkout, Vault, staff and error surfaces remain excluded. Public discovery uses the standard sitemap, robots policy and blog RSS only. Retired discovery files follow the generic missing-page response; no specific redirect rule.
- Complete current public pages and their backend contracts first; consolidate workspace afterward.

## WS consolidation and retired URLs

PR #3738 established `/ws/` as the only staff entry. The previous census and acceptance reports are historical. The owner requested that old URLs receive the normal 404 response and return Home instead of forwarding to authenticated records. This supersedes the previous bookmark handoff proposal.

Do not publish a page, rewrite, wildcard alias or prerendered redirect under `/workspace`. A request must receive HTTP 404 with the exported noindex document. The existing 404 page replaces the location with `/` and offers a Home link without JavaScript. Old query strings and fragments are intentionally discarded. Preserve record identifiers and filters in new WS links. Keep the installed manifest ID `/workspace/` as an identity value only. Start at `/ws/`.

The [migration ledger](../../architecture/ws-migration.md) maps all 20 original entries. Full Vault, invoice creation and payment records are available from Settings at `/ws/operations/vault`, `/ws/operations/collect` and `/ws/operations/payments`. Keep the shared operational modules outside Next's pages tree. Partner sessions redirect to `/ws/account/`. Unknown sessions cannot mount staff panels. Resource authorization remains server-side.

The bare Payments route must stay on the payment console. Only explicit Collect and Vault create shortcuts without a separate item workflow may hand off to a workbench. Preserve the fragment, repeated filters and record IDs. Keep ledger, framework, GST and timing views on Payments.

Run the full export, `node scripts/test_ws_migration.mjs --export` and the separate Playwright checks `node scripts/verify_ws_retirement.mjs` and `node scripts/verify_ws_signed_out.mjs`. The latter checks every exported WS sign-in page offline at four viewport widths, including reduced motion, RTL layout and forced colors. It cannot establish physical-device behavior or authenticated access. Verify the actual CDN status separately after any approved deployment. Require signed-in role and tenant acceptance before release. Do not retire Google Workspace, provider callbacks or customer Vault.

Owner retirement acceptance (19 December 2026): after verified parity, caller migration and rollback window, remove `/workspace` and all `/workspace/*` route files; these URLs must return the existing shared HTTP 404 document and hand off to Home in JavaScript, with the existing Home link for no-JavaScript clients. Do not introduce a blanket rewrite or custom HTTP 200 fallback. Verify representative retired paths return HTTP 404 before the browser handoff. Existing explicit 404 exceptions and public/provider/API routes must remain unchanged. No business record deletion.

Review the [original capability matrix](WS-CAPABILITY-MATRIX.md) and the [acceptance register](WS-MIGRATION-ACCEPTANCE-20261219.md) before lifting the hold. The source removal is staged for review. Keep the current production URLs live during validation and the rollback window.


## Release sequence

1. Merge reviewed source, verify Amplify succeeds and the removed marker returns 404.
2. Do not recreate www or a wildcard; explicit service hosts (mta-sts, sip, mail/DKIM, verification) stay unchanged.
3. Update the optional cloud QA stack from its committed template if in use. It receives matching private build evidence and retains its logs-only role.
4. Verify canonical short-link behavior with a small smoke check, not a historical URL crawl.

Keep historical audit records as evidence, not instructions to revive old routes.

### Request service candidate (Loop 07)

Canonical WS requests use `/ws/request`; existing `order` deep links retain their current exact-order review behavior. Additional Admin-gated views: `?view=flow-docs`, `?view=shipments`, `?view=whatsapp-logs`. The existing request reply form opens `/ws/collect?view=vault` from WS and retains the legacy destination from the legacy route. Service logs link back to WS Inbox. Legacy service routes remain intact until approved role, provider and record parity checks pass. This source slice does not establish Operator/Viewer service-tool parity or authorize a live send or document mutation.
