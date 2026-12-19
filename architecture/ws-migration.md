# WS migration ledger

Baseline `6adfbc592c0c17281a4da5f6d06b84a9e88abfcd` includes PRs #3728 through #3732. All 20 page entries are represented. Targets are candidates. Nested tools and external callers require separate workflow evidence.

## Release gates

| Priority | Evidence and risk | Exit criterion |
|---|---|---|
| P0 | WsAuthShell and WsShell now share the PR #3732 route policy. WorkspaceShell redirects Partner in an effect. | Zero staff panel mounts or staff data reads for loading, Partner or unknown sessions. Verify server rejection for cross-tenant IDs with two approved accounts. No confirmed breach. |
| P1 | partner-onboarding/handler.py matched messages as profile. MyAccount also contains send and top-up actions despite its read-only comment. | Distinct authenticated responses, tenant-bound query and scan, approved role tests and zero real transactions. |
| P1 | recordIdentity.ts lines 21–26, capacitor.ts line 176 and navigation.ts still address legacy pages. | All six record types resolve to the same permitted record or documented collection after refresh, authentication and back navigation. Preserve duplicate query keys and allowed fragments. |
| P1 | manifest-workspace.json, service workers and native links | Existing install upgrades with unchanged ID and scope, launches WS online and handles offline recovery. No duplicate icon. |
| P2 | _app.tsx selects different CSS for WS. workspace.css targets .workspace-shell. | Compare both shells with identical fixtures. No clipped controls at 280–1440px or 200% zoom, keyboard traps or serious axe findings. |
| P2 | tokens.css and design-tokens.ts mirror values. | Check every mirrored value automatically before removing aliases. Record visual diffs for both audiences. |
| P3 | Legacy comments and navigation labels | Remove obsolete route advice and audit all stale literals after cutover. |

## Page coverage

Each row requires direct load, reload, back, sign-out and re-entry with Admin, Operator and Viewer. Compare permitted actions with server policy. Partner can mount only Account. Unknown roles must mount no panels.

| Source under src/pages | WS candidate | Additional acceptance test |
|---|---|---|
| `workspace/index.tsx` | `/ws` | Open each attention queue and compare target filters and counts. |
| `workspace/access/index.tsx` | `/ws` | Sign in, sign out, refresh and return to the intended entry without an auth loop. |
| `workspace/automation/index.tsx` | `/ws/operations/automation` | Compare rule, schedule and knowledge lists and edit a synthetic draft without triggering a run. |
| `workspace/collect/index.tsx` | `/ws/operations/collect` | Restore invoice items and compare draft totals and currency, with zero provider calls. |
| `workspace/commerce/index.tsx` | `/ws/operations/commerce` | Locate a seeded order by encoded reference, verify customer and catalog selection. |
| `workspace/communications/index.tsx` | `/ws/operations/communications` | Replay inbox, manage, section and tool combinations including contact, channel and opened link. |
| `workspace/content/index.tsx` | `/ws/operations/content` | Open a blog draft, SEO area and short link by ID without publication. |
| `workspace/customers/index.tsx` | `/ws/operations/customers` | Open one seeded contact, match history and prefill an invoice for the identical customer. |
| `workspace/engage/broadcast/index.tsx` | `/ws/operations/engage-broadcast` | Compare audience preview and draft count with sending disabled. |
| `workspace/engage/channels/index.tsx` | `/ws/operations/engage-channels` | Select every channel by tab and refresh with zero dispatches. |
| `workspace/engage/inbox/index.tsx` | `/ws/operations/engage-inbox` | Restore voice, SMS and WhatsApp filters and compare selected thread IDs. |
| `workspace/engage/logs/index.tsx` | `/ws/operations/engage-logs` | Match delivery states, pagination and date boundaries for seeded failures. |
| `workspace/engage/settings/index.tsx` | `/ws/operations/engage-settings` | Follow every channel configuration link without a provider write. |
| `workspace/engage/whatsapp/my-account.tsx` | `/ws/account` | Verify own WABA, messages, billing and analytics. Reject second-tenant selectors. Mock send and top-up. |
| `workspace/payments/index.tsx` | `/ws/operations/payments` | Restore ledger, invoice, vault, defaults, timing, GST and framework panels and match seeded totals. |
| `workspace/platform/index.tsx` | `/ws/operations/platform` | Open every tool by view and tab. Test all four reference fragments and reject arbitrary anchors. |
| `workspace/request.tsx` | `/ws/request` | Compare seeded application, document and order response detail in compact mode. |
| `workspace/service/index.tsx` | `/ws/operations/service` | Restore request search, contribution, order and Vault tabs without changing status. |
| `workspace/task/index.tsx` | `/ws/operations/task` | Match task ownership, status filters and synthetic edit round trip. |
| `workspace/vault/index.tsx` | `/ws/operations/vault` | Compare access and expiry for seeded private files. Deny an unrelated principal. |

## Declared navigation destinations

Source lines refer to src/config/navigation.ts at the baseline. Query strings below are proposed test vectors.

