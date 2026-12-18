# VayuLok to Nano Climate: deployed-identifier migration plan (2026-12-18)

Status: plan only. Nothing here has been applied. No AWS or GCP write is part of this document.

Code and prose already say Nano Climate. The identifiers below still carry the legacy name `vayulok` because renaming them in place breaks production (the browser calls the route, the Lambda reads the env vars and secret, and Cloud Run is addressed by URL). Each stage is additive and reversible until Stage 6.

## Inventory (legacy deployed names)

| Kind | Legacy name | Proposed name |
|---|---|---|
| Lambda | `wecare-vayulok-environment` (`amplify/functions/core/vayulok-environment`) | `wecare-nano-climate-environment` |
| API route | `POST /vayulok/environment` | `POST /nano-climate/environment` |
| IAM role | `vayulok-environment-role` | `nano-climate-environment-role` |
| Env vars | `VAYULOK_*` (caps, EXT*), `NEXT_PUBLIC_VAYULOK_*` | `NANO_CLIMATE_*`, `NEXT_PUBLIC_NANO_CLIMATE_*` |
| Secrets | `VayuLokGoogleServerKey` and siblings | `NanoClimateGoogleServerKey` |
| DynamoDB | rate-limit and daily-cap tables | new tables with the new prefix |
| Cloud Run / dir | `gcp/vayulok-weather-insights` | `gcp/nano-climate-weather-insights` |
| Analytics events | `vayulok_*` | `nano_climate_*` |
| localStorage | `vayulok_recent_places_v*`, `vayulok-weather-history-cache-v2` | `nano_climate_*` |
| Config | `config/lambda-env-manifest.json`, `docs/continuity/*.json`, `scripts/audit_*`, `check_*` assertions | updated in step with each stage |
| Historical | `scripts/shop_express_register_20261102.json` | never changed (snapshot) |

## Stages

1. **Prepare (code only, no infra).** Make the handler read `NANO_CLIMATE_X` first and fall back to `VAYULOK_X` (dual-read). Same for the browser `NEXT_PUBLIC_*` vars. Add new analytics event names alongside old ones (emit both for one release). Read both localStorage keys, write the new one. Update check scripts to accept either name.
2. **Secrets.** Copy each `VayuLok*` secret value to the new `NanoClimate*` name (copy, never move). Grant the new role read access. Keep old secrets and policies.
3. **Tables.** Create new rate-limit and daily-cap DynamoDB tables with the same schema and TTL settings. Counters are short-lived (daily), so no data copy is needed. Point the new Lambda at them. Old tables stay in use by the old Lambda.
4. **Lambda and route alias.** Provision the new role and Lambda `wecare-nano-climate-environment` from the same package. Add `POST /nano-climate/environment` on the same API stage with the same throttle (2 rps, burst 4) and Origin allowlist. Keep the old route and Lambda live. Register the new names in `config/lambda-env-manifest.json`, `deploy_all_lambdas.py`, `audit_route_auth.py` and `audit_api_authorization_register.py`. Verify with the existing gateway checks against the new route.
5. **Cloud Run.** Rename the directory to `gcp/nano-climate-weather-insights` (update `cloudbuild.yaml`, `dependabot.yml`, check scripts). Deploy a new Cloud Run service beside the old one and compare responses. Update the public URL variable only after parity.
6. **Cutover.** Switch the frontend to the new route, Cloud Run URL and env var names in one release. Watch API Gateway 4xx/5xx, Lambda errors, daily-cap counters and Google billing for at least 7 days. Rollback is reverting the frontend release; the old stack is untouched.
7. **Cleanup (after the soak, with explicit owner approval).** Remove the old route, Lambda, role, env-var fallbacks, old event names, old tables and old secrets (schedule secret deletion with a recovery window). Remove the old Cloud Run service. Update the inventory and continuity docs.

## Gates and risks

- Every stage needs a separate owner-approved apply; this PR applies none.
- Do not delete or rename anything before Stage 7. The old route must keep working until the frontend cutover has soaked.
- Billing path: the Lambda calls Google Maps Platform with the account key. Confirm daily caps are enforced on the new tables before the new route is public.
- Region: AWS work stays in us-east-1.
