# Sinch RCS delivery callbacks: signature verification (G-04), 2026-12-24

Route `POST /webhook/sinch-rcs` -> `wecare-rcs-dlr` (`amplify/functions/messaging/rcs-dlr/handler.py`).

## Contract used
Sinch Conversation API callbacks, section "HMAC" (https://developers.sinch.com/docs/conversation/callbacks, fetched 2026-12-24). A webhook with a `secret` set sends `x-sinch-webhook-signature`, `-nonce`, `-timestamp` and `-algorithm` (HmacSHA256). The signature is `base64(HMAC_SHA256(secret, rawBody + "." + nonce + "." + timestamp))`, computed over the raw body before any JSON parsing. `lambda_utils/sinch_signature.py` implements exactly this with a constant-time compare and a 15 minute timestamp window; the handler passes it the unparsed body.

## Behaviour now
| Secret state | Result |
|---|---|
| `webhook_secret` present, signature valid | processed (delivery, inbound, opt-in/out) |
| `webhook_secret` present, signature missing/wrong/stale/tampered | `401`, nothing written, `WECARE/RcsDlr SignatureRejected` metric |
| Secrets Manager read failed (secret state unknown) | `503`, never downgraded to unverified (new) |
| no `webhook_secret` (today) | only `MESSAGE_DELIVERY` is processed; it can only update the status of a message row that already exists, under the monotonic guard, and never writes the contacts table (a forged `FAILED` cannot mark a customer RCS-unreachable). Any other event type: `503`. Logs `rcs_dlr_unverified_callback` and emits `UnverifiedCallback` |
| no secret and `RCS_DLR_REQUIRE_SIGNATURE=true` | every POST `503` (fail closed), `UnverifiedRefused` metric |

Tests: `tests/python/messaging/test_rcs_dlr_signature.py` (valid, five negative mutations, unreadable secret, unverified mode, fail-closed flag, health probe, direct invoke).

Residual risk until the secret exists: anyone who knows a Sinch `message_id` can forge a status change on that one row (DELIVERED/FAILED/READ). Message ids are not guessable, and the guard stops status regression.

## Owner commands (NOT run; Lambda deploy and secret changes are owner actions)
Order matters: Sinch first, then the secret, then the flag. Storing the secret before Sinch signs would make every real callback `401` until Sinch is updated.
```bash
export AWS_PROFILE=wecare-admin AWS_REGION=us-east-1
# 0. ship the handler (from a clean checkout of origin/wecare.digital after this PR merges)
python scripts/deploy_all_lambdas.py wecare-rcs-dlr --dry-run && python scripts/deploy_all_lambdas.py wecare-rcs-dlr

# 1. generate the secret and set it on the Sinch webhook (Sinch Dashboard -> Conversation API -> your app -> Webhooks,
#    or PATCH /v1/projects/{project_id}/webhooks/{webhook_id}?update_mask=secret with {"secret": "..."}).
SECRET=$(openssl rand -base64 32)

# 2. store it next to the existing keys (does not print values)
CUR=$(aws secretsmanager get-secret-value --secret-id wecare/sinch/rcs --query SecretString --output text)
aws secretsmanager put-secret-value --secret-id wecare/sinch/rcs \
  --secret-string "$(jq -c --arg s "$SECRET" '. + {webhook_secret: $s}' <<<"$CUR")" >/dev/null

# 3. fail closed from now on, and recycle sandboxes (the handler caches the secret per sandbox).
#    update-function-configuration REPLACES the environment, so merge:
ENVJSON=$(aws lambda get-function-configuration --function-name wecare-rcs-dlr --query Environment.Variables --output json \
  | jq -c '{Variables: (. + {RCS_DLR_REQUIRE_SIGNATURE: "true"})}')
aws lambda update-function-configuration --function-name wecare-rcs-dlr --environment "$ENVJSON" >/dev/null
aws lambda wait function-updated --function-name wecare-rcs-dlr
V=$(aws lambda publish-version --function-name wecare-rcs-dlr --query Version --output text)
PREV=$(aws lambda get-alias --function-name wecare-rcs-dlr --name live --query FunctionVersion --output text)
aws lambda update-alias --function-name wecare-rcs-dlr --name live --function-version "$V"

# 4. verify: an unsigned POST must now be 401, and the CloudWatch metric UnverifiedCallback must stop.
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<api-domain>/webhook/sinch-rcs -d '{}'

# rollback
aws lambda update-alias --function-name wecare-rcs-dlr --name live --function-version "$PREV"
```
