# AI Workspace read-only AWS tools

Module: `amplify/functions/integrations/ai-workspace/aw_aws_tools.py` (allow-lists in `aw_aws_allowlist.py`).
All tools are risk `read`, roles Admin and Operator. Nothing here is deployed or applied by the repository.

| Tool | Reads | MFA | Model-selectable |
|---|---|---|---|
| `ws.aws_lambda_list` | function names, runtime, memory, timeout | no | yes |
| `ws.aws_lambda_get_config` | configuration; env var NAMES only, never values or code | yes | yes |
| `ws.aws_apigw_describe` | routes, stages of two allow-listed APIs | no | yes |
| `ws.aws_cw_alarms` | alarms with an allow-listed name prefix | no | yes |
| `ws.aws_cw_metric_stats` | metric statistics (Lambda, DynamoDB, API Gateway) | no | yes |
| `ws.aws_logs_insights` | three fixed Logs Insights queries on allow-listed groups | yes | no (log text) |
| `ws.aws_ddb_list_tables`, `ws.aws_ddb_describe_table` | table metadata, never items | describe: yes | yes |
| `ws.aws_s3_list_buckets`, `ws.aws_s3_list_objects` | object metadata under `analytics/`, `infra/`, `ops/` of the allow-listed bucket | objects: yes | yes |
| `ws.aws_athena_describe`, `ws.aws_athena_run_named` | governed workgroup, named aggregate queries only | yes | yes |
| `ws.aws_glue_databases`, `ws.aws_glue_tables` | database `wecare_analytics` schema | no | yes |
| `ws.aws_events_buses`, `ws.aws_events_rules` | bus and rule state/schedule, no patterns or targets | no | yes |
| `ws.aws_scheduler_schedules` | schedule state and expression, never the target payload | no | yes |

Safeguards: a `ReadOnlyClient` wrapper exposes only the listed describe/list/get operations per service (`get_item`, `scan`, `get_object`, `invoke` do not exist for the tools); every resource name is checked against enumerated lists; AWS denial returns 403 `aws_access_denied`, other AWS failure 503 `aws_unavailable`, with only the AWS error code shown.

## Until the policy is applied
The tools are registered but each call returns 403 `aws_access_denied`. That is the intended fail-closed state.

## Owner steps (not run by anyone else)
The template `infra/ai-workspace-aws-tools.policy.json` uses the placeholder `ACCOUNT_ID`. Review it, then:

```
sed "s/ACCOUNT_ID/$(aws sts get-caller-identity --query Account --output text)/g" infra/ai-workspace-aws-tools.policy.json > /tmp/ai-workspace-aws-tools.policy.json
aws iam put-role-policy --role-name wecare-ai-workspace-role --policy-name ai-workspace-aws-read-tools --policy-document file:///tmp/ai-workspace-aws-tools.policy.json
```

Then deploy the Lambda as usual (`python scripts/deploy_all_lambdas.py` for `wecare-ai-workspace`); the new modules `aw_aws_tools.py`, `aw_aws_allowlist.py` and `ph_analytics.py` are included in its zip spec.
Caveat: `infra/ai-workspace.yml` owns the role's inline policy `ai-workspace-runtime`. A CloudFormation update of that stack may remove inline policies it does not define, so fold these statements into the template before the next stack update.
Rollback: `aws iam delete-role-policy --role-name wecare-ai-workspace-role --policy-name ai-workspace-aws-read-tools`.
Athena note: `AthenaReadsAnalyticsTablesData` lets Athena (running as the role) read the analytics table files, only under `secure/d/analytics/whatsapp/operational/`; the tools never read S3 objects directly.