| Line | Existing destination | Candidate |
|---|---|---|
| 87 | `/workspace` | `/ws` |
| 94 | `/workspace/communications` | `/ws/operations/communications` |
| 98 | `/workspace/communications?view=inbox` | `/ws/operations/communications?view=inbox` |
| 99 | `/workspace/communications?view=manage` | `/ws/operations/communications?view=manage` |
| 103 | `/workspace/customers` | `/ws/operations/customers` |
| 109 | `/workspace/commerce` | `/ws/operations/commerce` |
| 113 | `/workspace/commerce?view=orders` | `/ws/operations/commerce?view=orders` |
| 114 | `/workspace/commerce?view=catalog` | `/ws/operations/commerce?view=catalog` |
| 119 | `/workspace/payments` | `/ws/operations/payments` |
| 123 | `/workspace/collect` | `/ws/operations/collect` |
| 124 | `/workspace/vault` | `/ws/operations/vault` |
| 125 | `/workspace/payments?view=defaults` | `/ws/operations/payments?view=defaults` |
| 126 | `/workspace/payments?view=timing` | `/ws/operations/payments?view=timing` |
| 127 | `/workspace/payments?view=ledger` | `/ws/operations/payments?view=ledger` |
| 130 | `/workspace/request` | `/ws/request` |
| 133 | `/workspace/service` | `/ws/operations/service` |
| 137 | `/workspace/service?view=contribute` | `/ws/operations/service?view=contribute` |
| 141 | `/workspace/platform` | `/ws/operations/platform` |
| 145 | `/workspace/platform?view=system-architecture` | `/ws/operations/platform?view=system-architecture` |
| 146 | `/workspace/platform?view=lambda-functions` | `/ws/operations/platform?view=lambda-functions` |
| 147 | `/workspace/platform?view=code-repo` | `/ws/operations/platform?view=code-repo` |
| 148 | `/workspace/platform?view=wa-graph-tools` | `/ws/operations/platform?view=wa-graph-tools` |
| 149 | `/workspace/platform?view=cors-settings` | `/ws/operations/platform?view=cors-settings` |
| 187 | `/workspace/communications?view=manage&section=whatsapp&tool=waba` | `/ws/operations/communications?view=manage&section=whatsapp&tool=waba` |
| 188 | `/workspace/communications?view=manage&section=whatsapp&tool=embedded-signup` | `/ws/operations/communications?view=manage&section=whatsapp&tool=embedded-signup` |
| 189 | `/workspace/communications?view=manage&section=whatsapp&tool=connected-accounts` | `/ws/operations/communications?view=manage&section=whatsapp&tool=connected-accounts` |
| 190 | `/workspace/communications?view=manage&section=whatsapp&tool=my-account` | `/ws/operations/communications?view=manage&section=whatsapp&tool=my-account` |
| 191 | `/workspace/communications?view=manage&section=whatsapp&tool=profile` | `/ws/operations/communications?view=manage&section=whatsapp&tool=profile` |
| 192 | `/workspace/communications?view=manage&section=whatsapp&tool=webhooks` | `/ws/operations/communications?view=manage&section=whatsapp&tool=webhooks` |
| 193 | `/workspace/communications?view=manage&section=whatsapp&tool=bsuid` | `/ws/operations/communications?view=manage&section=whatsapp&tool=bsuid` |
| 194 | `/workspace/communications?view=manage&section=whatsapp&tool=migration` | `/ws/operations/communications?view=manage&section=whatsapp&tool=migration` |
| 195 | `/workspace/communications?view=manage&section=whatsapp` | `/ws/operations/communications?view=manage&section=whatsapp` |
| 196 | `/workspace/communications?view=manage&section=whatsapp&tool=send-test` | `/ws/operations/communications?view=manage&section=whatsapp&tool=send-test` |
| 197 | `/workspace/communications?view=manage&section=whatsapp&tool=campaign` | `/ws/operations/communications?view=manage&section=whatsapp&tool=campaign` |
| 198 | `/workspace/communications?view=manage&section=whatsapp&tool=auto-response` | `/ws/operations/communications?view=manage&section=whatsapp&tool=auto-response` |
| 199 | `/workspace/communications?view=manage&section=whatsapp&tool=conversions-api` | `/ws/operations/communications?view=manage&section=whatsapp&tool=conversions-api` |
| 200 | `/workspace/communications?view=manage&section=whatsapp&tool=ctwa-ads` | `/ws/operations/communications?view=manage&section=whatsapp&tool=ctwa-ads` |
| 201 | `/workspace/communications?view=manage&section=whatsapp&tool=templates` | `/ws/operations/communications?view=manage&section=whatsapp&tool=templates` |
| 202 | `/workspace/communications?view=manage&section=whatsapp&tool=template-builder` | `/ws/operations/communications?view=manage&section=whatsapp&tool=template-builder` |
| 203 | `/workspace/communications?view=manage&section=whatsapp&tool=catalog-builder` | `/ws/operations/communications?view=manage&section=whatsapp&tool=catalog-builder` |
| 204 | `/workspace/communications?view=manage&section=flows` | `/ws/operations/communications?view=manage&section=flows` |
| 205 | `/workspace/communications?view=manage&section=whatsapp&tool=flows` | `/ws/operations/communications?view=manage&section=whatsapp&tool=flows` |
| 206 | `/workspace/communications?view=manage&section=whatsapp&tool=flow-publish` | `/ws/operations/communications?view=manage&section=whatsapp&tool=flow-publish` |
| 207 | `/workspace/communications?view=manage&section=whatsapp&tool=groups` | `/ws/operations/communications?view=manage&section=whatsapp&tool=groups` |
| 208 | `/workspace/communications?view=manage&section=whatsapp&tool=calling` | `/ws/operations/communications?view=manage&section=whatsapp&tool=calling` |
| 209 | `/workspace/communications?view=manage&section=whatsapp&tool=cost-controls` | `/ws/operations/communications?view=manage&section=whatsapp&tool=cost-controls` |
| 210 | `/workspace/communications?view=manage&section=whatsapp&tool=scripts` | `/ws/operations/communications?view=manage&section=whatsapp&tool=scripts` |
| 221 | `/workspace/communications?view=manage&section=sms` | `/ws/operations/communications?view=manage&section=sms` |
| 222 | `/workspace/communications?view=manage&section=rcs` | `/ws/operations/communications?view=manage&section=rcs` |
| 223 | `/workspace/communications?view=manage&section=email` | `/ws/operations/communications?view=manage&section=email` |
| 224 | `/workspace/communications?view=manage&section=push` | `/ws/operations/communications?view=manage&section=push` |
| 225 | `/workspace/communications?view=manage&section=voice` | `/ws/operations/communications?view=manage&section=voice` |
| 226 | `/workspace/engage/channels?tab=voice-in` | `/ws/operations/engage-channels?tab=voice-in` |
| 237 | `/workspace/communications?view=manage&section=automation` | `/ws/operations/communications?view=manage&section=automation` |
| 238 | `/workspace/communications?view=manage&section=templates` | `/ws/operations/communications?view=manage&section=templates` |
| 239 | `/workspace/communications?view=manage&section=analytics` | `/ws/operations/communications?view=manage&section=analytics` |
| 240 | `/workspace/communications?view=manage&section=usage` | `/ws/operations/communications?view=manage&section=usage` |
| 241 | `/workspace/communications?view=manage&section=search` | `/ws/operations/communications?view=manage&section=search` |
| 242 | `/workspace/communications?view=manage&section=docs` | `/ws/operations/communications?view=manage&section=docs` |
| 245 | `/workspace/communications?view=manage&section=links` | `/ws/operations/communications?view=manage&section=links` |
| 260 | `/workspace/commerce` | `/ws/operations/commerce` |
| 293 | `/workspace/collect` | `/ws/operations/collect` |
| 294 | `/workspace/vault` | `/ws/operations/vault` |
| 295 | `/workspace/payments?view=contribute` | `/ws/operations/payments?view=contribute` |
| 296 | `/workspace/content` | `/ws/operations/content` |
| 297 | `/workspace/content?view=blog` | `/ws/operations/content?view=blog` |
| 298 | `/workspace/content?view=seo&area=tools` | `/ws/operations/content?view=seo&area=tools` |
| 299 | `/workspace/content?view=seo&area=pages` | `/ws/operations/content?view=seo&area=pages` |
| 300 | `/workspace/automation` | `/ws/operations/automation` |
| 301 | `/workspace/automation?view=rules` | `/ws/operations/automation?view=rules` |
| 302 | `/workspace/automation?view=schedules` | `/ws/operations/automation?view=schedules` |
| 303 | `/workspace/automation?view=knowledge` | `/ws/operations/automation?view=knowledge` |

