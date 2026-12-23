# Dastavez legal-AI pilot: provenance, auth and `live` alias (G-13), 2026-12-24

Function `wecare-dastavez-sonnet-Draft-updnGsllz0DD`, route `POST /dastavez/legal/ai` on HTTP API `zllr9lrg7j` (route `drqvsko`, integration `xokb4qs`), stack `wecare-dastavez-sonnet`.

## Provenance (correction to the 2026-12-23 audit)
The audit reported "no source in this repo". Source exists: `scripts/dastavez_pilot/{handler.py,stack.py,test_pilot.py}`. `stack.py` renders the CloudFormation stack, concatenating `lambda_utils/customer_auth.py`, `lambda_utils/ecommerce/reference_ids.py` and `handler.py` into an inline `ZipFile` (no zip artifact, no layer). That is why the function name has a generated suffix and no `deploy_all_lambdas.py` entry.

Verified 2026-12-24 against the account:
- Live `$LATEST` `CodeSha256` `l7NXiUubkh8Mj8vxCFfgU3biKotgOx9KjQm14u3z6Mc=` (8,792-byte zip, one file `index.py`, modified 2026-12-23T04:46:11Z). Hashing the downloaded zip gives that value.
- `index.py` from that zip is **byte-identical** to `stack.code()` rendered from this tree (`cmp`: equal) and to the `ZipFile` in the deployed stack template (`aws cloudformation get-template`). sha256 `a3e7d905...f1471`.
- Resources `Usage`, `Draft`, `Integration`, `Invoke`, `Route` in the repo template equal the deployed template. `Role` differs: the live role has `AWSLambdaBasicExecutionRole` attached by hand (the repo template declares it; applying the repo template fixes that drift).
- Secret scan of `index.py`: no secrets. The only literals are the public Cognito customer pool id and app client id.

An earlier cancelled run copied the live code into `amplify/functions/core/dastavez-legal-ai/`. That second copy was dropped: two sources for one artifact would drift. The tests now exercise `stack.code()`, i.e. what Lambda runs.

## Authentication (code + tests: `tests/python/legal/test_dastavez_legal_ai_auth.py`)
`handler` -> `authenticate(event)`; every failure is `401 {"error":"signin"}`:
1. bearer token required; 2. offline screen: three-part JWT, `iss` = customer pool `us-east-1_46ULYuukt`, `client_id` = customer app client, `token_use=access`, unexpired; 3. Cognito `GetUser` proves the token is live; 4. `iss` re-checked against the customer pool; 5. identity is the Cognito `sub`, which must be a lowercase UUID.
Staff-pool tokens ("wrong role"), ID tokens, foreign-client tokens, expired tokens, revoked tokens, junk and a missing token are refused (junk never reaches Cognito). A valid customer is admitted under atomic quotas: 100 calls/day overall, 2 per customer/day (`409` beyond). The body is never persisted or logged. The gateway route is `AuthorizationType=NONE` like all other routes; the check is in the handler.

## Remaining gaps
No `live` alias or published version (an edit to `$LATEST` is instantly live), no reserved concurrency (spend bounded by the 100/day cap), runtime `python3.15` (confirm intended).

## Owner commands (NOT run)
Preferred, keeps CloudFormation authoritative (`stack.py --live-alias` adds a `Version<hash>` + `live` alias, points the integration and invoke permission at the alias; default output is unchanged and still equals the deployed template):
```bash
export AWS_PROFILE=wecare-admin AWS_REGION=us-east-1
python3 scripts/dastavez_pilot/stack.py --live-alias > /tmp/dastavez-live-alias.json
aws cloudformation create-change-set --stack-name wecare-dastavez-sonnet --change-set-name live-alias-20261224 \
  --template-body file:///tmp/dastavez-live-alias.json --capabilities CAPABILITY_IAM
aws cloudformation describe-change-set --stack-name wecare-dastavez-sonnet --change-set-name live-alias-20261224 \
  --query 'Changes[].ResourceChange.[Action,LogicalResourceId,Replacement]' --output table
# expect: add Version<hash>, add Live, modify Integration, replace Invoke, modify Role (managed policy attach is already live)
aws cloudformation execute-change-set --stack-name wecare-dastavez-sonnet --change-set-name live-alias-20261224
aws lambda get-alias --function-name wecare-dastavez-sonnet-Draft-updnGsllz0DD --name live
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<api-domain>/dastavez/legal/ai -H 'content-type: application/json' -d '{}'   # 401
# rollback: re-run create-change-set/execute with the default `python3 scripts/dastavez_pilot/stack.py` output
```
Alternative without CloudFormation (creates drift the next stack update will revert):
```bash
F=wecare-dastavez-sonnet-Draft-updnGsllz0DD
aws lambda get-function-configuration --function-name $F --query CodeSha256 --output text   # expect l7NXiUub...
V=$(aws lambda publish-version --function-name $F --description "audited 2026-12-24" --query Version --output text)
aws lambda create-alias --function-name $F --name live --function-version "$V"
aws lambda add-permission --function-name $F --qualifier live --statement-id dastavez-apigw-live \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-account 775261844268 \
  --source-arn "arn:aws:execute-api:us-east-1:775261844268:zllr9lrg7j/prod/POST/dastavez/legal/ai"
aws apigatewayv2 update-integration --api-id zllr9lrg7j --integration-id xokb4qs \
  --integration-uri "arn:aws:lambda:us-east-1:775261844268:function:${F}:live"
# rollback: --integration-uri "arn:aws:lambda:us-east-1:775261844268:function:${F}"
```
Optional: `aws lambda put-function-concurrency --function-name $F --reserved-concurrent-executions 5`.
