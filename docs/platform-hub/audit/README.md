# Platform audit (read-only), 2026-12-23

Documents in this folder come from live read-only calls against account 775261844268 (us-east-1) and the source at `origin/wecare.digital`.

| File | Content |
|---|---|
| `LAMBDA-REUSE-MATRIX.md` | Config, aliases, code hashes, provenance, role reach, routes for 16 functions |
| `DYNAMODB-REUSE-MATRIX.md` | Keys, GSIs, TTL, SSE, PITR, deletion protection, item counts for 82 tables |
| `PROVIDER-AUTH-MATRIX.md` | Authenticated read tests per provider |
| `API-AUTH-NONE-REVIEW.md` | Classification of the 388 routes with AuthorizationType NONE |
| `SECURITY-AND-COST-SNAPSHOT.md` | Security services, budgets, schedules, secrets inventory, 30-day cost |
| `SECURITY-GAP-REGISTER.md` | Gaps with evidence, priority, remediation and approval needs |
| `RCS-DLR-WEBHOOK-AUTH.md` | Sinch RCS callback HMAC, unverified-mode limits, fail-closed switch, owner commands (G-04) |
| `DASTAVEZ-LEGAL-AI-LIVE-ALIAS.md` | Dastavez pilot provenance (byte-identical to live), auth, `live` alias owner commands (G-13) |
| `DYNAMODB-LEAST-PRIVILEGE.md` | Scoped DynamoDB policies for three payment-path roles, derivation, two-phase rollout (G-07) |
| `WAF-CLOUDFRONT-ROLLOUT.md` | WAF web ACL for E3S985W8REDBY8, cost, rollout and rollback (G-06) |
| `SECURITY-SERVICES-COST-BENEFIT.md` | Inspector, Config, Security Hub cost-benefit and enable commands (G-08) |

## Re-running

Needs an SSO session (`aws sso login --profile wecare-admin`) and a Python venv with boto3. The scripts never print or save secret values.

```
export AWS_PROFILE=wecare-admin
python scripts/audit/secrets_inventory.py
python scripts/audit/lambda_matrix.py
python scripts/audit/lambda_artifact_diff.py
python scripts/audit/dynamodb_matrix.py
python scripts/audit/api_routes.py
python scripts/audit/api_none_review.py
python scripts/audit/api_probes.py              # unauthenticated GET / empty-body POST only
python scripts/audit/provider_read_tests.py     # --only meta,razorpay,openai,anthropic,bedrock,github,bing,plivo,sinch,amadeus
python scripts/audit/git_history_secret_exposure.py
python scripts/audit/security_cost_snapshot.py
python scripts/audit/render_matrices.py && python scripts/audit/render_api_review.py && python scripts/audit/render_snapshot.py
```

JSON output goes to `/tmp/audit-out` (override with `--out`). The render scripts read that folder. Lambda code provenance for the deploy-map functions: `python scripts/deploy_all_lambdas.py --dry-run <function...>` from a clean checkout of `origin/wecare.digital` (it uploads nothing).
