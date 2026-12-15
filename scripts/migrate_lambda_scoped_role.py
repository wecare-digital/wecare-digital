#!/usr/bin/env python3
"""Move one Lambda function off the shared `wecare-digital-lambda-role` onto its own
least-privilege execution role, without changing its code.

Each function's grant is written down in MANIFEST below, derived from the code the package
actually reaches (handler directory plus the lambda_utils modules it imports). Add a
function here only after that review; nothing is inferred at run time.

Steps, per function (all refuse to continue on any mismatch):
1. plan      : print the role, policy and current live version; no writes.
2. simulate  : create/refresh the role and its inline policy, then IAM-simulate every
               allowed action (must be allowed) and a set of shared-role actions the
               function must NOT keep (must be denied). Function untouched.
3. apply     : point $LATEST at the new role, publish a version whose CodeSha256 equals
               the live one, invoke that version with a harmless unauthenticated probe,
               then move the `live` alias. Prints the exact rollback command.

Rollback: aws lambda update-alias --function-name <fn> --name live --function-version <old>
(and update-function-configuration --role <shared role ARN> to restore $LATEST).

Usage:
  python scripts/migrate_lambda_scoped_role.py plan|simulate|apply|verify <function> [...]
"""
from __future__ import annotations

import argparse
import json
import sys
import time

import boto3
from botocore.exceptions import ClientError

REGION = "us-east-1"
ACCOUNT = "775261844268"
SHARED_ROLE = f"arn:aws:iam::{ACCOUNT}:role/wecare-digital-lambda-role"
STAFF_POOL = f"arn:aws:cognito-idp:{REGION}:{ACCOUNT}:userpool/us-east-1_cSx0RHCIR"
POLICY_NAME = "function-scoped-access"

XRAY = {"Sid": "XRayWrite", "Effect": "Allow",
        "Action": ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "Resource": "*"}
STAFF_AUTH = {"Sid": "StaffPoolAuthorisation", "Effect": "Allow",
              "Action": ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"],
              "Resource": STAFF_POOL}

def api_probe(path: str) -> dict:
    """An unauthenticated API Gateway-shaped GET. It must carry an API Gateway request context:
    require_auth() treats an event without one as an internal Lambda-to-Lambda call and skips auth."""
    return {"httpMethod": "GET", "path": path, "headers": {},
            "requestContext": {"apiId": "zllr9lrg7j", "domainName": "probe.invalid",
                               "http": {"method": "GET", "sourceIp": "192.0.2.1", "path": path}}}