## Cutover and rollback

Keep both concrete page trees in the export. The new pages import the existing panel modules, so deleting those modules would break compilation. Extract them into shared components before converting old page files to compatibility entries. Do not map the two trees with a global prefix replacement. The WS simplified inbox and Collect screen differ from the full workbenches.

Keep native callbacks, login return URLs and recordIdentity.ts unchanged until each target restores the same selection. For a verified pair, load the exact old HTML file signed out and signed in. Use a fixed same-origin destination after auth, retain the original search string including ordering, repeated values and escaping, and validate fragments against the target's anchor list. Confirm replacement does not create a history loop. Never copy provider secrets into analytics. Test cached HTML and service-worker upgrades separately.

The existing manifest keeps id /workspace/ and scope /. The candidate start URL is /ws/. If launch or role checks fail, revert the start URL and WS entry changes together, rebuild the static export and recheck installed clients. Retain the access gate while triaging any isolation regression. The Partner Lambda change is a separate review and release. Keep the previous function version available and restore its alias if approved smoke tests regress. No schema migration or data rollback is required.

A source reference inventory includes comments, native associations, generated contracts, hosting patterns, server responses and tests. It cannot prove absence of dynamic links, previously delivered notifications, bookmarks or external callbacks. Check those owners before removal. In particular review src/lib/capacitor.ts, customHttp.yml, public/.well-known/apple-app-site-association and amplify/functions/auth/customer-profile/handler.py.
