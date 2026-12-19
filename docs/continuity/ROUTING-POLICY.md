# Current routing policy

Owner decision, 14 December 2026.

- Canonical website: https://wecare.digital/. Current public pages resolve normally.
- WWW: HTTP 302 to the apex Home, dropping path and query. Old subdomains (stack., ritual., hr. and every other name formerly caught by the *.wecare.digital wildcard) are removed from DNS and do not resolve. Existing explicit service hosts (mta-sts, sip, mail/DKIM and verification records) remain untouched.
- Missing apex public paths: shared HTTP 404 document, then Home in the browser, except the explicitly retired Elsewhere flight-planning predecessor and missing Shop detail URLs, which remain on the 404 document without automatic navigation (18 December owner requirement). No individual old-page redirect registry.
- Product catalogue rows with dedicated canonical product pages never generate a second Shop detail page. Only explicit canonical Shop destinations are exported; payment identities and the canonical destinations are unchanged.
- Keep the six existing Amplify rules and canonical /r/ short links. Active configured codes retain their destinations; unknown, inactive or expired codes go Home. No link records or customer/payment data are deleted.
- Do not publish the Git source revision as a website asset. Verify deployment through the successful Amplify job and matching private build evidence.
- All registered public pages (including Orders, GetKosh and UdyamBids) are indexable and listed in the public menu and sitemap. Orders content requires an authenticated customer session; private request, checkout, Vault, staff and error surfaces remain excluded. Public discovery uses the standard sitemap, robots policy and blog RSS only. Retired discovery files follow the generic missing-page response; no specific redirect rule.
- Complete current public pages and their backend contracts first; consolidate workspace afterward.

## WS consolidation — owner direction, 19 December 2026 (staged source)

Target: one authenticated operator workspace at `/ws`, with legacy `/workspace` retired only after verified capability parity. Do not retire Google Workspace or change public website, provider callbacks, customer auth/Vault, payment rules, APIs, account roles or infrastructure. Static export requires explicit compatibility handoffs; do not assume Next server redirects are available.

Fresh source audit at `eb1cc4d9`: seven current WS routes (Home, Inbox, Collect, Customers, Commerce, Request, Settings); the older shell exposes additional operations. The PWA manifest still starts at /workspace/, staff record links resolve to legacy routes, and legacy shell has a Partner-only account gate not present in the WS shell. These are dependencies, not proof of live exposure. Preserve server authorization and migrate the partner account before changing authentication redirects. No blanket path rewrite or data deletion.

| Existing capability | Proposed canonical destination | Gate |
| --- | --- | --- |
| Home, Inbox, Customers, Commerce, Request | /ws, /ws/inbox, /ws/customers, /ws/commerce, /ws/request | Confirm each legacy query/record deep link, permissions and all workflow parity |
| Collect and private Vault | /ws/collect | Confirm quote/receipt, owner authorization, recovery and tabs; no paid smoke without owner approval |
| Payments settings, ledger and Contribute | WS equivalent to be defined | Preserve all existing operations; no redirect until parity |
| Communications management, channels, automation, message search, docs and links | WS management sections | Staff roles, provider-safe fixtures, exact query continuation, approved test recipients |
| Publishing, platform operations, task and access tools | WS settings/operations sections | Inventory and port each existing function; never silently drop capabilities |
| Partner My Account | Dedicated tenant-scoped WS route | Deny every staff-wide view to Partner/unknown; positive and negative authorized tests |
| Full message editor | /ws/inbox?editor=full | Admin/Operator only; explicit recipient selection in existing editor, no fallback from exact CRM links; retain legacy route until verified parity |
| Design Reference | /ws/design-reference | Reuse one provider-free gallery; explicit staff role guard, noindex, legacy Platform design tab handoff; browser/CSS parity pending |
| Existing installed app / manifest, notifications, OAuth/deep links and keyboard shortcuts | WS canonical targets | Preserve existing install identity and session behavior; update only after route mapping and positive tests |

See the [complete legacy route-file census and acceptance register](WS-MIGRATION-ACCEPTANCE-20261219.md). The staged WS auth boundary now waits for Cognito role resolution and only mounts staff routes for Admin, Operator and Viewer. Partner receives a link to the canonical tenant-scoped `/ws/account/` after the outer and inner role gates are reconciled; the legacy account remains as a rollback route. Unknown roles are denied with a sign-out recovery. This is a UI gate, not a replacement for API authorization.

Retirement order: inventory every emitted legacy route, callers, query and fragment contract, roles and supported actions; move the proven component (do not clone business logic); test signed-out, Admin, Operator, Viewer, Partner and unknown identities using approved fixtures; switch each link to its verified target and keep explicit legacy handoffs through the rollback window. Preserve old CSS and shell until no remaining runtime consumers are proven. Then update PWA start URL without silently creating a new installed identity; remove redundant shell and routes only after exact-release, device, deep-link and rollback acceptance. Keep both namespaces out of the sitemap and robots allowances. Production retirement is not established by this staged source.

Owner retirement acceptance (19 December 2026): after verified parity, caller migration and rollback window, remove `/workspace` and all `/workspace/*` route files; these URLs must return the existing shared HTTP 404 document and hand off to Home in JavaScript, with the existing Home link for no-JavaScript clients. Do not introduce a blanket rewrite or custom HTTP 200 fallback. Verify representative retired paths return HTTP 404 before the browser handoff. Existing explicit 404 exceptions and public/provider/API routes must remain unchanged. No business record deletion.

Phase 1 audit (19 December 2026, revision `eaf644dc2`): the full legacy-to-WS capability matrix, caller inventory and prioritised findings are in `docs/continuity/WS-CAPABILITY-MATRIX.md`. `/ws/account` is the Partner's only `/ws` route; `WsShell` withholds staff content from Partner and unknown identities. Nothing is retired by this entry.
The [16-loop execution register](WS-MIGRATION-ACCEPTANCE-20261219.md#16-loop-execution-register) tracks the latest verified source and acceptance status; a merge alone is not a production acceptance result.

## Release sequence

1. Merge reviewed source, verify Amplify succeeds and the removed marker returns 404.
2. Apply the existing home-fallback CloudFormation template through its normal change-set review. No replacement of distribution, DNS, certificate or explicit service hosts.
3. Update the optional cloud QA stack from its committed template if in use. It receives matching private build evidence and retains its logs-only role.
4. Verify WWW Home forwarding and canonical short-link behavior with a small smoke check, not a historical URL crawl.

Keep historical audit records as evidence, not instructions to revive old routes.

### Request service candidate (Loop 07)

Canonical WS requests use `/ws/request`; existing `order` deep links retain their current exact-order review behavior. Additional Admin-gated views: `?view=flow-docs`, `?view=shipments`, `?view=whatsapp-logs`. The existing request reply form opens `/ws/collect?view=vault` from WS and retains the legacy destination from the legacy route. Service logs link back to WS Inbox. Legacy service routes remain intact until approved role, provider and record parity checks pass. This source slice does not establish Operator/Viewer service-tool parity or authorize a live send or document mutation.
