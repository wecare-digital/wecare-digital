# DynamoDB least privilege for three payment-path roles (G-07), 2026-12-24

Roles `wecare-inbound-whatsapp-role`, `wecare-whatsapp-business-api-role`, `wecare-razorpay-webhook-role` (stacks of the same names, templates `infra/*-role.yml`) each allowed 7 actions, including `Scan` and `DeleteItem`, on `table/stack-wecare-digital-*` and `/index/*`: all 82 tables. Live inline policies were compared with the templates on 2026-12-24 and match.

## Derivation
`scripts/audit/dynamodb_least_privilege_trace.py` (static, no AWS calls; `--policy` prints the groups):
1. walks the AST import closure of each handler (handler directory plus `lambda_utils`, including function-level imports): 93, 138 and 83 modules;
2. collects table names from string literals (`stack-wecare-digital-<Name>`) and from whole-word matches of the 82 live table names (catches names built from a prefix); the snapshot used is `scripts/audit/data/dynamodb-tables-20261224.json`;
3. collects `get_item/put_item/update_item/delete_item/query/scan/transact_write_items/...` calls per module and attributes each module's operations to every table that module names (an over-approximation, so the allow-list is never smaller than the code needs);
4. attributes `Scan`/`DeleteItem` also to modules that import a module containing those calls (generic helpers such as `dynamo_reads`), and adds three scans whose table is passed in by the caller (`staff_record_search.search_page` on FlowSubmissionTable, `template_flow_sync.reconcile` on WhatsAppTemplateFlowMappingTable, `customer_order_link` on OrderTable);
5. drops `CustomersTable` and `inbound-dlq`: named in code, absent from the account.
Cross-check: every `stack-wecare-digital-*` value in each live function's environment variables is inside the generated read/write list.

| Role | Old | Read/write (+index) | Scan | DeleteItem |
|---|---|---|---|---|
| inbound-whatsapp | 82 tables | 40 | 15 | 16 |
| whatsapp-business-api | 82 | 36 | 12 | 17 |
| razorpay-webhook | 82 | 26 | 11 | 11 |
Read/write = `GetItem, PutItem, UpdateItem, Query, ConditionCheckItem`. `TransactWriteItems` needs no action of its own; it is authorised by the per-table Put/Update/Delete/ConditionCheck. Not granted anywhere any more: StaffSessions, IdentityClaims on razorpay, the audit/CRM tables the function never reaches, etc. (full lists are in the templates).

## Change in the templates
The ARN lists exceed the 10,240-character inline limit, so they are customer-managed policies in the same stack (`TablesPolicy1..N`, each under 6,144 characters, checked by test). The legacy wildcard stays behind a parameter so the first deploy changes nothing at runtime: `KeepWildcardTables` (default `true`). Setting it `false` removes the wildcard inline statement and leaves only the scoped policies.
`tests/python/security/test_dynamodb_least_privilege.py` regenerates the policy from source and fails if the template lacks a table/Scan/Delete the code now reaches, if a managed policy would exceed the IAM limit, or if a wildcard appears outside the switch.

## Residual risk
Static analysis cannot see a table name assembled at runtime from data, or a module loaded by `importlib`. Hence the two phases, with the wildcard kept as an instant rollback, and the post-checks below. A table created later must be added to the template (the test catches it when it appears in code).

## Owner commands (NOT run; payment-path IAM needs owner approval). Do inbound-whatsapp, then whatsapp-business-api, then razorpay-webhook.
```bash
export AWS_PROFILE=wecare-admin AWS_REGION=us-east-1
S=wecare-razorpay-webhook-role; T=infra/razorpay-webhook-role.yml     # repeat per role
# phase 1: add scoped policies, keep the wildcard (no runtime change)
aws cloudformation create-change-set --stack-name $S --change-set-name scoped-ddb-1 --template-body file://$T \
  --capabilities CAPABILITY_NAMED_IAM --parameters ParameterKey=KeepWildcardTables,ParameterValue=true
aws cloudformation describe-change-set --stack-name $S --change-set-name scoped-ddb-1 \
  --query 'Changes[].ResourceChange.[Action,LogicalResourceId,Replacement]' --output table   # expect only Add TablesPolicy*
aws cloudformation execute-change-set --stack-name $S --change-set-name scoped-ddb-1
# exercise the function (a test payment / test WhatsApp message), then phase 2: drop the wildcard
aws cloudformation create-change-set --stack-name $S --change-set-name scoped-ddb-2 --template-body file://$T \
  --capabilities CAPABILITY_NAMED_IAM --parameters ParameterKey=KeepWildcardTables,ParameterValue=false
aws cloudformation execute-change-set --stack-name $S --change-set-name scoped-ddb-2
# verify: policy simulation (expect allowed for a used table, implicitDeny for an unrelated one)
R=arn:aws:iam::775261844268:role/wecare-razorpay-webhook-role
aws iam simulate-principal-policy --policy-source-arn $R --action-names dynamodb:UpdateItem \
  --resource-arns arn:aws:dynamodb:us-east-1:775261844268:table/stack-wecare-digital-PaymentsTable \
  arn:aws:dynamodb:us-east-1:775261844268:table/stack-wecare-digital-StaffSessions \
  --query 'EvaluationResults[].[EvalResourceName,EvalDecision]' --output table
# watch for regressions for the next day
aws logs start-live-tail --log-group-identifiers arn:aws:logs:us-east-1:775261844268:log-group:/aws/lambda/wecare-razorpay-webhook --log-event-filter-pattern '"AccessDeniedException"'
# rollback (seconds, no function change): restore the wildcard
aws cloudformation update-stack --stack-name $S --template-body file://$T --capabilities CAPABILITY_NAMED_IAM \
  --parameters ParameterKey=KeepWildcardTables,ParameterValue=true
```
