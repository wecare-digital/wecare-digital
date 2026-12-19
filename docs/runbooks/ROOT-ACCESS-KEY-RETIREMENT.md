# Runbook: retire the AWS root access key (IAM AccountAccessKeysPresent = 1)

Status: prepared 19 Dec 2026. Nothing has been revoked, rotated or created. Every step that changes AWS
needs the account owner. Account 775261844268.

## 1. Evidence (metadata only; no key IDs, IPs or secrets recorded here)

| Source | Finding |
| --- | --- |
| `iam get-account-summary` | `AccountAccessKeysPresent` 1, `AccountMFAEnabled` 1, 4 users, 154 roles |
| `iam get-credential-report` | Root: password enabled, MFA active, access key 1 active, key 2 inactive. Key last used 2026-12-19 by service `aws-mcp` |
| CloudTrail `LookupEvents` (Username=root, us-east-1, last 3 days, first 1500 events) | 310 events signed by the long-term root key (`AKIA` prefix) from a workstation `aws-cli` and `Boto3` user agent, and the `aws-mcp` endpoint (`CallReadWriteTool`) |
| Same lookup, mutating calls | `lambda UpdateFunctionCode`, `UpdateFunctionConfiguration`, `PublishVersion`, `UpdateAlias`, `AddPermission`, plus read calls on CodeBuild, Amplify, Logs, API Gateway, Secrets Manager (`DescribeSecret`) |
| Same lookup, other events | 43 `kms Decrypt` events with a temporary `ASIA` root session from `lambda.amazonaws.com`. These are Lambda service use, not a key |

Conclusion: the root key is in active use for operator and agent work, including Lambda deploys. It is a dependency, not a leftover. Retiring it without a replacement would break those workflows.

Raw event files are kept in `.agents/tasks/task-wecare-final-hardening/evidence/` (`root-events.json`). Lookup shows the most recent events only; run the CloudTrail Lake or Athena query in section 3 for a full 90 day dependency list before approving.

## 2. Target state

| Need | Replacement (least privilege) |
| --- | --- |
| Release and Lambda deploys | Existing CodeBuild project `wecare-release-automation` service role (already the release path). Manual deploys go through the deploy lock (PR #3591) |
| Operator console and CLI | IAM Identity Center or a named IAM role with MFA, scoped per task |
| Agent and MCP sessions | `KiroAgentSandboxRole` (read-only) for audits. A separate write role for approved deploys, assumable only after owner approval, with `aws:MultiFactorAuthPresent` and a session duration of 1 hour |
| Billing and account tasks | Root password plus MFA in the console only, break-glass |

## 3. Owner steps (in order; each needs written approval)

1. Pull the full dependency list. Athena over the CloudTrail bucket (governed workgroup, 1 GiB scan limit stays): select `eventsource`, `eventname`, `useragent`, count where `useridentity.type = 'Root'` and `useridentity.accesskeyid` equals the root key, last 90 days. Group by `eventname`. Share only counts.
2. For each distinct caller (workstation, Boto3 scripts, `aws-mcp` clients), name an owner and map it to a role in section 2.
3. Create the replacement roles with CloudFormation under `infra/` through a normal PR. Limit actions to those seen in step 1 and resources to `wecare-*`. Require MFA for human assumption.
4. Move each caller to its role. Confirm in CloudTrail that the root key event count for that caller is zero for 7 days.
5. Deactivate the key, do not delete it. The owner signs in to the console as root with MFA and uses Security credentials > Access keys > Deactivate.
6. Watch 7 days. CloudTrail should show no `AccessDenied` or `InvalidClientTokenId` for the key from expected callers. Add a CloudWatch Events rule or metric filter on root key use if none exists (a new alarm, not a previously removed one).
7. If nothing broke, delete the key in the console. Confirm `AccountAccessKeysPresent` is 0.
8. Rollback during step 5 and 6: reactivate the key in the console. After deletion there is no rollback; create a role-based path instead of a new root key.

Never create a new root access key. Never paste key IDs or secrets into tickets, chat or this repository.

## 4. Do not do

- Do not revoke or rotate the key from an agent session. The key is in use by the people and tools that run releases.
- Do not delete the key before the 7 day inactive watch.
- Do not widen `KiroAgentSandboxRole` to write. Use the separate approved write role.

## 5. Verification after owner action

```
aws iam get-account-summary --query 'SummaryMap.AccountAccessKeysPresent'   # expect 0
aws iam get-credential-report                                              # root access_key_1_active false
```
