#!/usr/bin/env python3
"""IAM simulation for wecare-ai-workspace-role with exact resource ARNs and DynamoDB context keys.

Each case names the action, the exact ARN, and the attributes the code really sends (projection + filter + key
condition). A negative control (one attribute outside the allowlist) must come back implicitDeny, otherwise the
simulation is not exercising the condition and its 'allowed' results prove nothing. Read-only; no secrets.
Usage: python scripts/simulate_ai_workspace_iam.py [--profile wecare-admin] [--role wecare-ai-workspace-role]
"""
import argparse
import json
import sys
import boto3
ACCT, REGION = "775261844268", "us-east-1"
T = "arn:aws:dynamodb:%s:%s:table/stack-wecare-digital-" % (REGION, ACCT)
def ctx(attrs=None, leading=None, select="SPECIFIC_ATTRIBUTES"):
    out = []
    if attrs is not None:
        out.append({"ContextKeyName": "dynamodb:Attributes", "ContextKeyType": "stringList", "ContextKeyValues": list(attrs)})
        out.append({"ContextKeyName": "dynamodb:Select", "ContextKeyType": "string", "ContextKeyValues": [select]})
    if leading is not None:
        out.append({"ContextKeyName": "dynamodb:LeadingKeys", "ContextKeyType": "stringList", "ContextKeyValues": list(leading)})
    return out
AUDIT_Q = ["userId", "resourceType", "timestamp", "details", "resourceId"]            # Query: key condition + filter + projection
APPR = ["planHash", "id", "kind", "status", "requester", "tenant", "tool", "risk", "argsSha256", "resources", "createdAt",
        "expiresAt", "approver", "decidedAt", "consumedAt", "summary"]
CONV = ["id", "kind", "userId", "title", "messages", "msgCount", "updatedAt", "status", "model", "costMicroUsd"]
# (label, action, resource, context, expected)
CASES = [
    ("executions: audit index Query as coded", "dynamodb:Query", T + "AuditLogsTable/index/userId-timestamp-index", ctx(AUDIT_Q), "allowed"),
    ("executions: audit index Query + unlisted attr  [negative control]", "dynamodb:Query", T + "AuditLogsTable/index/userId-timestamp-index", ctx(AUDIT_Q + ["ipAddress"]), "implicitDeny"),
    ("executions: audit table Scan fallback as coded", "dynamodb:Scan", T + "AuditLogsTable", ctx(AUDIT_Q), "allowed"),
    ("executions: audit table Scan + unlisted attr  [negative control]", "dynamodb:Scan", T + "AuditLogsTable", ctx(AUDIT_Q + ["ipAddress"]), "implicitDeny"),
    ("approvals: index Query, fields incl. argsView", "dynamodb:Query", T + "AgentApprovalsTable/index/kind-createdAt-index", ctx(APPR + ["kind", "argsView"]), "allowed"),
    ("approvals: Scan fallback, fields incl. argsView", "dynamodb:Scan", T + "AgentApprovalsTable", ctx(APPR + ["argsView"]), "allowed"),
    ("approvals: Scan without argsView (live code today)", "dynamodb:Scan", T + "AgentApprovalsTable", ctx(APPR), "allowed"),
    ("approvals: Scan + unlisted attr  [negative control]", "dynamodb:Scan", T + "AgentApprovalsTable", ctx(APPR + ["secretField"]), "implicitDeny"),
    ("conversations: index Query", "dynamodb:Query", T + "AIInteractionsTable/index/userId-updatedAt-index", ctx(CONV), "allowed"),
    ("conversations: Scan + userId filter", "dynamodb:Scan", T + "AIInteractionsTable", ctx(CONV), "allowed"),
    ("conversations: Scan + unlisted attr [negative control]", "dynamodb:Scan", T + "AIInteractionsTable", ctx(CONV + ["params"]), "implicitDeny"),
    ("config: GetItem ai.models", "dynamodb:GetItem", T + "SystemConfigTable", ctx(leading=["ai.models"]), "allowed"),
    ("config: GetItem non-ai key [negative control]", "dynamodb:GetItem", T + "SystemConfigTable", ctx(leading=["site.secret"]), "implicitDeny"),
    ("chat: PutItem request row", "dynamodb:PutItem", T + "AIInteractionsTable", ctx(leading=["aiws#req#x"]), "allowed"),
    ("ledger: UpdateItem budget counter", "dynamodb:UpdateItem", T + "RateLimitTable", ctx(leading=["aiws:budget:all:20261224"]), "allowed"),
    ("audit: PutItem", "dynamodb:PutItem", T + "AuditLogsTable", [], "allowed"),
    ("secret: GetSecretValue openai", "secretsmanager:GetSecretValue", "arn:aws:secretsmanager:%s:%s:secret:wecare/ai/openai-AbCdEf" % (REGION, ACCT), [], "allowed"),
    ("secret: GetSecretValue other  [negative control]", "secretsmanager:GetSecretValue", "arn:aws:secretsmanager:%s:%s:secret:wecare/razorpay-AbCdEf" % (REGION, ACCT), [], "implicitDeny"),
    ("bedrock: InvokeModel inference profile", "bedrock:InvokeModel", "arn:aws:bedrock:%s:%s:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0" % (REGION, ACCT), [], "allowed"),
    ("bedrock: InvokeModel foundation model us-east-2", "bedrock:InvokeModel", "arn:aws:bedrock:us-east-2::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0", [], "allowed"),
    ("bedrock: Stream foundation model us-west-2", "bedrock:InvokeModelWithResponseStream", "arn:aws:bedrock:us-west-2::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0", [], "allowed"),
]
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--profile")
    ap.add_argument("--role", default="wecare-ai-workspace-role")
    a = ap.parse_args()
    iam = boto3.Session(profile_name=a.profile, region_name=REGION).client("iam")
    arn = "arn:aws:iam::%s:role/%s" % (ACCT, a.role)
    bad = 0
    for label, action, res, context, want in CASES:
        r = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action], ResourceArns=[res], ContextEntries=context)["EvaluationResults"][0]
        got = r["EvalDecision"]
        rs = r.get("ResourceSpecificResults") or []
        miss = r.get("MissingContextValues")
        ok = got == want
        bad += 0 if ok else 1
        print("%-4s %-58s got=%-12s want=%-12s res=%s missing=%s" % ("ok" if ok else "FAIL", label, got, want,
              [x["EvalResourceDecision"] for x in rs], miss or []))
    print("%d mismatches" % bad)
    return 1 if bad else 0
if __name__ == "__main__":
    sys.exit(main())