# Reviewed 11 Dec 2026. Both reach only lambda_utils.middleware/customer_auth/response/
# logging/validation: cognito get_user(AccessToken) (no IAM needed), admin_list_groups_for_user
# and admin_get_user on the staff pool. No DynamoDB, S3, secrets, SQS or Lambda calls; no async
# destination, DLQ, VPC or event-source mapping. Tracing is Active.
MANIFEST: dict[str, dict] = {
    "wecare-auth-middleware": {"statements": [STAFF_AUTH, XRAY],
                               "probe": api_probe("/auth/verify")},
    "wecare-faq-handler": {"statements": [STAFF_AUTH, XRAY],
                           "probe": api_probe("/faq")},
    # Reviewed 15 Dec 2026. handler.py + lambda_utils middleware/http_path/response/logging only.
    # GET scans VoiceCDRTable; Admin-only DELETE clear-logs uses batch_writer (BatchWriteItem).
    # ADMIN_MFA_REQUIRED=true, so middleware also calls admin_get_user. No S3, secrets, SQS,
    # Lambda invoke, DLQ, async destination or event-source mapping.
    "wecare-voice-cdr-read": {"statements": [
        {"Sid": "VoiceCdrTable", "Effect": "Allow", "Action": ["dynamodb:Scan", "dynamodb:BatchWriteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-VoiceCDRTable"},
        STAFF_AUTH, XRAY], "probe": api_probe("/voice-cdr-read")},
    # Reviewed 15 Dec 2026. handler.py + the same four lambda_utils modules. Read-only Scan of
    # WhatsAppOutboundTable for template statistics; nothing else.
    "wecare-template-analytics": {"statements": [
        {"Sid": "OutboundTableRead", "Effect": "Allow", "Action": ["dynamodb:Scan"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppOutboundTable"},
        STAFF_AUTH, XRAY], "probe": api_probe("/templates/analytics")},
    # Reviewed 15 Dec 2026. handler.py + lambda_utils audit/masking/middleware/response/logging.
    # Rules CRUD on AutomationRulesTable; record_audit appends to AuditLogsTable. No S3,
    # secrets, SQS, Lambda invoke, DLQ, async destination or event-source mapping.
    "wecare-automation-rules": {"statements": [
        {"Sid": "RulesTable", "Effect": "Allow",
         "Action": ["dynamodb:Scan", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-AutomationRulesTable"},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-AuditLogsTable"},
        STAFF_AUTH, XRAY], "probe": api_probe("/automation/rules")},
    # Reviewed 15 Dec 2026. Admin-only. AWS Health describe_events and Trusted Advisor
    # check/summary reads; neither API supports resource-level permissions.
    "wecare-billing": {"statements": [
        {"Sid": "HealthAndTrustedAdvisorRead", "Effect": "Allow",
         "Action": ["health:DescribeEvents", "support:DescribeTrustedAdvisorChecks",
                    "support:DescribeTrustedAdvisorCheckSummaries"], "Resource": "*"},
        STAFF_AUTH, XRAY], "probe": api_probe("/billing")},
    # Reviewed 15 Dec 2026. handler.py + lambda_utils crm/{keys,states,entities,service,store},
    # contact_key, payment_status, middleware/response/logging. Five Crm* tables (get/put/update/
    # query on their GSIs; no delete or batch call exists in crm/store.py), ContactsTable get_item,
    # PaymentsTable get_item, InvoicesTable query on contactId-index. No S3, secrets, SQS, Lambda
    # invoke, DLQ, async destination, event-source mapping or CMK-encrypted table.
    "wecare-crm": {"statements": [
        *[{"Sid": f"{t}Rw", "Effect": "Allow",
           "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
           "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-{t}"}
          for t in ("CrmPipelines", "CrmStages", "CrmLeads", "CrmOpportunities", "CrmActivities")],
        *[{"Sid": f"{t}Index", "Effect": "Allow", "Action": ["dynamodb:Query"],
           "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-{t}/index/*"}
          for t in ("CrmPipelines", "CrmStages", "CrmLeads", "CrmOpportunities", "CrmActivities")],
        *[{"Sid": f"{t}Get", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
           "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-{t}"}
          for t in ("ContactsTable", "PaymentsTable")],
        {"Sid": "InvoiceByContact", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-InvoicesTable/index/contactId-index"},
        STAFF_AUTH, XRAY], "probe": api_probe("/crm/pipelines")},
    # Reviewed 15 Dec 2026. handler.py + lambda_utils crm/{store,service,keys,states,entities},
    # contact_key, payment_status, identity.provenance, middleware, response, logging. CRM store:
    # Put/Get/Update and index Query on the five Crm* tables (no Scan, Delete, batch or
    # transaction). Handler: Contacts GetItem, Invoices Query on contactId-index, Payments GetItem.
    "wecare-crm": {"statements": [
        {"Sid": "CrmTables", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"],
         "Resource": [f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-Crm{t}"
                      for t in ("Pipelines", "Stages", "Leads", "Opportunities", "Activities")]
                     + [f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-Crm{t}/index/*"
                        for t in ("Pipelines", "Stages", "Leads", "Opportunities", "Activities")]},
        {"Sid": "CustomerContextRead", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": [f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable",
                      f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PaymentsTable"]},
        {"Sid": "InvoicesByContact", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-InvoicesTable/index/contactId-index"},
        STAFF_AUTH, XRAY], "probe": api_probe("/crm/pipelines")},
    # Reviewed 15 Dec 2026. handler.py + lambda_utils middleware/response/logging/privacy/
    # message_store. require_auth on API events; ContactsTable get_item; SES send_email from
    # noreply@wecare.digital (domain identity, default configuration set wecare-digital);
    # put_message writes the canonical MessagesTable. No S3, secrets, SQS, Lambda invoke, DLQ,
    # async destination or event-source mapping.
    "wecare-outbound-email": {"statements": [
        {"Sid": "ContactRead", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"},
        {"Sid": "MessageWrite", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"},
        {"Sid": "SesSendDomainIdentity", "Effect": "Allow", "Action": ["ses:SendEmail"],
         "Resource": f"arn:aws:ses:{REGION}:{ACCOUNT}:identity/wecare.digital"},
        {"Sid": "SesSendConfigurationSet", "Effect": "Allow", "Action": ["ses:SendEmail"],
         "Resource": f"arn:aws:ses:{REGION}:{ACCOUNT}:configuration-set/wecare-digital"},
        STAFF_AUTH, XRAY], "probe": api_probe("/email/send")},
    # Reviewed 15 Dec 2026. handler.py + lambda_utils media_paths/middleware/response/logging.
    # Operator-only POSTs write generated catalogue art and flag PNGs; the Viewer SVG preview
    # makes no AWS call. Outbound HTTPS fetch only (no IAM). No other AWS service.
    "wecare-product-image-gen": {"statements": [
        {"Sid": "GeneratedImageWrites", "Effect": "Allow", "Action": ["s3:PutObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/catalog-deploy/catalog-media/generated/*",
                      "arn:aws:s3:::wecare-digital-get/o/stream/media/m/flags/*"]},
        STAFF_AUTH, XRAY], "probe": api_probe("/store/preview-product-image")},
    # Already migrated with candidate and live read-only fixture checks.
    "wecare-payments-read": {"verify_only": True, "probe": api_probe("/payments")},
    "wecare-scheduled-messages": {"verify_only": True, "probe": api_probe("/scheduled")},
    # Push provider is not configured; do not activate token writes or SNS publishing.
    "wecare-push-notifications": {"verify_only": True, "probe": api_probe("/push/devices")},
    # Runtime-only role verified 15 Dec; no token mint or provider operation.
    "wecare-pstn-softphone": {"verify_only": True, "probe": api_probe("/pstn/session")},
    # Never invoke refresh or provider callbacks in this verifier.
    "wecare-partner-token-refresh": {"verify_only": True, "unqualified": True},
    "wecare-plivo-answer": {"verify_only": True},
    # Already migrated; read-only verification only. Never exercise provider sends or replay.
    "wecare-voice-aws": {"verify_only": True, "probe": api_probe("/voice-aws/calls")},
    "wecare-rcs-send": {"verify_only": True, "probe": api_probe("/rcs/send")},
    "wecare-dlq-replay": {"verify_only": True, "probe": api_probe("/dlq")},
    "wecare-outbound-sms": {"verify_only": True, "probe": api_probe("/sms/send")},
    "wecare-sms-aws": {"verify_only": True, "probe": api_probe("/sms-aws/templates")},
    "wecare-rcs-dlr": {"verify_only": True, "probe": api_probe("/webhook/sinch-rcs")},
    # Verified runtime-only migrations on 15 Dec 2026. Never invoke scheduled cleanup,
    # provider writes or bulk control operations as probes. Positive acceptance is separate.
    "wecare-media-cleanup": {"verify_only": True, "probe": api_probe("/media/cleanup")},
    "wecare-catalog-management": {"verify_only": True, "probe": api_probe("/catalog/products")},
    "wecare-marketing-ads": {"verify_only": True, "probe": api_probe("/marketing-ads")},
    "wecare-bulk-job-control": {"verify_only": True, "probe": api_probe("/bulk/control")},
    "wecare-conversation-meta": {"verify_only": True, "probe": api_probe("/inbox/meta")},
    "stack-wecare-url-shortener": {"verify_only": True, "probe": api_probe("/links")},
}

# Actions the shared role grants that a migrated function must no longer have.
MUST_DENY = [
    ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/razorpay-AbCdEf"),
    ("dynamodb:GetItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/base-wecare-digital-ContactsTable"),
    ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/x"),
    ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-secure-files"),
    ("logs:PutLogEvents", f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-checkout:log-stream:x"),
]

session = boto3.session.Session(region_name=REGION)
iam = session.client("iam")
lam = session.client("lambda")


def role_name(fn: str) -> str:
    return f"{fn}-scoped-role"


def payment_reader_policy() -> dict:
    table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PaymentsTable"
    group = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-payments-read"
    return {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Scan"], "Resource": table},
        {"Effect": "Allow", "Action": "dynamodb:Query", "Resource": table + "/index/paymentId-index"},
        {"Effect": "Allow", "Action": "cognito-idp:AdminListGroupsForUser", "Resource": STAFF_POOL},
        {"Effect": "Allow", "Action": "logs:CreateLogGroup", "Resource": group},
        {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": group + ":*"},
        {"Effect": "Allow", "Action": ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "Resource": "*"},
    ]}


def conversation_meta_policy() -> dict:
    meta = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ConversationMetaTable"
    audit = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-AuditLogsTable"
    logs = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-conversation-meta"
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "ConversationMeta", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem"], "Resource": meta},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": "dynamodb:PutItem", "Resource": audit},
        {"Sid": "StaffRoleLookup", "Effect": "Allow", "Action": "cognito-idp:AdminListGroupsForUser", "Resource": STAFF_POOL},
        {"Sid": "OwnLogGroup", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": logs + ":*"},
        {"Sid": "XRayWrite", "Effect": "Allow", "Action": ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "Resource": "*"},
    ]}


def shortener_policy() -> dict:
    links = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ShortLinksTable"
    clicks = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-LinkClicksTable"
    logs = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/stack-wecare-url-shortener"
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "LinkLifecycle", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem", "dynamodb:UpdateItem"], "Resource": links},
        {"Sid": "LinkClicks", "Effect": "Allow", "Action": ["dynamodb:Query", "dynamodb:PutItem"], "Resource": clicks},
        {"Sid": "StaffRoleLookup", "Effect": "Allow", "Action": ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"], "Resource": STAFF_POOL},
        {"Sid": "OwnLogGroup", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": logs + ":*"},
        {"Sid": "XRayWrite", "Effect": "Allow", "Action": ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "Resource": "*"},
    ]}


def scheduled_messages_policy() -> dict:
    scheduled = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ScheduledMessagesTable"
    contacts = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"
    lambda_prefix = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:"
    queue_prefix = f"arn:aws:sqs:{REGION}:{ACCOUNT}:"
    logs = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-scheduled-messages"
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "ScheduledRows", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem", "dynamodb:UpdateItem"], "Resource": scheduled},
        {"Sid": "DueAndStatusIndex", "Effect": "Allow", "Action": ["dynamodb:Query"], "Resource": scheduled + "/index/status-scheduledAt-index"},
        {"Sid": "ContactLookup", "Effect": "Allow", "Action": ["dynamodb:GetItem"], "Resource": contacts},
        {"Sid": "DispatchOnly", "Effect": "Allow", "Action": ["lambda:InvokeFunction"], "Resource": [lambda_prefix + "wecare-outbound-whatsapp:live", lambda_prefix + "wecare-secure-files:live"]},
        {"Sid": "FailureDeliveryOnly", "Effect": "Allow", "Action": ["sqs:SendMessage"], "Resource": [queue_prefix + "wecare-lambda-async-dlq", queue_prefix + "wecare-async-failure-destinations-dlq"]},
        {"Sid": "StaffLookup", "Effect": "Allow", "Action": ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"], "Resource": STAFF_POOL},
        {"Sid": "OwnLogGroup", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": logs + ":*"},
        {"Sid": "XRayWrite", "Effect": "Allow", "Action": ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "Resource": "*"},
    ]}


def push_notifications_policy() -> dict:
    """Exact deployed v103 scope. Provider activation needs a separate reviewed migration."""
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "PushTokenReadOnly", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Scan"], "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PushTokensTable"},
        {"Sid": "StaffAuth", "Effect": "Allow", "Action": ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"], "Resource": STAFF_POOL},
        {"Sid": "OwnLogs", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-push-notifications:*"},
        {"Sid": "ExistingFailureQueue", "Effect": "Allow", "Action": "sqs:SendMessage", "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-lambda-async-dlq"},
        {"Sid": "TraceWrite", "Effect": "Allow", "Action": ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "Resource": "*"},
    ]}


REVIEWED_RUNTIME_SCOPES = {
    "wecare-media-cleanup", "wecare-catalog-management", "wecare-marketing-ads",
    "wecare-bulk-job-control",
}


def reviewed_runtime_policy(fn: str, meta_secret_arn: str = "") -> dict:
    """Exact verified live scope; the Meta secret ARN comes from metadata, never its value."""
    table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-"
    queue = f"arn:aws:sqs:{REGION}:{ACCOUNT}:"
    bucket = "arn:aws:s3:::wecare-digital-get/"
    group = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{fn}:*"
    def allow(sid, actions, resource):
        return {"Sid": sid, "Effect": "Allow", "Action": actions, "Resource": resource}
    if fn == "wecare-media-cleanup":
        grants = [allow("MediaCleanupRows", ["dynamodb:Scan", "dynamodb:UpdateItem"], table + "MediaFilesTable")]
    elif fn == "wecare-catalog-management":
        grants = [allow("CatalogCacheWrite", ["dynamodb:PutItem"], table + "CatalogCacheTable")]
    elif fn == "wecare-marketing-ads":
        grants = [allow("OutgoingMediaReadOnly", ["s3:GetObject"],
                        [bucket + "secure/d/public/whatsapp/outgoing/*",
                         bucket + "secure/d/public/whatsapp/wa-tpl/*"])]
    elif fn == "wecare-bulk-job-control":
        grants = [
            allow("JobControl", ["dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"], table + "BulkJobsTable"),
            allow("RecipientControl", ["dynamodb:UpdateItem", "dynamodb:BatchWriteItem"], table + "BulkRecipientsTable"),
            allow("RecipientJobIndex", ["dynamodb:Query"], table + "BulkRecipientsTable/index/jobId-index"),
            allow("BulkQueueEnqueue", ["sqs:SendMessage"], queue + "stack-wecare-digital-bulk-queue"),
            allow("PrivateReportWrite", ["s3:PutObject"], bucket + "secure/d/internal/operations/bulk-reports/*"),
        ]
    else:
        raise ValueError("unreviewed runtime")
    if fn != "wecare-bulk-job-control":
        prefix = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-"
        if not meta_secret_arn.startswith(prefix) or "*" in meta_secret_arn or "?" in meta_secret_arn:
            raise ValueError("exact Meta secret ARN required")
        grants.append(allow("MetaTokenReadOnly", ["secretsmanager:GetSecretValue"], meta_secret_arn))
    grants.extend([
        allow("StaffAuth", ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"], STAFF_POOL),
        allow("OwnLogs", ["logs:CreateLogStream", "logs:PutLogEvents"], group),
    ])
    if fn == "wecare-media-cleanup":
        grants.append(allow("ExistingFailureQueues", ["sqs:SendMessage"],
                            [queue + "wecare-lambda-async-dlq", queue + "wecare-async-failure-destinations-dlq"]))
    if fn != "wecare-marketing-ads":
        grants.append(allow("TraceWrite", ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "*"))
    return {"Version": "2012-10-17", "Statement": grants}


def pstn_softphone_policy(secret_arn: str, kms_arn: str) -> dict:
    """Reviewed live policy. Secret metadata only; no secret-value reads for verification."""
    prefix = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/plivo/api-"
    key_prefix = f"arn:aws:kms:{REGION}:{ACCOUNT}:key/"
    if (not secret_arn.startswith(prefix) or not kms_arn.startswith(key_prefix)
            or any(ch in secret_arn + kms_arn for ch in "*?")):
        raise ValueError("Exact Plivo secret and key ARNs required")
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "SoftphoneSessions", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PstnSoftphoneSessions"},
        {"Sid": "PlivoSecretRead", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": secret_arn, "Condition": {"Bool": {"aws:SecureTransport": "true"}}},
        {"Sid": "PlivoSecretDecrypt", "Effect": "Allow", "Action": ["kms:Decrypt"], "Resource": kms_arn,
         "Condition": {"StringEquals": {"kms:ViaService": f"secretsmanager.{REGION}.amazonaws.com",
                                        "kms:CallerAccount": ACCOUNT, "kms:EncryptionContext:SecretARN": secret_arn}}},
        {"Sid": "StaffAuth", "Effect": "Allow", "Action": ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"],
         "Resource": STAFF_POOL},
        {"Sid": "OwnLogs", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-pstn-softphone:*"},
    ]}


def pstn_softphone_cases(policy: dict) -> list:
    """Supply all condition context; vary one condition at a time for deny cases."""
    st = {row["Sid"]: row for row in policy["Statement"]}
    secret = st["PlivoSecretRead"]["Resource"]
    key = st["PlivoSecretDecrypt"]["Resource"]
    table = st["SoftphoneSessions"]["Resource"]
    other_secret = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-Probe0"
    def context(service=f"secretsmanager.{REGION}.amazonaws.com", secret_arn=secret, transport="true"):
        return [{"ContextKeyName": k, "ContextKeyValues": [v], "ContextKeyType": t}
                for k, v, t in (("aws:SecureTransport", transport, "boolean"), ("kms:ViaService", service, "string"),
                               ("kms:CallerAccount", ACCOUNT, "string"), ("kms:EncryptionContext:SecretARN", secret_arn, "string"))]
    default = context()
    cases = [(action, row["Resource"].replace(":*", ":log-stream:probe"), True, default)
             for row in st.values() for action in row["Action"]]
    cases += [
        ("secretsmanager:PutSecretValue", secret, False, default),
        ("secretsmanager:GetSecretValue", other_secret, False, default),
        ("kms:Decrypt", key, False, context(secret_arn=other_secret)),
        ("kms:Decrypt", key, False, context(service=f"s3.{REGION}.amazonaws.com")),
        ("secretsmanager:GetSecretValue", secret, False, context(transport="false")),
        ("dynamodb:DeleteItem", table, False, default),
        ("dynamodb:Scan", table, False, default),
        ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/u/synthetic", False, default),
        ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live", False, default),
    ]
    return cases


def communications_runtime_policy(fn: str, rcs_secret_arn: str = "") -> dict:
    """Exact policies deployed 15 Dec 2026; no provider calls or writes for verification."""
    table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-"
    queue = f"arn:aws:sqs:{REGION}:{ACCOUNT}:"
    function = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:"
    us_origin = f"arn:aws:sms-voice:{REGION}:{ACCOUNT}:phone-number/phone-8b753d69919447bf93e21e35e2363d09"
    india_origin = f"arn:aws:sms-voice:ap-south-1:{ACCOUNT}:sender-id/WCDIGI/IN"
    if fn in ("wecare-rcs-send", "wecare-rcs-dlr"):
        prefix = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/sinch/rcs-"
        if not rcs_secret_arn.startswith(prefix) or any(ch in rcs_secret_arn for ch in "*?"):
            raise ValueError("Exact RCS credential ARN required")
    staff = ("StaffPoolAuthorisation", ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"], STAFF_POOL)
    own_logs = ("OwnLogGroupOnly", ["logs:CreateLogStream", "logs:PutLogEvents"],
                f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{fn}:*")
    xray = ("XRayWrite", ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "*")
    failure = ("ExistingFailureDestination", ["sqs:SendMessage"], queue + "wecare-async-failure-destinations-dlq")
    read_contact = ("ReadContact", ["dynamodb:GetItem"], table + "ContactsTable")
    sms = [read_contact, ("ExistingUSOrigin", ["sms-voice:SendTextMessage"], us_origin),
           ("ExistingIndiaSender", ["sms-voice:SendTextMessage"], india_origin)]
    grants = {
        "wecare-voice-aws": [
            ("VoiceRecords", ["dynamodb:Scan", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"], table + "VoiceAwsTable"),
            read_contact, ("WriteTimelineBreadcrumb", ["dynamodb:PutItem"], table + "MessagesTable"),
            ("ExistingOriginationOnly", ["sms-voice:SendVoiceMessage"], us_origin), staff, own_logs,
            ("TraceWrite", ["xray:PutTraceSegments", "xray:PutTelemetryRecords"], "*")],
        "wecare-rcs-send": [
            ("RCSProviderCredential", ["secretsmanager:GetSecretValue"], rcs_secret_arn),
            ("ContactPhoneLookup", ["dynamodb:Query"], table + "ContactsTable/index/phone-index"),
            ("ChannelRead", ["dynamodb:Query"], table + "MessagesTable/index/channel-index"),
            ("MessageRecord", ["dynamodb:PutItem"], table + "MessagesTable"),
            failure, staff, own_logs, xray],
        "wecare-dlq-replay": [
            ("ReplayTrackingRows", ["dynamodb:Scan", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"], table + "DLQMessagesTable"),
            ("ProveInboxRecord", ["dynamodb:GetItem"], table + "MessagesTable"),
            ("FindInboxRecord", ["dynamodb:Query"], table + "MessagesTable/index/whatsappMessageId-index"),
            ("ExistingInboundDLQ", ["sqs:ReceiveMessage", "sqs:DeleteMessage"], queue + "stack-wecare-digital-inbound-dlq"),
            ("ExistingBulkDLQ", ["sqs:ReceiveMessage", "sqs:DeleteMessage"], queue + "stack-wecare-digital-bulk-dlq"),
            ("ExistingInboundReplayTarget", ["lambda:InvokeFunction"], function + "wecare-inbound-whatsapp:live"),
            ("ExistingBulkReplayTarget", ["lambda:InvokeFunction"], function + "wecare-bulk-worker:live"),
            staff, own_logs, xray],
        "wecare-outbound-sms": sms + [
            ("ReadRegisteredTemplate", ["dynamodb:Scan"], table + "DLTTemplates"),
            ("CanonicalMessageWrite", ["dynamodb:PutItem"], table + "MessagesTable"),
            own_logs, staff, xray],
        "wecare-sms-aws": sms + [
            ("ManageRegisteredTemplates", ["dynamodb:Scan", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"], table + "DLTTemplates"),
            ("CanonicalMessageRecords", ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"], table + "MessagesTable"),
            ("MessageChannelIndex", ["dynamodb:Query"], table + "MessagesTable/index/channel-index"),
            failure, own_logs, staff, xray],
        "wecare-rcs-dlr": [
            ("ReadCallbackCredential", ["secretsmanager:GetSecretValue"], rcs_secret_arn),
            ("ReceiptAndInboundRecords", ["dynamodb:UpdateItem", "dynamodb:PutItem"], table + "MessagesTable"),
            ("ContactPhoneLookup", ["dynamodb:Query"], table + "ContactsTable/index/phone-index"),
            ("ExistingAlertWorker", ["lambda:InvokeFunction"], function + "wecare-notification-worker:live"),
            own_logs, xray],
    }[fn]
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": sid, "Effect": "Allow", "Action": actions, "Resource": resource}
        for sid, actions, resource in grants]}


def communications_runtime_cases(fn: str, policy: dict) -> list:
    """Exact allow/deny pairs; no live messages, DLQ replay or provider mutation."""
    table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-"
    queue = f"arn:aws:sqs:{REGION}:{ACCOUNT}:"
    function = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:"
    us_origin = f"arn:aws:sms-voice:{REGION}:{ACCOUNT}:phone-number/phone-8b753d69919447bf93e21e35e2363d09"
    other_origin = f"arn:aws:sms-voice:{REGION}:{ACCOUNT}:phone-number/phone-synthetic-fixture"
    secret = next((x["Resource"] for x in policy["Statement"] if x["Sid"] in ("ReadCallbackCredential", "RCSProviderCredential")), "")
    meta = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-Probe0"
    unrelated = [("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/u/synthetic"),
                 ("dynamodb:DeleteTable", table + "ContactsTable"),
                 ("secretsmanager:GetSecretValue", meta)]
    deny_sms = [("dynamodb:PutItem", table + "ContactsTable"), ("dynamodb:Scan", table + "ContactsTable"),
                ("sms-voice:SendVoiceMessage", us_origin), ("sms-voice:SendTextMessage", other_origin),
                ("lambda:InvokeFunction", function + "wecare-outbound-whatsapp:live")]
    deny = {
        "wecare-voice-aws": [
            ("dynamodb:PutItem", table + "ContactsTable"), ("dynamodb:DeleteItem", table + "MessagesTable"),
            ("dynamodb:DeleteTable", table + "VoiceAwsTable"), ("dynamodb:Scan", table + "ContactsTable"),
            ("sms-voice:SendTextMessage", us_origin), ("sms-voice:SendVoiceMessage", other_origin),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/u/synthetic"),
            ("secretsmanager:GetSecretValue", meta), ("lambda:InvokeFunction", function + "wecare-outbound-whatsapp:live")],
        "wecare-rcs-send": unrelated + [
            ("dynamodb:Scan", table + "MessagesTable"), ("dynamodb:DeleteItem", table + "MessagesTable"),
            ("dynamodb:GetItem", table + "ContactsTable"), ("secretsmanager:PutSecretValue", secret),
            ("sqs:ReceiveMessage", queue + "wecare-async-failure-destinations-dlq"),
            ("lambda:InvokeFunction", function + "wecare-outbound-whatsapp:live")],
        "wecare-dlq-replay": unrelated + [
            ("sqs:ReceiveMessage", queue + "stack-wecare-digital-bulk-queue"),
            ("sqs:PurgeQueue", queue + "stack-wecare-digital-inbound-dlq"),
            ("sqs:SendMessage", queue + "stack-wecare-digital-inbound-dlq"),
            ("dynamodb:DeleteItem", table + "MessagesTable"), ("dynamodb:Scan", table + "MessagesTable"),
            ("lambda:InvokeFunction", function + "wecare-bulk-worker"),
            ("lambda:InvokeFunction", function + "wecare-outbound-whatsapp:live")],
        "wecare-outbound-sms": unrelated + deny_sms + [
            ("dynamodb:DeleteItem", table + "MessagesTable"), ("dynamodb:PutItem", table + "DLTTemplates")],
        "wecare-sms-aws": unrelated + deny_sms + [
            ("dynamodb:Scan", table + "MessagesTable"), ("sqs:ReceiveMessage", queue + "wecare-async-failure-destinations-dlq"),
            ("mobiletargeting:CreateSmsTemplate", f"arn:aws:mobiletargeting:ap-south-1:{ACCOUNT}:templates/synthetic/SMS")],
        "wecare-rcs-dlr": unrelated + [
            ("dynamodb:DeleteItem", table + "MessagesTable"), ("dynamodb:Scan", table + "MessagesTable"),
            ("dynamodb:PutItem", table + "ContactsTable"), ("secretsmanager:PutSecretValue", secret),
            ("lambda:InvokeFunction", function + "wecare-notification-worker"),
            ("lambda:InvokeFunction", function + "wecare-outbound-whatsapp:live")],
    }[fn]
    allowed = [(action, row["Resource"].replace(":*", ":log-stream:probe"), True)
               for row in policy["Statement"] for action in row["Action"]]
    return allowed + [(action, resource, False) for action, resource in deny]



def partner_refresh_policy(meta_arn: str) -> dict:
    prefix = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/"
    if not meta_arn.startswith(prefix + "meta-system-user-token-") or "*" in meta_arn or "?" in meta_arn:
        raise ValueError("Expected exact existing application secret ARN")
    table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SystemConfigTable"
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "TenantRegistryReadOnly", "Effect": "Allow", "Action": ["dynamodb:Scan"], "Resource": table},
        {"Sid": "ExistingApplicationSecretReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"], "Resource": meta_arn},
        {"Sid": "ExistingTenantCredentialNamespace", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue", "secretsmanager:PutSecretValue"],
         "Resource": prefix + "partners/*"},
        {"Sid": "ExistingAsyncFailureDestination", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-async-failure-destinations-dlq"},
        {"Sid": "OwnLogs", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-partner-token-refresh:*"},
    ]}


def plivo_answer_policy(answer_arn: str, api_arn: str, kms_arn: str) -> dict:
    prefix = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/"
    if (not answer_arn.startswith(prefix + "plivo-answer-") or not api_arn.startswith(prefix + "plivo/api-")
            or not kms_arn.startswith(f"arn:aws:kms:{REGION}:{ACCOUNT}:key/")
            or any(ch in value for value in (answer_arn, api_arn, kms_arn) for ch in ("*", "?"))):
        raise ValueError("Expected exact existing provider secret and KMS ARNs")
    table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-"
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "VoiceLifecycle", "Effect": "Allow", "Action": ["dynamodb:UpdateItem"], "Resource": table + "VoiceCDRTable"},
        {"Sid": "CallbackClaimAndSuppression", "Effect": "Allow", "Action": ["dynamodb:PutItem", "dynamodb:GetItem"], "Resource": table + "WebhookDedup"},
        {"Sid": "TimelineBreadcrumb", "Effect": "Allow", "Action": ["dynamodb:PutItem"], "Resource": table + "MessagesTable"},
        {"Sid": "ExistingProviderSecrets", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"], "Resource": [answer_arn, api_arn]},
        {"Sid": "ExistingAlertWorker", "Effect": "Allow", "Action": ["lambda:InvokeFunction"],
         "Resource": f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-notification-worker:live"},
        {"Sid": "OwnLogs", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-plivo-answer:*"},
        {"Sid": "ExistingProviderSecretDecrypt", "Effect": "Allow", "Action": ["kms:Decrypt"], "Resource": kms_arn,
         "Condition": {"StringEquals": {"kms:ViaService": f"secretsmanager.{REGION}.amazonaws.com",
                                         "kms:CallerAccount": ACCOUNT, "kms:EncryptionContext:SecretARN": api_arn}}},
    ]}


def callback_runtime_cases(fn: str, policy: dict) -> list:
    table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-"
    secret = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/"
    function = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:"
    queue = f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-async-failure-destinations-dlq"
    st = {row["Sid"]: row for row in policy["Statement"]}
    context = []
    if fn == "wecare-plivo-answer":
        context = [{"ContextKeyName": k, "ContextKeyValues": [v], "ContextKeyType": "string"}
                   for k, v in st["ExistingProviderSecretDecrypt"]["Condition"]["StringEquals"].items()]
    cases = []
    for row in policy["Statement"]:
        resources = row["Resource"] if isinstance(row["Resource"], list) else [row["Resource"]]
        for resource in resources:
            resource = resource.replace(":*", ":log-stream:probe")
            if resource.endswith("/*"):
                resource = resource[:-1] + "synthetic-123456-AbCdEf"
            cases += [(action, resource, True, context) for action in row["Action"]]
    if fn == "wecare-partner-token-refresh":
        meta = st["ExistingApplicationSecretReadOnly"]["Resource"]
        fixture = secret + "partners/synthetic-123456-AbCdEf"
        deny = [("dynamodb:UpdateItem", table + "SystemConfigTable"),
                ("dynamodb:Scan", table + "ContactsTable"),
                ("secretsmanager:PutSecretValue", meta),
                ("secretsmanager:CreateSecret", fixture), ("secretsmanager:DeleteSecret", fixture),
                ("secretsmanager:GetSecretValue", secret + "plivo/api-AbCdEf"),
                ("secretsmanager:ListSecrets", "*"), ("sqs:ReceiveMessage", queue),
                ("kms:Decrypt", f"arn:aws:kms:{REGION}:{ACCOUNT}:key/00000000-0000-0000-0000-000000000000"),
                ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/u/fixture")]
    else:
        answer, api = st["ExistingProviderSecrets"]["Resource"]
        key = st["ExistingProviderSecretDecrypt"]["Resource"]
        deny = [("dynamodb:DeleteItem", table + "VoiceCDRTable"), ("dynamodb:Scan", table + "MessagesTable"),
                ("dynamodb:PutItem", table + "NotificationOutbox"), ("secretsmanager:PutSecretValue", api),
                ("secretsmanager:GetSecretValue", secret + "meta-system-user-token-AbCdEf"),
                ("lambda:InvokeFunction", function + "wecare-notification-worker"),
                ("lambda:InvokeFunction", function + "wecare-outbound-sms:live"),
                ("sms-voice:SendTextMessage", "*"), ("kms:GenerateDataKey", key),
                ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/u/fixture")]
        wrong = [{**row, "ContextKeyValues": [answer]} if row["ContextKeyName"] == "kms:EncryptionContext:SecretARN"
                 else row for row in context]
        cases.append(("kms:Decrypt", key, False, wrong))
    return cases + [(action, resource, False, context) for action, resource in deny]


def policy_for(fn: str) -> dict:
    if fn == "wecare-partner-token-refresh":
        metadata = session.client("secretsmanager").describe_secret(SecretId="wecare/meta-system-user-token")
        if metadata.get("KmsKeyId"):
            raise ValueError("Application secret CMK changed; review before verification")
        return partner_refresh_policy(metadata["ARN"])
    if fn == "wecare-plivo-answer":
        sm = session.client("secretsmanager")
        answer = sm.describe_secret(SecretId="wecare/plivo-answer")
        api = sm.describe_secret(SecretId="wecare/plivo/api")
        if answer.get("KmsKeyId") or not api.get("KmsKeyId"):
            raise ValueError("Provider encryption configuration changed; review before verification")
        return plivo_answer_policy(answer["ARN"], api["ARN"], api["KmsKeyId"])
    if fn in ("wecare-voice-aws", "wecare-rcs-send", "wecare-dlq-replay", "wecare-outbound-sms", "wecare-sms-aws", "wecare-rcs-dlr"):
        secret_arn = session.client("secretsmanager").describe_secret(SecretId="wecare/sinch/rcs")["ARN"] if fn in ("wecare-rcs-send", "wecare-rcs-dlr") else ""
        return communications_runtime_policy(fn, secret_arn)
    if fn == "wecare-pstn-softphone":
        metadata = session.client("secretsmanager").describe_secret(SecretId="wecare/plivo/api")
        return pstn_softphone_policy(metadata["ARN"], metadata["KmsKeyId"])
    if fn in REVIEWED_RUNTIME_SCOPES:
        arn = "" if fn == "wecare-bulk-job-control" else session.client("secretsmanager").describe_secret(
            SecretId="wecare/meta-system-user-token")["ARN"]
        return reviewed_runtime_policy(fn, arn)
    if fn == "wecare-push-notifications":
        return push_notifications_policy()
    if fn == "wecare-payments-read":
        return payment_reader_policy()
    if fn == "wecare-scheduled-messages":
        return scheduled_messages_policy()
    if fn == "stack-wecare-url-shortener":
        return shortener_policy()
    if fn == "wecare-conversation-meta":
        return conversation_meta_policy()
    group = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{fn}"
    logs = {"Sid": "OwnLogGroupOnly", "Effect": "Allow",
            "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": f"{group}:*"}
    return {"Version": "2012-10-17", "Statement": [logs, *MANIFEST[fn]["statements"]]}


def trust() -> dict:
    return {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole",
        "Condition": {"StringEquals": {"aws:SourceAccount": ACCOUNT}}}]}


def live(fn: str) -> dict:
    if MANIFEST[fn].get("unqualified"):
        return lam.get_function_configuration(FunctionName=fn)
    return lam.get_function_configuration(FunctionName=fn, Qualifier="live")


def ensure_role(fn: str) -> str:
    name = role_name(fn)
    try:
        arn = iam.get_role(RoleName=name)["Role"]["Arn"]
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "NoSuchEntity":
            raise
        arn = iam.create_role(RoleName=name, AssumeRolePolicyDocument=json.dumps(trust()),
                              Description=f"Least-privilege execution role for {fn}",
                              Tags=[{"Key": "Project", "Value": "WECARE.DIGITAL"},
                                    {"Key": "Purpose", "Value": "ScopedLambdaRole"}])["Role"]["Arn"]
    iam.put_role_policy(RoleName=name, PolicyName=POLICY_NAME, PolicyDocument=json.dumps(policy_for(fn)))
    if iam.list_attached_role_policies(RoleName=name)["AttachedPolicies"]:
        raise RuntimeError(f"{name} has attached managed policies; refusing")
    if set(iam.list_role_policies(RoleName=name)["PolicyNames"]) != {POLICY_NAME}:
        raise RuntimeError(f"{name} has unexpected inline policies; refusing")
    return arn


def simulate(fn: str, arn: str) -> list[str]:
    problems = []
    for st in policy_for(fn)["Statement"]:
        raw = st["Resource"] if isinstance(st["Resource"], list) else [st["Resource"]]
        for res in raw:
            res = res.replace(":*", ":log-stream:probe") if st["Sid"] == "OwnLogGroupOnly" else res
            for action in st["Action"]:
                r = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action], ResourceArns=[res])
                if r["EvaluationResults"][0]["EvalDecision"] != "allowed":
                    problems.append(f"expected ALLOW {action} on {res}")
    for action, res in MUST_DENY:
        r = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action], ResourceArns=[res])
        if r["EvaluationResults"][0]["EvalDecision"] == "allowed":
            problems.append(f"expected DENY {action} on {res}")
    return problems


def verify_deployed(fn: str) -> bool:
    """Read only. Verify served role, exact grants and critical deny cases."""
    name = role_name(fn)
    cfg = live(fn)
    current = lam.get_function_configuration(FunctionName=fn)
    role = iam.get_role(RoleName=name)["Role"]
    arn = role["Arn"]
    if cfg.get("Role") != arn or current.get("Role") != arn or role.get("PermissionsBoundary"):
        return False
    expected_trust = ({"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
        if fn in ("wecare-payments-read", "wecare-conversation-meta", "stack-wecare-url-shortener") else trust())
    if role.get("AssumeRolePolicyDocument") != expected_trust:
        return False
    inline = iam.list_role_policies(RoleName=name)
    attached = iam.list_attached_role_policies(RoleName=name)
    expected_name = "wecare-payments-read" if fn == "wecare-payments-read" else POLICY_NAME
    if inline.get("IsTruncated") or attached.get("IsTruncated") or attached.get("AttachedPolicies"):
        return False
    if set(inline.get("PolicyNames", [])) != {expected_name}:
        return False
    doc = iam.get_role_policy(RoleName=name, PolicyName=expected_name)["PolicyDocument"]
    if doc != policy_for(fn):
        return False
    if fn in ("wecare-partner-token-refresh", "wecare-plivo-answer"):
        if fn == "wecare-partner-token-refresh":
            aliases = lam.list_aliases(FunctionName=fn)
            if aliases.get("NextMarker") or aliases.get("Aliases"):
                return False
        elif cfg.get("Environment", {}).get("Variables", {}).get("PSTN_CONNECTED_NOTIFICATIONS_ENABLED", "").strip().lower() == "true":
            return False
        for action, resource, allowed, context in callback_runtime_cases(fn, doc):
            response = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action],
                                                     ResourceArns=[resource], ContextEntries=context)
            decisions = response.get("EvaluationResults", [])
            if (response.get("IsTruncated") or len(decisions) != 1
                    or decisions[0].get("EvalActionName") != action
                    or decisions[0].get("EvalResourceName") != resource
                    or decisions[0].get("MissingContextValues")
                    or decisions[0].get("EvalDecision") not in (("allowed",) if allowed else ("implicitDeny", "explicitDeny"))):
                return False
        return cfg.get("CodeSha256") == current.get("CodeSha256")
    if fn in ("wecare-voice-aws", "wecare-rcs-send", "wecare-dlq-replay", "wecare-outbound-sms", "wecare-sms-aws", "wecare-rcs-dlr"):
        for action, resource, allowed in communications_runtime_cases(fn, doc):
            response = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action],
                                                      ResourceArns=[resource])
            decisions = response.get("EvaluationResults", [])
            if (response.get("IsTruncated") or len(decisions) != 1
                    or decisions[0].get("EvalActionName") != action
                    or decisions[0].get("EvalResourceName") != resource
                    or decisions[0].get("MissingContextValues")
                    or decisions[0].get("EvalDecision") not in (("allowed",) if allowed else ("implicitDeny", "explicitDeny"))):
                return False
        return cfg.get("CodeSha256") == current.get("CodeSha256")
    if fn == "wecare-pstn-softphone":
        for action, resource, allowed, context in pstn_softphone_cases(doc):
            response = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action],
                                                      ResourceArns=[resource], ContextEntries=context)
            decisions = response.get("EvaluationResults", [])
            if (response.get("IsTruncated") or len(decisions) != 1
                    or decisions[0].get("EvalActionName") != action
                    or decisions[0].get("EvalResourceName") != resource
                    or decisions[0].get("MissingContextValues")
                    or decisions[0].get("EvalDecision") not in (("allowed",) if allowed else ("implicitDeny", "explicitDeny"))):
                return False
        return (cfg.get("CodeSha256") == current.get("CodeSha256")
                and cfg.get("Environment", {}).get("Variables", {}).get("PSTN_BROWSER_ROUTING_ENABLED", "false").lower() == "false")
    for statement in doc["Statement"]:
        actions = statement["Action"]
        actions = actions if isinstance(actions, list) else [actions]
        resources = statement["Resource"]
        resources = resources if isinstance(resources, list) else [resources]
        for value in resources:
            resource = value.replace(":*", ":log-stream:probe")
            if fn == "wecare-push-notifications" or fn in REVIEWED_RUNTIME_SCOPES:
                if resource.endswith("/*"):
                    resource = resource[:-1] + "synthetic-permission-probe"
                for action in actions:
                    response = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action],
                                                              ResourceArns=[resource])
                    decisions = response.get("EvaluationResults", [])
                    if (response.get("IsTruncated") or len(decisions) != 1
                            or decisions[0].get("EvalActionName") != action
                            or decisions[0].get("EvalResourceName") != resource
                            or decisions[0].get("MissingContextValues")
                            or decisions[0].get("EvalDecision") != "allowed"):
                        return False
                continue
            response = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=actions,
                                                      ResourceArns=[resource])
            decisions = response.get("EvaluationResults", [])
            if response.get("IsTruncated") or set(row["EvalActionName"] for row in decisions) != set(actions) or any(
                    row["EvalDecision"] != "allowed" for row in decisions):
                return False
    denies = list(MUST_DENY)
    if fn == "wecare-payments-read":
        table = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PaymentsTable"
        denies += [(action, table) for action in ("dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:DeleteTable")]
    if fn == "wecare-conversation-meta":
        meta = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ConversationMetaTable"
        audit = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-AuditLogsTable"
        denies += [(action, meta) for action in ("dynamodb:DeleteItem", "dynamodb:DeleteTable", "dynamodb:UpdateTable")]
        denies += [(action, audit) for action in ("dynamodb:GetItem", "dynamodb:Scan", "dynamodb:UpdateItem", "dynamodb:DeleteItem")]
    if fn == "stack-wecare-url-shortener":
        links = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ShortLinksTable"
        clicks = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-LinkClicksTable"
        denies += [(action, links) for action in ("dynamodb:DeleteItem", "dynamodb:DeleteTable")]
        denies += [(action, clicks) for action in ("dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Scan", "dynamodb:DeleteTable")]
    if fn == "wecare-scheduled-messages":
        scheduled = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ScheduledMessagesTable"
        contacts = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"
        denies += [(action, scheduled) for action in ("dynamodb:DeleteItem", "dynamodb:DeleteTable")]
        denies += [(action, contacts) for action in ("dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Scan")]
        for queue in ("wecare-lambda-async-dlq", "wecare-async-failure-destinations-dlq"):
            denies += [(action, f"arn:aws:sqs:{REGION}:{ACCOUNT}:{queue}") for action in ("sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:PurgeQueue")]
        denies += [("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp"),
                   ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-razorpay-webhook:live"),
                   ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue")]
    if fn == "wecare-push-notifications":
        tokens = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PushTokensTable"
        denies += [(action, tokens) for action in ("dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem")]
        denies += [("sns:Publish", f"arn:aws:sns:{REGION}:{ACCOUNT}:push-fixture"),
                   ("sns:CreatePlatformEndpoint", f"arn:aws:sns:{REGION}:{ACCOUNT}:app/GCM/push-fixture"),
                   ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue")]
    if fn in REVIEWED_RUNTIME_SCOPES:
        denies += [("secretsmanager:PutSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-Probe0"),
                   ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/o/stream/media/reports/synthetic.json"),
                   ("dynamodb:Scan", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
                   ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live")]
        if fn == "wecare-bulk-job-control":
            denies += [("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/internal/operations/bulk-reports/synthetic.json"),
                       ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/internal/operations/bulk-reports/synthetic.json"),
                       ("dynamodb:Scan", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-BulkRecipientsTable"),
                       ("sqs:ReceiveMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue")]
    for action, resource in denies:
        response = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action],
                                                  ResourceArns=[resource])
        decisions = response.get("EvaluationResults", [])
        if response.get("IsTruncated") or len(decisions) != 1 or decisions[0]["EvalActionName"] != action or decisions[0]["EvalDecision"] not in ("implicitDeny", "explicitDeny"):
            return False
        if (fn == "wecare-push-notifications" or fn in REVIEWED_RUNTIME_SCOPES) and (
                decisions[0].get("EvalResourceName") != resource or decisions[0].get("MissingContextValues")):
            return False
    return True


def wait_role_usable(fn: str, arn: str) -> None:
    # New roles take a few seconds to become assumable by Lambda.
    for attempt in range(12):
        try:
            lam.update_function_configuration(FunctionName=fn, Role=arn)
            lam.get_waiter("function_updated_v2").wait(FunctionName=fn)
            return
        except ClientError as exc:
            if "cannot be assumed" not in str(exc) or attempt == 11:
                raise
            time.sleep(5)


def apply(fn: str, arn: str) -> None:
    before = live(fn)
    if before["Role"] not in (SHARED_ROLE, arn):
        raise RuntimeError(f"{fn}:live uses {before['Role']}, not the shared role; refusing")
    latest = lam.get_function_configuration(FunctionName=fn)
    if latest["CodeSha256"] != before["CodeSha256"]:
        raise RuntimeError(f"{fn}: $LATEST code differs from :live; release it first")
    wait_role_usable(fn, arn)
    published = lam.publish_version(FunctionName=fn, CodeSha256=before["CodeSha256"],
                                    Description=f"Scoped role {role_name(fn)}; code unchanged")
    version = published["Version"]
    lam.get_waiter("published_version_active").wait(FunctionName=fn, Qualifier=version)
    if published["CodeSha256"] != before["CodeSha256"] or published["Role"] != arn:
        raise RuntimeError(f"{fn}: published version {version} does not match code/role")
    probe = lam.invoke(FunctionName=fn, Qualifier=version, Payload=json.dumps(MANIFEST[fn]["probe"]).encode())
    body = json.loads(probe["Payload"].read() or b"{}")
    if probe.get("FunctionError") or not isinstance(body, dict) or body.get("statusCode") not in (401, 403):
        raise RuntimeError(f"{fn} v{version} probe failed: {probe.get('FunctionError')} {str(body)[:200]}")
    lam.update_alias(FunctionName=fn, Name="live", FunctionVersion=version)
    after = live(fn)
    assert after["Version"] == version and after["Role"] == arn and after["CodeSha256"] == before["CodeSha256"]
    print(f"  {fn}: live v{before['Version']} -> v{version}, role {role_name(fn)}, "
          f"code {before['CodeSha256'][:12]} unchanged, probe {body.get('statusCode')}")
    print(f"  rollback: aws lambda update-alias --function-name {fn} --name live "
          f"--function-version {before['Version']}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["plan", "simulate", "apply", "verify"])
    ap.add_argument("functions", nargs="+")
    args = ap.parse_args()
    unknown = [f for f in args.functions if f not in MANIFEST]
    if unknown:
        sys.exit(f"Not in MANIFEST (review the code first): {', '.join(unknown)}")
    if args.step in ("simulate", "apply") and any(MANIFEST[fn].get("verify_only") for fn in args.functions):
        sys.exit("Already migrated functions are verify-only; use the reviewed migration gate for changes")
    rc = 0
    for fn in args.functions:
        cfg = live(fn)
        print(f"== {fn}  live v{cfg['Version']}  role {cfg['Role'].split('/')[-1]}")
        if args.step == "plan":
            print(json.dumps(policy_for(fn), indent=1))
            continue
        if args.step == "verify":
            passed = verify_deployed(fn)
            print(f"  deployed verification: {'PASS' if passed else 'FAIL'}")
            rc = max(rc, 0 if passed else 1)
            continue
        arn = ensure_role(fn)
        problems = simulate(fn, arn)
        print(f"  simulation: {'PASS' if not problems else 'FAIL'}"
              f" ({sum(len(s['Action']) for s in policy_for(fn)['Statement'])} allow, {len(MUST_DENY)} deny)")
        for p in problems:
            print("   ", p)
        if problems:
            rc = 1
            continue
        if args.step == "apply":
            apply(fn, arn)
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
