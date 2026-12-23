# Deployment provenance, 23 Dec 2026

Read-only audit and verification by the deployment engineer, 17:30 to 17:45 UTC (23:00 to 23:15 IST). Account 775261844268, us-east-1, API `zllr9lrg7j`, CloudFront `E3S985W8REDBY8`. No secret values appear here. Hashes are Lambda `CodeSha256` (base64 of the zip SHA-256).

## 1. Frontend release train

| Item | Value |
|---|---|
| Origin tip when audit started | `59dbced4a` (#4054); moved to `ad4fd856c` (#4053), `3c697944d` (#4051), `22b88f5b0` (#4055) during the audit |
| Amplify Gen 3 deployment (this train) | `a9sf6j2lo5`, commit `59dbced4aae481d43b3c514d3e3b367e5711b29e`, created 22:58 IST, SUCCEEDED, ACTIVE |
| Previous deployment | `xuzpdm0hwt`, commit `764f03dc3b0f667dfcef3c067873907cd5b0f3ab` (rollback target) |
| Live `buildId` | was `CYQJm1fJ_q43xdPlnw_C2`, now `3uaQPQ0DsKconnvpxPWpX` |
| `/wecare/release/automatic` | `on` before and after |
| Release build (CodeBuild `wecare-release-automation`) | #813 **FAILED** (see section 2); #812 SUCCEEDED for `764f03dc3`, #811 for `98a2f9806` |
| `RELEASED_SHA=59dbced4a...` | **not emitted** because #813 failed |

Smoke after promotion (17:40 UTC): `/` 200, `/auth/` 200, `/auth/state` 200, `/api/ecommerce/service-prices` 200, `/checkout/?test=WCTEST1R26` 200, `/ws/ai/` 200 (404 before the promotion, so the AI Workspace page shipped with `a9sf6j2lo5`). The switch did not flip.

## 2. Backend release build #813 failure

`scripts/auto_release.py` ran `deploy_all_lambdas.py` for the fleet. Packaging `wecare-google-mcp` failed:

```
ERROR: ph_hub.py:92 imports 'ph_bing', not in package or layers
ERROR: ph_hub.py:93 imports 'ph_meta', not in package or layers
FAILURES: deploy_all_lambdas.py exited 1
```

Cause: #4038 added `ph_bing`/`ph_meta` to `ph_hub` but not to the `wecare-google-mcp` Spec in `scripts/deploy_all_lambdas.py`. Every later release build fails the same way until fixed. Fix and regression test: PR #4056 (owner-merge path, not auto-merged). Merging it lets the next release publish `wecare-google-mcp`, which the Platform Hub rules reserve for explicit owner approval.

The other 61 fleet targets were already equal to the live alias at `ad4fd856c` (dry-run `unchanged=61 failed=1 would_update=0`), so #813 left nothing half-deployed.

## 3. Lambda drift against origin (export of `ad4fd856c`, same checks as the release build)

| Function | Live alias | Live CodeSha256 | Origin build | Status |
|---|---|---|---|---|
| `wecare-google-mcp` | v2 | `ChuPbb+ex4mG2fqcCLnswn+dYy3Jr6siYX7U1B3lS9c=` | `6jxVRCJlrs5r...` (with #4056 fix; cannot package without it) | **Behind origin**: live lacks `ph_schema`, `ph_bing`, `ph_meta`, older `ph_hub` (#4038 not deployed) |
| `wecare-ai-workspace` | v1 | `OwgrE7xTTGM+EjJjTe9JPzZGj5++JbQ/NM0yMFfRo9Q=` | same | Matches origin |
| `wecare-razorpay-abandoned-checkout` | v4 | `UYBMK8ZlSYKwuP9ftN9h70xbLLc9fBXEhmMolyhosKA=` | handler.py byte-identical to origin (standalone, outside the fleet list) | Matches origin (#4042) |
| `wecare-razorpay-webhook` | v406 | `AKknSIHGHJHja+v0hr9FVio0D9YkKnJhob1N4vDBmtc=` | same | Unchanged, alias not touched |
| `wecare-checkout` | v466 | `YavIzr3I2eyifXY90cTbW+rzHavT0aP5lqWTZtOI7oQ=` | same | Unchanged |
| `wecare-auth-middleware` | v127 | `kmrrtolMjGNBlxhvNOp0WJBWATWPKAMauK/vVQn6r6c=` | same | Unchanged |

No payment or auth alias was moved by this audit.

## 4. AI Workspace (#4044)

Found already deployed at 17:29 to 17:31 UTC by another actor (the stack went through REVIEW_IN_PROGRESS, so a change set was used). This audit did not redeploy anything, to keep a single release owner. Checked afterwards:

| Check | Result |
|---|---|
| Stack `wecare-ai-workspace` | CREATE_COMPLETE 17:30:01 UTC; only `LogGroup` and `Role` (`wecare-ai-workspace-role`; inline policy `ai-workspace-runtime` plus `AWSXRayDaemonWriteAccess`) |
| Deployed template vs `infra/ai-workspace.yml` at origin | identical (trailing newline only) |
| Function | `wecare-ai-workspace`, python3.15, 512 MB, reserved concurrency 5, version 1 published, alias `live` -> v1 |
| Env vars | `ADMIN_MFA_REQUIRED`, `WECARE_ENV`, `COGNITO_USER_POOL_ID` only |
| Routes | 24 route keys `/ws-ai/*` (12 GET/POST, 12 OPTIONS) on one integration `o6bqekq` -> `wecare-ai-workspace:live`; `scripts/provision_ai_workspace.py` dry-run reports every item `[skip]`, nothing to add or change; HTTP API now has 413 routes |
| Safe state | `SystemConfigTable` has no `ai.*` rows, so no provider is enabled, no model is allow-listed and no chat can call a model. No scheduler created. |
| Unauthenticated GET `tools models providers approvals conversations executions chat/status conversation` | 401 `No authorization token provided` |
| Unauthenticated POST `chat chat/cancel tools/call approvals/decide` | 401 |
| `OPTIONS /api/ws-ai/chat` preflight | 204 |
| Logs (`/aws/lambda/wecare-ai-workspace`, last 1 h) | 40 REPORT lines, 0 ERROR/Traceback/Exception/timeout |
| `/ws/ai/` | 200 (static shell; the Cognito sign-in gate runs client-side) |

Not verified: an authenticated Viewer/Operator session (no credentials available here), so the 403 for Viewer on `POST /ws-ai/chat` and the `models`/`approvals` bodies in runbook section 5 remain for the owner.

### Rollback (previous state: none of these resources existed)
1. Routes: delete the 24 route keys listed in `scripts/provision_ai_workspace.py` from API `zllr9lrg7j`, then integration `o6bqekq` (`aws apigatewayv2 delete-route / delete-integration`). Stage throttle entries for the 12 routes go with them.
2. Function: delete alias `live`, then function `wecare-ai-workspace`; remove its 24 `apigw-ai-workspace-*` permissions (deleted with the function).
3. Stack: `aws cloudformation delete-stack --stack-name wecare-ai-workspace` (removes role and log group).
4. Frontend: the page ships in deployment `a9sf6j2lo5`; the previous deployment is `xuzpdm0hwt`.
Soft rollback with no deletion: leave `ai.providersEnabled` unset; every `/ws-ai/*` call still requires an admin token.

## 5. abandoned-checkout (#4042)

| Check | Result |
|---|---|
| Unsigned `POST /api/razorpay-abandoned-checkout` | 401 `Invalid signature` |
| POST with a bogus `X-Razorpay-Signature` | 401 `Invalid signature` |
| Alias | `live` -> v4, deployed 17:05:19 UTC |
| Log events, last 24 h (event names only, no payloads) | 8 invocations. Before the fix (14:56 to 16:35 UTC): 3 `abandoned_checkout_received` with `signature` `unsigned` or `unverified`, accepted. After the fix: 5 rejections (4 `abandoned_signature_missing`, 1 `abandoned_signature_invalid`). Two of these 5 are this audit's own probes (17:35 UTC); the other 3 (17:05, 17:16 and 17:33 UTC, all `abandoned_signature_missing`) came from unknown senders. Source IPs are not logged, so Razorpay deliveries cannot be told apart from other callers. |
| Errors in 24 h | 0 |

If Razorpay is configured to deliver to this URL, check that the webhook secret in Razorpay matches the one the function reads; 3 unsigned rejections from other callers since 17:05 UTC is consistent with Razorpay not signing, or with other scanners.

## 6. Left for the owner

- Merge or reject #4056 (decides whether the next release publishes `wecare-google-mcp` from origin). Until then every release build fails after promotion.
- Authenticated check of `/ws/ai` and `/api/ws-ai/*` with a real staff token; configure `ai.*` rows only when ready for model spend.
- Confirm which actor deployed the AI Workspace stack at 17:29 UTC.
