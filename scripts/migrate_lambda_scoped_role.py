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
DDB = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-"
STAFF_AUTH = {"Sid": "StaffPoolAuthorisation", "Effect": "Allow",
              "Action": ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"],
              "Resource": STAFF_POOL}

def api_probe(path: str) -> dict:
    """An unauthenticated API Gateway-shaped GET. It must carry an API Gateway request context:
    require_auth() treats an event without one as an internal Lambda-to-Lambda call and skips auth."""
    return {"httpMethod": "GET", "path": path, "headers": {},
            "requestContext": {"apiId": "zllr9lrg7j", "domainName": "probe.invalid",
                               "http": {"method": "GET", "sourceIp": "192.0.2.1", "path": path}}}


def condition_contexts(st: dict) -> list:
    """IAM-simulator context entries for a statement's Condition (None when unconditional).
    Only StringLike/StringEquals (also StringLikeIfExists, ForAllValues:StringLike) are supported. Either every key has one value (one context
    carrying all keys) or exactly one key lists several values (one context per value, so every
    listed value is proven to match). Anything else raises rather than guessing."""
    cond = st.get("Condition")
    if not cond:
        return [None]
    if any(op not in ("StringLike", "StringEquals", "StringLikeIfExists", "ForAllValues:StringLike") for op in cond):
        raise ValueError(f"unsupported Condition operator for simulation in {st.get('Sid')}")
    pairs = [(k, v if isinstance(v, list) else [v], op) for op, body in cond.items() for k, v in body.items()]
    # ForAllValues keys (dynamodb:LeadingKeys) are list-typed in the simulator.
    entry = lambda k, v, op: {"ContextKeyName": k, "ContextKeyValues": [v.replace("*", "probe")],
                              "ContextKeyType": "stringList" if op.startswith("ForAllValues") else "string"}
    multi = [(k, v, op) for k, v, op in pairs if len(v) > 1]
    if not multi:
        return [[entry(k, v[0], op) for k, v, op in pairs]]
    if len(multi) != 1 or len(pairs) != 1:
        raise ValueError(f"unsupported Condition shape for simulation in {st.get('Sid')}")
    key, values, op = multi[0]
    return [[entry(key, v, op)] for v in values]


def sim_cases(st: dict):
    """(action, resource, context) triples that a statement must allow."""
    resources = st["Resource"] if isinstance(st["Resource"], list) else [st["Resource"]]
    for res in resources:
        res = res.replace(":*", ":log-stream:probe") if st["Sid"] == "OwnLogGroupOnly" else res
        for ctx in condition_contexts(st):
            for action in st["Action"]:
                yield action, res, ctx


def simulate_one(arn: str, action: str, res: str, ctx):
    kw = {"ContextEntries": ctx} if ctx else {}
    return iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action], ResourceArns=[res], **kw)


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
    # Reviewed 16 Dec 2026. handler.py + lambda_utils inbox_message_page/message_stats/
    # inbox_timeline_indexes/flow_inbox/media_paths/middleware/response/logging. MessagesTable:
    # GetItem + UpdateItem (admin payment-field edit), Scan (stats=count, bounded fallback and
    # sampled inbox), Query on its GSIs (contactId/channel and the inbox-*-timestamp indexes),
    # DescribeTable (index readiness). FlowSubmissionTable GetItem. Media: head_object/presigned
    # GET plus list_objects_v2 under the WhatsApp media tree and customer invoice images (the only
    # prefixes present in MessagesTable.s3Key on 16 Dec). drop-docs/valut/service-requests are not
    # granted (bucket policy already denies shared-role reads of finalised drop-docs). Tables use
    # AWS-owned encryption and the bucket SSE-S3, so no KMS grant. No DLQ, async destination,
    # event-source mapping or VPC.
    "wecare-messages-read": {"statements": [
        {"Sid": "MessagesTableRw", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:Scan", "dynamodb:DescribeTable"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"},
        {"Sid": "MessagesTableIndexes", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable/index/*"},
        {"Sid": "FlowSubmissionRead", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-FlowSubmissionTable"},
        {"Sid": "MediaRead", "Effect": "Allow", "Action": ["s3:GetObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/*",
                      "arn:aws:s3:::wecare-digital-get/secure/d/public/Invoice/customer_invoice/*"]},
        {"Sid": "MediaKeyLookup", "Effect": "Allow", "Action": ["s3:ListBucket"],
         "Resource": "arn:aws:s3:::wecare-digital-get",
         "Condition": {"StringLike": {"s3:prefix": ["secure/d/public/whatsapp/*",
                                                    "secure/d/public/Invoice/customer_invoice/*"]}}},
        STAFF_AUTH, XRAY], "probe": api_probe("/messages"),
        # Aggregate-only read (no message content); an internal event skips API auth by design.
        "smoke": {"event": {"httpMethod": "GET", "path": "/messages", "queryStringParameters": {"stats": "count"}},
                  "status": 200}},
    # Reviewed 16 Dec 2026. handler.py + lambda_utils bulk_jobs/contact_store/contact_key/direct_send/
    # meta_client/appsecret/template_status/identity.consent/middleware. Admin-only. BulkJobsTable:
    # Scan/GetItem/PutItem/UpdateItem (mark_job); BulkRecipientsTable: BatchWriteItem (batch_writer,
    # put only) and Query on jobId-index; the transact_write claim/outcome helpers are worker-only.
    # ContactsTable GetItem + Query on phone-index/bsuid-index (contact_store.lookup). SQS
    # SendMessage to the bulk queue (SSE-SQS, no KMS). MetaGraphClient reads the Meta token secret
    # (default id wecare/meta-system-user-token, AWS-managed key) to check the template is APPROVED
    # before anything is created. No S3, SNS, Lambda invoke, DLQ, async destination, event-source
    # mapping or VPC. Smokes: an internal GET /bulk/jobs (Scan only), and a POST with an unknown
    # template name that exercises the secret read and is rejected 400 before any write or enqueue.
    "wecare-bulk-job-create": {"statements": [
        {"Sid": "BulkJobsTable", "Effect": "Allow",
         "Action": ["dynamodb:Scan", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-BulkJobsTable"},
        {"Sid": "RecipientsWrite", "Effect": "Allow", "Action": ["dynamodb:BatchWriteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-BulkRecipientsTable"},
        {"Sid": "RecipientsByJob", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-BulkRecipientsTable/index/jobId-index"},
        {"Sid": "ContactLookup", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"},
        {"Sid": "ContactLookupIndexes", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": [f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable/index/phone-index",
                      f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable/index/bsuid-index"]},
        {"Sid": "BulkQueueEnqueue", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"},
        {"Sid": "MetaTokenReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"},
        STAFF_AUTH, XRAY], "probe": api_probe("/bulk/jobs"),
        "smoke": [
            {"event": {"httpMethod": "GET", "path": "/bulk/jobs"}, "status": 200},
            {"event": {"httpMethod": "POST", "path": "/bulk/jobs", "body": json.dumps({
                "channel": "WHATSAPP", "templateName": "zz_iam_probe_nonexistent", "templateParams": [],
                "phoneNumberId": "phone-number-id-waba3-direct-1016149501586345",
                "recipients": [{"contactId": "iam-probe-unknown"}]})}, "status": 400}]},
    # Reviewed 16 Dec 2026. handler.py + lambda_utils meta_version/media_paths/privacy/template_*/
    # whatsapp_types/middleware/response/logging. No DynamoDB. Secrets: Meta token secret and the
    # Google Places key (wecare/google/cloud, CMK-encrypted, decrypt only via Secrets Manager for that
    # secret). S3 (wecare-digital-get): header uploads PutObject under whatsapp/template-headers/;
    # the send-media library lists/puts/deletes only under whatsapp/wa-tpl/ (delete is refused by the
    # handler outside it); the optional s3Key source of the two upload routes is granted for those
    # two trees only (the web client always sends fileData instead). Outbound HTTPS to Meta/Google
    # needs no IAM. No SQS, SNS, Lambda invoke, DLQ, async destination, event-source mapping, VPC.
    # Smokes (internal events skip API auth): GET template list (Meta secret read), GET send-media
    # list (S3 list) and a 3-letter Places autocomplete (Google secret + KMS decrypt).
    "wecare-whatsapp-template-management": {"statements": [
        {"Sid": "TemplateMediaObjects", "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/wa-tpl/*",
                      "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/template-headers/*"]},
        {"Sid": "SendMediaDelete", "Effect": "Allow", "Action": ["s3:DeleteObject"],
         "Resource": "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/wa-tpl/*"},
        {"Sid": "SendMediaList", "Effect": "Allow", "Action": ["s3:ListBucket"],
         "Resource": "arn:aws:s3:::wecare-digital-get",
         "Condition": {"StringLike": {"s3:prefix": ["secure/d/public/whatsapp/wa-tpl/*"]}}},
        {"Sid": "MetaTokenReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"},
        {"Sid": "GoogleKeyRead", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/google/cloud-wKkDxP"},
        {"Sid": "GoogleKeyDecrypt", "Effect": "Allow", "Action": ["kms:Decrypt"],
         "Resource": f"arn:aws:kms:{REGION}:{ACCOUNT}:key/9b5b8734-9968-4464-90a9-329dad12c1a9",
         "Condition": {"StringEquals": {
             "kms:ViaService": f"secretsmanager.{REGION}.amazonaws.com", "kms:CallerAccount": ACCOUNT,
             "kms:EncryptionContext:SecretARN": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/google/cloud-wKkDxP"}}},
        STAFF_AUTH, XRAY], "probe": api_probe("/whatsapp/templates"),
        "smoke": [
            {"event": {"httpMethod": "GET", "path": "/whatsapp/templates"}, "status": 200},
            {"event": {"httpMethod": "GET", "path": "/whatsapp/templates/send-media",
                       "queryStringParameters": {"folder": "img"}}, "status": 200},
            {"event": {"httpMethod": "GET", "path": "/whatsapp/templates",
                       "queryStringParameters": {"action": "places-autocomplete", "q": "del"}}, "status": 200}]},
    # Reviewed 16 Dec 2026. handler.py + lambda_utils audit/appsecret/graph_errors/masking/media_paths/
    # meta_client/meta_version/privacy/middleware/response/logging. Admin-only. SystemConfigTable:
    # GetItem + PutItem only (event and SNS-subscription config rows). AuditLogsTable PutItem
    # (record_audit on CORS apply). Meta token secret read (MetaGraphClient). API Gateway CORS
    # manager: GetApi and UpdateApi on the one managed HTTP API zllr9lrg7j (CORS_API_IDS default;
    # the env var is unset); both map to apigateway:GET/PATCH on /apis/{id}. S3: downloaded Meta
    # media is put under whatsapp/downloads/ and presigned for GET; POST /waba/media reads a
    # caller-supplied s3Key (no web client uses it) which is granted for the outgoing media and
    # template-asset trees only, an unlisted key returns the handler's own 400. The sns_client
    # object is created but never called (subscription is done through Meta). No SQS, Lambda invoke,
    # DLQ, async destination, event-source mapping or VPC. Smokes are internal read-only GETs:
    # cors-status (GetApi), /waba/events (GetItem) and /waba (Meta read).
    "wecare-waba-management": {"statements": [
        {"Sid": "SystemConfigRows", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SystemConfigTable"},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-AuditLogsTable"},
        {"Sid": "MetaTokenReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"},
        {"Sid": "ManagedApiCors", "Effect": "Allow", "Action": ["apigateway:GET", "apigateway:PATCH"],
         "Resource": f"arn:aws:apigateway:{REGION}::/apis/zllr9lrg7j"},
        {"Sid": "DownloadedMediaWrite", "Effect": "Allow", "Action": ["s3:PutObject"],
         "Resource": "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/downloads/*"},
        {"Sid": "MediaRead", "Effect": "Allow", "Action": ["s3:GetObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/downloads/*",
                      "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/outgoing/*",
                      "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/wa-tpl/*"]},
        STAFF_AUTH, XRAY], "probe": api_probe("/waba"),
        "smoke": [
            {"event": {"httpMethod": "GET", "path": "/waba", "queryStringParameters": {"action": "cors-status"}}, "status": 200},
            {"event": {"httpMethod": "GET", "path": "/waba/events"}, "status": 200},
            {"event": {"httpMethod": "GET", "path": "/waba"}, "status": 200}]},
    # Reviewed 16 Dec 2026. Live zip compared with the repo (89 of 92 files identical; the two shared
    # modules that differ, fresh_start and rate_limit, are not imported by this handler). handler +
    # storage/faq/seo_engine/seo_refresh/page_catalog/blog_source/business_profile + lambda_utils
    # idempotency/webhook_dedup/middleware. SeoToolsTable: Get/Put/Update/Delete, BatchGet and
    # BatchWrite (batch_writer, put only) on the table, Query on its GSIs; no Scan call exists.
    # WebhookDedup: PutItem only (claim_admin_action; release_admin_audit and webhook_dedup's other
    # writers are not called here). No secrets (business_profile shells out to gcloud, which is
    # absent, and treats that as no data), no S3, Bedrock, SQS sends, Lambda invoke or SNS. The
    # daily Scheduler target is the `live` alias and runs the same table calls (read blog posts,
    # put derived seo records). $LATEST carries an OnFailure destination on the existing
    # async-failure queue, so that SendMessage is granted as for the other migrated functions.
    # scripts/deploy_seo_tools.py has no role constant: it compares the live Role to $LATEST and
    # republishes the code with the configuration unchanged, so it keeps this role.
    # Smokes are the public read-only blog routes (an unknown slug is a 404).
    "wecare-seo-tools": {"statements": [
        {"Sid": "SeoToolsTable", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem",
                    "dynamodb:BatchGetItem", "dynamodb:BatchWriteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SeoToolsTable"},
        {"Sid": "SeoToolsIndexes", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SeoToolsTable/index/*"},
        {"Sid": "AdminActionClaim", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WebhookDedup"},
        {"Sid": "ExistingFailureDestination", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-async-failure-destinations-dlq"},
        STAFF_AUTH, XRAY], "probe": api_probe("/seo-tools/blog-posts"),
        "smoke": [
            {"event": {"httpMethod": "GET", "path": "/seo-tools/blog-public",
                       "queryStringParameters": {"fields": "slug"}}, "status": 200},
            {"event": {"httpMethod": "GET", "path": "/seo-tools/blog-public/zz-iam-probe-nonexistent"},
             "status": 404}]},
    # Reviewed 16 Dec 2026. Container image (wecare-docs-scraper@sha256:00984839..., live v4); the
    # handler in the repo has not changed since the image's last build (only the Dockerfile did).
    # handler.py + lambda_utils middleware/response/media_paths. Only AWS use is S3 get_object and
    # put_object on the private docs-scraper tree (DOCS_PREFIX=o/stream/media/docs is public, so the
    # handler ignores it and uses media_paths.SCRAPED_DOCS_PREFIX = secure/d/docs-scraper/): sources,
    # index and changelog JSON plus the scraped markdown pages. ListBucket on that prefix keeps a
    # missing key a NoSuchKey rather than AccessDenied. Image pulls use the ECR repository policy, not
    # this role. No DynamoDB, secrets, SQS sends, Lambda invoke or VPC. $LATEST has an OnFailure
    # destination on the existing async-failure queue, granted as for the other migrated functions.
    # The probe is rejected by require_auth before an action is chosen (the default action is a
    # scrape). Smokes carry an explicit routeKey for the two read-only list routes.
    "wecare-docs-scraper": {"statements": [
        {"Sid": "ScrapedDocsObjects", "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"],
         "Resource": "arn:aws:s3:::wecare-digital-get/secure/d/docs-scraper/*"},
        {"Sid": "ScrapedDocsKeyLookup", "Effect": "Allow", "Action": ["s3:ListBucket"],
         "Resource": "arn:aws:s3:::wecare-digital-get",
         "Condition": {"StringLike": {"s3:prefix": ["secure/d/docs-scraper/*"]}}},
        {"Sid": "ExistingFailureDestination", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-async-failure-destinations-dlq"},
        STAFF_AUTH, XRAY], "probe": api_probe("/docs/sources"),
        "smoke": [{"event": {"routeKey": "GET /docs/sources"}, "status": 200},
                  {"event": {"routeKey": "GET /docs/changelog", "queryStringParameters": {"limit": "1"}},
                   "status": 200}]},
    # Reviewed 16 Dec 2026 (live zip identical to the repo, 235/235 files). handler.py + lambda_utils
    # bulk_jobs/rate_limit/privacy/meta_version/middleware/response/logging. SQS-triggered (batch 10,
    # on the unqualified function ARN, so $LATEST) and also reachable by an API GET status route that
    # require_auth rejects. BulkJobsTable: GetItem + UpdateItem (mark_job and the transact_write
    # claim/outcome updates). BulkRecipientsTable: GetItem (claim readback) + UpdateItem (transact
    # claim/outcome) + Query on jobId-index. ContactsTable GetItem. RateLimitTable UpdateItem
    # (check_rate_limit). Meta token secret read for the Graph send. Queue consumption needs
    # Receive/Delete/ChangeVisibility/GetAttributes on the bulk queue (SSE-SQS, no KMS), and the
    # function's DeadLetterConfig needs SendMessage on the existing wecare-lambda-async-dlq. No S3,
    # SNS, Lambda invoke, VPC or event invoke config. The worker never writes WhatsAppOutboundTable.
    # Probe: a direct event naming a job id that does not exist; the worker reads BulkJobsTable and
    # returns {'error': 'Job ... not found'} before claiming a row, rate limiting or sending anything.
    # The queue was empty (0 visible/in-flight/delayed) when this was applied.
    "wecare-bulk-worker": {"statements": [
        {"Sid": "BulkJobsTable", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-BulkJobsTable"},
        {"Sid": "BulkRecipientsTable", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-BulkRecipientsTable"},
        {"Sid": "RecipientsByJob", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-BulkRecipientsTable/index/jobId-index"},
        {"Sid": "ContactPhoneLookup", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"},
        {"Sid": "SendRateLimit", "Effect": "Allow", "Action": ["dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-RateLimitTable"},
        {"Sid": "MetaTokenReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"},
        {"Sid": "BulkQueueConsume", "Effect": "Allow",
         "Action": ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"},
        {"Sid": "ExistingDeadLetterQueue", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-lambda-async-dlq"},
        STAFF_AUTH, XRAY],
        "probe": {"jobId": "iam-probe-nonexistent-job"}, "probe_expect": None,
        "smoke": {"event": api_probe("/bulk/worker"), "status": 401}},
    # Reviewed 16 Dec 2026 (handler.py + lambda_utils audit/destructive_confirm/fresh_start/media_paths/
    # middleware/response/logging/masking/http_path/client_ip/validation/rate_limit/template_ttl/
    # whatsapp_types; no importlib or other lazy import; env MEDIA_BUCKET=wecare-digital-get only; 14 days
    # of logs empty, the function is unused). Admin-only, MFA on POST, no DLQ, destination, mapping, VPC,
    # schedule or CMK (the two KMS-encrypted tables use the AWS-managed aws/dynamodb key).
    # GET preview: Scan(Select=COUNT) on every registry table (37 incl. the fresh-start targets, all live),
    # ListBucket on the 12 exact registry/fresh-start prefixes, SQS GetQueueUrl+GetQueueAttributes on the
    # four registry queues, and a confirmation-token PutItem on SystemConfigTable (key `id`, rows are
    # `cleanup_confirm_*`, granted through dynamodb:LeadingKeys). POST: token GetItem/DeleteItem, one
    # AuditLogsTable PutItem (record_audit, fail closed), then _wipe_table. Only CLEANUP_ALLOWLIST tables
    # (RateLimitTable, TemplateAnalyticsTable) pass the guard, so DescribeTable+BatchWriteItem (batch_writer
    # delete) are granted on those two only. Not granted because the code refuses before reaching them:
    # S3 delete (S3_PREFIX_ALLOWLIST empty), SQS PurgeQueue (SQS_QUEUE_ALLOWLIST empty), fresh-start apply
    # (suspended: returns 409 without touching anything), any S3 GetObject (fresh_start.get_object_bytes is
    # never called by build_plan). Fresh-start preview needs DescribeTable on its 25 target tables.
    # Bucket policy: no Deny names a prefix listed here (the denies are CloudFront-only or other prefixes).
    # Probe only: an API-shaped unauthenticated GET, rejected 401 by require_auth before any data access.
    # No smoke: GET preview mints a token with PutItem, and POST deletes.
    "wecare-system-cleanup": {"statements": [
        {"Sid": "PreviewScanTables", "Effect": "Allow", "Action": ["dynamodb:Scan"],
         "Resource": [f"{DDB}{t}" for t in (
             "AuditLogsTable", "BulkJobsTable", "BulkRecipientsTable", "CartTable", "CommerceKeys",
             "ContactsTable", "ConversationHistoryTable", "ConversationMetaTable", "CustomerSessionsTable",
             "DLQMessagesTable", "DLTTemplates", "DownloadGrantsTable", "FlowLogTable", "FlowSubmissionTable",
             "IdentityClaimsTable", "InvoiceAssetsTable", "InvoiceDeliveryLogTable", "InvoiceItemsTable",
             "InvoiceSequenceTable", "InvoicesTable", "MediaFilesTable", "MessagesTable", "OrderTable",
             "PaymentAttemptsTable", "PaymentsTable", "RateLimitTable", "RazorpayWebhookLogTable",
             "ScheduledMessagesTable", "SecureFilesTable", "ServiceRequestsTable", "TemplateAnalyticsTable",
             "VoiceAwsTable", "VoiceCDRTable", "WhatsAppCallingTable", "WhatsAppInboundTable",
             "WhatsAppOutboundTable", "WhatsAppVoiceTable")]},
        {"Sid": "KeySchemaLookup", "Effect": "Allow", "Action": ["dynamodb:DescribeTable"],
         "Resource": [f"{DDB}{t}" for t in (
             "CartTable", "CommerceKeys", "ContactsTable", "ConversationHistoryTable", "ConversationMetaTable",
             "CustomerSessionsTable", "DownloadGrantsTable", "FlowLogTable", "FlowSubmissionTable",
             "IdentityClaimsTable", "InvoiceAssetsTable", "InvoiceDeliveryLogTable", "InvoiceItemsTable",
             "InvoicesTable", "MediaFilesTable", "MessagesTable", "OrderTable", "PaymentAttemptsTable",
             "PaymentsTable", "RateLimitTable", "RazorpayWebhookLogTable", "ScheduledMessagesTable",
             "SecureFilesTable", "ServiceRequestsTable", "TemplateAnalyticsTable", "WhatsAppInboundTable",
             "WhatsAppOutboundTable")]},
        {"Sid": "AllowListedWipeOnly", "Effect": "Allow", "Action": ["dynamodb:BatchWriteItem"],
         "Resource": [f"{DDB}RateLimitTable", f"{DDB}TemplateAnalyticsTable"]},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"{DDB}AuditLogsTable"},
        {"Sid": "ConfirmationTokens", "Effect": "Allow",
         "Action": ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:DeleteItem"],
         "Resource": f"{DDB}SystemConfigTable",
         "Condition": {"ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["cleanup_confirm_*"]}}},
        {"Sid": "PreviewListPrefixes", "Effect": "Allow", "Action": ["s3:ListBucket"],
         "Resource": "arn:aws:s3:::wecare-digital-get",
         "Condition": {"StringEquals": {"s3:prefix": [
             "o/stream/media/reports/",
             "secure/d/public/Invoice/customer_invoice/",
             "secure/d/public/catalog-deploy/catalog-media/generated/",
             "secure/d/public/receipts/",
             "secure/d/public/valut/",
             "secure/d/public/whatsapp/",
             "secure/d/public/whatsapp/calling-ai/",
             "secure/d/public/whatsapp/downloads/",
             "secure/d/public/whatsapp/incoming/",
             "secure/d/public/whatsapp/outgoing/",
             "secure/d/public/whatsapp/template-headers/",
             "secure/d/public/whatsapp/voice/"]}}},
        {"Sid": "PreviewQueueDepth", "Effect": "Allow", "Action": ["sqs:GetQueueUrl", "sqs:GetQueueAttributes"],
         "Resource": [f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-{q}"
                      for q in ("inbound-dlq", "bulk-dlq", "bulk-queue", "outbound-dlq")]},
        STAFF_AUTH, XRAY], "probe": api_probe("/system-cleanup"),
        "must_deny": [
            *[("dynamodb:BatchWriteItem", f"{DDB}{t}") for t in (
                "ContactsTable", "MessagesTable", "PaymentsTable", "CommerceKeys", "AuditLogsTable",
                "SystemConfigTable", "ShortLinksTable", "InvoicesTable")],
            *[("dynamodb:DeleteItem", f"{DDB}{t}") for t in (
                "ContactsTable", "RateLimitTable", "TemplateAnalyticsTable", "PaymentsTable", "CommerceKeys",
                "AuditLogsTable", "ShortLinksTable")],
            *[("dynamodb:PutItem", f"{DDB}{t}") for t in (
                "PaymentsTable", "CommerceKeys", "ContactsTable", "MessagesTable", "RateLimitTable")],
            ("dynamodb:UpdateItem", f"{DDB}RateLimitTable"),
            ("dynamodb:Scan", f"{DDB}SystemConfigTable"),
            ("dynamodb:Scan", f"{DDB}ShortLinksTable"),
            ("dynamodb:Query", f"{DDB}ContactsTable/index/phone-index"),
            ("dynamodb:DeleteTable", f"{DDB}RateLimitTable"),
            ("dynamodb:PutItem", f"{DDB}SystemConfigTable",
             [{"ContextKeyName": "dynamodb:LeadingKeys", "ContextKeyValues": ["whatsapp_events_config"],
               "ContextKeyType": "stringList"}]),
            ("dynamodb:DeleteItem", f"{DDB}SystemConfigTable",
             [{"ContextKeyName": "dynamodb:LeadingKeys", "ContextKeyValues": ["fresh-start_confirm_x"],
               "ContextKeyType": "stringList"}]),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:DeleteObjectVersion", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/Invoice/customer_invoice/probe"),
            ("s3:ListBucket", "arn:aws:s3:::wecare-digital-get",
             [{"ContextKeyName": "s3:prefix", "ContextKeyValues": ["secure/d/internal/credential-backups/"],
               "ContextKeyType": "string"}]),
            ("s3:ListBucket", "arn:aws:s3:::wecare-digital-get",
             [{"ContextKeyName": "s3:prefix", "ContextKeyValues": ["secure/d/internal/audit/"],
               "ContextKeyType": "string"}]),
            *[("sqs:PurgeQueue", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-{q}")
              for q in ("inbound-dlq", "bulk-dlq", "bulk-queue", "outbound-dlq")],
            ("sqs:ReceiveMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live"),
            ("secretsmanager:GetSecretValue",
             f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3")]},
    # Reviewed 16 Dec 2026 (live zip identical to the repo, 235/235 files). handler.py + lambda_utils
    # erasure/{inbox_delete,contact_conversation_delete}, ecommerce/contact_payment_links, identity_claims
    # (release only), contact_key, payment_status, media_paths, audit, destructive_confirm (clear-all only),
    # middleware/response/logging/masking/http_path/client_ip/validation/rate_limit/template_ttl/whatsapp_types.
    # No importlib; tables come from code defaults (live env sets none of them). Admin+MFA for every delete
    # scope, Operator floor, no DLQ, destination, mapping, schedule, VPC or CMK. 0 log events in 14 days.
    # scope=inbox|content-only (erasure/inbox_delete): Messages/Inbound/Outbound GetItem, Scan (contactId
    # filter), conditional DeleteItem and UpdateItem (content REMOVE); Contacts and ConversationMeta GetItem;
    # Invoices Query on contactId-index and Order Query on customerId-createdAt-index and customerPhone
    # (payment linkage guard); AuditLogs PutItem. scope=contact adds: Contacts UpdateItem (reservation) and
    # DeleteItem, ConversationMeta DeleteItem, IdentityClaims GetItem+DeleteItem (release), ScheduledMessages
    # DescribeTable+Scan+DeleteItem, and S3 head_object (GetObject, plus ListBucket so a missing key is 404
    # not 403) and delete_object (delete marker; no version delete) limited to the seven
    # MESSAGE_MEDIA_PREFIXES. PUT/PATCH edits payment fields: WhatsAppInbound UpdateItem (covered).
    # Not granted: the clear-all route (BatchWriteItem, SystemConfig token rows, table counts) because it
    # is switched off (ALLOW_MESSAGE_CLEAR_ALL unset returns 403 before any data access); enabling that flag
    # needs a reviewed policy change. HeadObject carries no s3:prefix, so ListBucket uses
    # StringLikeIfExists; the shared role has unconditional ListBucket, this keeps any prefixed listing
    # inside the same seven trees. Bucket policy: no Deny names these prefixes for non-listed roles.
    # Probe only: API-shaped unauthenticated request, 401 by require_auth before any lookup. No smoke:
    # every reachable route deletes or updates.
    "wecare-messages-delete": {"statements": [
        {"Sid": "MessageRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:DeleteItem", "dynamodb:UpdateItem"],
         "Resource": [f"{DDB}{t}" for t in ("MessagesTable", "WhatsAppInboundTable", "WhatsAppOutboundTable")]},
        {"Sid": "ContactRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
         "Resource": f"{DDB}ContactsTable"},
        {"Sid": "ConversationMetaRows", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:DeleteItem"],
         "Resource": f"{DDB}ConversationMetaTable"},
        {"Sid": "IdentityClaimRelease", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:DeleteItem"],
         "Resource": f"{DDB}IdentityClaimsTable"},
        {"Sid": "ScheduledRows", "Effect": "Allow",
         "Action": ["dynamodb:Scan", "dynamodb:DeleteItem", "dynamodb:DescribeTable"],
         "Resource": f"{DDB}ScheduledMessagesTable"},
        {"Sid": "InvoiceLinkage", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"{DDB}InvoicesTable/index/contactId-index"},
        {"Sid": "OrderLinkage", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": [f"{DDB}OrderTable/index/customerId-createdAt-index", f"{DDB}OrderTable/index/customerPhone"]},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"{DDB}AuditLogsTable"},
        {"Sid": "MessageMediaHeadAndDelete", "Effect": "Allow", "Action": ["s3:GetObject", "s3:DeleteObject"],
         "Resource": [f"arn:aws:s3:::wecare-digital-get/{p}*" for p in (
             "secure/d/public/whatsapp/incoming/", "secure/d/public/whatsapp/outgoing/",
             "secure/d/public/whatsapp/voice/", "secure/d/public/whatsapp/transcriptions/",
             "secure/d/public/whatsapp/calling-ai/", "secure/d/public/whatsapp/whatsapp-calling/",
             "o/stack/whatsapp-media/incoming/")]},
        {"Sid": "MessageMediaMissingKeyLookup", "Effect": "Allow", "Action": ["s3:ListBucket"],
         "Resource": "arn:aws:s3:::wecare-digital-get",
         "Condition": {"StringLikeIfExists": {"s3:prefix": [f"{p}*" for p in (
             "secure/d/public/whatsapp/incoming/", "secure/d/public/whatsapp/outgoing/",
             "secure/d/public/whatsapp/voice/", "secure/d/public/whatsapp/transcriptions/",
             "secure/d/public/whatsapp/calling-ai/", "secure/d/public/whatsapp/whatsapp-calling/",
             "o/stack/whatsapp-media/incoming/")]}}},
        STAFF_AUTH, XRAY], "probe": api_probe("/messages"),
        "must_deny": [
            *[("dynamodb:PutItem", f"{DDB}{t}") for t in (
                "MessagesTable", "ContactsTable", "WhatsAppInboundTable", "PaymentsTable", "CommerceKeys")],
            *[("dynamodb:BatchWriteItem", f"{DDB}{t}") for t in (
                "MessagesTable", "WhatsAppInboundTable", "WhatsAppOutboundTable", "ContactsTable")],
            *[("dynamodb:DeleteItem", f"{DDB}{t}") for t in (
                "PaymentsTable", "InvoicesTable", "OrderTable", "CommerceKeys", "AuditLogsTable",
                "SystemConfigTable", "ShortLinksTable")],
            *[("dynamodb:Scan", f"{DDB}{t}") for t in (
                "ContactsTable", "IdentityClaimsTable", "InvoicesTable", "OrderTable", "ConversationMetaTable",
                "AuditLogsTable", "SystemConfigTable")],
            *[("dynamodb:UpdateItem", f"{DDB}{t}") for t in (
                "IdentityClaimsTable", "InvoicesTable", "OrderTable", "ConversationMetaTable",
                "ScheduledMessagesTable", "AuditLogsTable", "PaymentsTable")],
            ("dynamodb:GetItem", f"{DDB}PaymentsTable"),
            ("dynamodb:GetItem", f"{DDB}InvoicesTable"),
            ("dynamodb:Query", f"{DDB}InvoicesTable/index/referenceId-index"),
            ("dynamodb:Query", f"{DDB}MessagesTable/index/channel-index"),
            ("dynamodb:DeleteTable", f"{DDB}MessagesTable"),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/Invoice/customer_invoice/probe"),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/template-headers/probe"),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/internal/audit/probe"),
            ("s3:DeleteObjectVersion", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/internal/credential-backups/probe"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/valut/probe"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:ListBucket", "arn:aws:s3:::wecare-digital-get",
             [{"ContextKeyName": "s3:prefix", "ContextKeyValues": ["secure/d/internal/credential-backups/"],
               "ContextKeyType": "string"}]),
            ("s3:ListBucket", "arn:aws:s3:::wecare-digital-get",
             [{"ContextKeyName": "s3:prefix", "ContextKeyValues": ["secure/d/public/valut/"],
               "ContextKeyType": "string"}]),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live"),
            ("secretsmanager:GetSecretValue",
             f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3")]},
    # Reviewed 16 Dec 2026 (live zip identical to the repo, 235/235 files). handler.py + lambda_utils
    # audit/contact_cleanup/contact_store/contact_key/customer_auth/destructive_confirm/identity_claims/
    # payment_status/privacy/identity/*/ecommerce/{contact_address,contact_lock,contact_payment_links,
    # india_address,payment_address}/erasure/{dispatch,live_preview,selective_preview,verified_identity}/
    # shared_tables/middleware/response/logging/masking/http_path/client_ip/validation/rate_limit/
    # template_ttl/whatsapp_types. Lazy imports followed; no importlib. Env sets only CONTACTS_TABLE, so
    # every other table is a code default (all 29 named below exist live). No DLQ, destination, mapping,
    # schedule, VPC or CMK (IdentityClaims/CustomerSessions use the AWS-managed aws/dynamodb key).
    # ContactsTable: GetItem, PutItem (create), UpdateItem (update/archive/restore/lock/merge/consent/
    # identity link), Scan (list/search/count/duplicate/cleanup), Query on phone-index, email-index,
    # bsuid-index, DeleteItem only inside the two-Admin local erasure transaction. IdentityClaimsTable:
    # GetItem (owner), UpdateItem (claim), DeleteItem (release/erasure). ConversationMetaTable GetItem
    # (erasure guard) + Scan (inventory). Read-only Scan inventory of the 23 erasure DEPENDENCY_TABLES
    # (also the cleanup/erasurePreview readers: Messages, Inbound, Outbound, Payments, PaymentAttempts,
    # Invoices, Order). Invoices Query on contactId-index and Order Query on customerId-createdAt-index and
    # customerPhone (payment linkage guard). SystemConfigTable rows: cleanup tokens `contact_cleanup_confirm_*`
    # (Put/Get/Delete) and erasure cases `verified_contact_remove:*` (Put/Get/Update, and the transaction's
    # Update), restricted with dynamodb:LeadingKeys. transact_write_items sub-operations: Update on
    # SystemConfig case row, Delete on Contacts, Delete on IdentityClaims (each covered above).
    # AuditLogs PutItem. Lambda invoke: only wecare-secure-files:live (RequestResponse, provisionCustomerIdentity,
    # CUSTOMER_LOGIN_FUNCTION default; that function holds the customer-pool Cognito grant, so contacts
    # needs no customer-pool Cognito action). Not granted: dispatch_approved_erasure invoke
    # (ERASURE_COORDINATOR_FUNCTION is unset, so the local path always runs), the in-memory rate limiter
    # (no AWS call), S3, SQS, secrets, SNS. No bucket-policy interaction (no S3).
    # Probe: unauthenticated API-shaped GET /contacts, 401 before any data access. Smoke on the candidate
    # only: internal GET ?stats=count, a Select=COUNT Scan of ContactsTable that returns {activeContacts: n}
    # (read the code path: _count_active performs no write, delete, invoke or send; internal events skip API auth).
    "wecare-contacts": {"statements": [
        {"Sid": "ContactRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem",
                    "dynamodb:Scan"],
         "Resource": f"{DDB}ContactsTable"},
        {"Sid": "ContactIndexes", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": [f"{DDB}ContactsTable/index/{i}" for i in ("phone-index", "email-index", "bsuid-index")]},
        {"Sid": "IdentityClaimRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
         "Resource": f"{DDB}IdentityClaimsTable"},
        {"Sid": "ConversationMetaRead", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Scan"],
         "Resource": f"{DDB}ConversationMetaTable"},
        {"Sid": "ErasureInventoryScan", "Effect": "Allow", "Action": ["dynamodb:Scan"],
         "Resource": [f"{DDB}{t}" for t in (
             "MessagesTable", "WhatsAppInboundTable", "WhatsAppOutboundTable", "PaymentsTable", "PaymentAttemptsTable", "InvoicesTable", "OrderTable", "FlowSubmissionTable", "FlowDraftTable", "FlowLogTable", "CustomerSessionsTable", "ScheduledMessagesTable", "DLQMessagesTable", "CrmActivities", "CrmLeads", "CrmOpportunities", "VoiceAwsTable", "VoiceCDRTable", "WhatsAppVoiceTable", "PstnSoftphoneSessions", "InvoiceAssetsTable", "InvoiceItemsTable", "InvoiceDeliveryLogTable")]},
        {"Sid": "InvoiceLinkage", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"{DDB}InvoicesTable/index/contactId-index"},
        {"Sid": "OrderLinkage", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": [f"{DDB}OrderTable/index/customerId-createdAt-index", f"{DDB}OrderTable/index/customerPhone"]},
        {"Sid": "CleanupTokensAndErasureCases", "Effect": "Allow",
         "Action": ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
         "Resource": f"{DDB}SystemConfigTable",
         "Condition": {"ForAllValues:StringLike": {"dynamodb:LeadingKeys": [
             "contact_cleanup_confirm_*", "verified_contact_remove:*"]}}},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"{DDB}AuditLogsTable"},
        {"Sid": "CustomerLoginProvisioner", "Effect": "Allow", "Action": ["lambda:InvokeFunction"],
         "Resource": f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-secure-files:live"},
        STAFF_AUTH, XRAY], "probe": api_probe("/contacts"),
        "smoke": {"event": {"httpMethod": "GET", "path": "/contacts", "queryStringParameters": {"stats": "count"}},
                  "status": 200},
        "must_deny": [
            *[("dynamodb:PutItem", f"{DDB}{t}") for t in (
                "PaymentsTable", "MessagesTable", "InvoicesTable", "CommerceKeys", "IdentityClaimsTable",
                "ConversationMetaTable", "RateLimitTable")],
            *[("dynamodb:DeleteItem", f"{DDB}{t}") for t in (
                "MessagesTable", "PaymentsTable", "InvoicesTable", "OrderTable", "AuditLogsTable",
                "ConversationMetaTable", "CommerceKeys", "ShortLinksTable", "ScheduledMessagesTable",
                "WhatsAppInboundTable")],
            *[("dynamodb:UpdateItem", f"{DDB}{t}") for t in (
                "MessagesTable", "PaymentsTable", "ConversationMetaTable", "InvoicesTable", "OrderTable")],
            *[("dynamodb:BatchWriteItem", f"{DDB}{t}") for t in (
                "ContactsTable", "MessagesTable", "IdentityClaimsTable")],
            *[("dynamodb:Scan", f"{DDB}{t}") for t in (
                "IdentityClaimsTable", "SystemConfigTable", "AuditLogsTable", "CommerceKeys", "ShortLinksTable",
                "RateLimitTable")],
            *[("dynamodb:GetItem", f"{DDB}{t}") for t in ("PaymentsTable", "MessagesTable", "OrderTable")],
            ("dynamodb:Query", f"{DDB}ContactsTable/index/other-index"),
            ("dynamodb:Query", f"{DDB}MessagesTable/index/channel-index"),
            ("dynamodb:DeleteTable", f"{DDB}ContactsTable"),
            *[(action, f"{DDB}SystemConfigTable",
               [{"ContextKeyName": "dynamodb:LeadingKeys", "ContextKeyValues": [key], "ContextKeyType": "stringList"}])
              for action in ("dynamodb:PutItem", "dynamodb:DeleteItem")
              for key in ("cleanup_confirm_x", "whatsapp_events_config")],
            ("dynamodb:GetItem", f"{DDB}SystemConfigTable",
             [{"ContextKeyName": "dynamodb:LeadingKeys", "ContextKeyValues": ["messages_clear_all_confirm_x"],
               "ContextKeyType": "stringList"}]),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-secure-files"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-secure-files:$LATEST"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-system-cleanup:live"),
            ("cognito-idp:AdminCreateUser", "arn:aws:cognito-idp:us-east-1:775261844268:userpool/us-east-1_46ULYuukt"),
            ("cognito-idp:AdminCreateUser", STAFF_POOL),
            ("cognito-idp:AdminDeleteUser", STAFF_POOL),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"),
            ("secretsmanager:GetSecretValue",
             f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3")]},
    # Reviewed 16 Dec 2026 against the LIVE zip (CodeSha256 tUy8bAGU...), not only the repo. handler.py +
    # lambda_utils notifications/{worker,store,alerts,service,service_alert_transport,service_alerts,
    # sinch_sms,...}, comms/notify, sinch_rcs, contact_store, message_store. No API/Cognito path (handler
    # never calls require_auth), so no staff-pool grant. Shapes: SQS batch (mapping on :live is DISABLED and
    # stays so; Lambda polls with this role, hence the queue consume grant), scheduled sweep, direct
    # {"jobId"}, and async {"action":"alert"} (OnFailure -> wecare-async-failure-destinations-dlq, 2 retries).
    # Worker job path: Deliveries GetItem+UpdateItem, Outbox UpdateItem + Query on status-availableAt-index,
    # Attempts PutItem. The claim transaction (Events/Deliveries/Outbox PutItem) is only reached from
    # service.process(), which handler.py never calls, so those Puts are NOT granted. Alert path: WebhookDedup
    # Put/Update/Get/Delete (AlertStore), SSM /wecare/config/sms-dlt-india, secret wecare/sinch/sms, MessagesTable
    # PutItem (message_store.put_message), ContactsTable GetItem + phone/bsuid index Query (service-alert RCS
    # consent lookup). Sends go through other Lambdas: wecare-outbound-whatsapp:live, wecare-rcs-send:live,
    # wecare-sms-aws:live. sinch_rcs also has a direct-API fallback that reads wecare/sinch/rcs. Both Sinch
    # secrets use the default aws/secretsmanager key (no KMS grant). No S3, SNS, SES, pinpoint-sms-voice, DLQ-read.
    # Probe: {"jobId": <nonexistent>} -> one Deliveries GetItem -> orphan_job 200, nothing sent or written.
    # Smokes: {"action":"status"} (config only, 200) and an unrecognised event (400, no AWS call).
    "wecare-notification-worker": {"statements": [
        {"Sid": "DeliveryRecords", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-NotificationDeliveries"},
        {"Sid": "OutboxLeaseAndRelease", "Effect": "Allow", "Action": ["dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-NotificationOutbox"},
        {"Sid": "OutboxSweepIndex", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-NotificationOutbox/index/status-availableAt-index"},
        {"Sid": "AttemptAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-NotificationAttempts"},
        {"Sid": "AlertClaims", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WebhookDedup"},
        {"Sid": "SmsMessageRecord", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"},
        {"Sid": "ContactLookup", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"},
        {"Sid": "ContactLookupIndexes", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": [f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable/index/phone-index",
                      f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable/index/bsuid-index"]},
        {"Sid": "SmsTemplateConfig", "Effect": "Allow", "Action": ["ssm:GetParameter"],
         "Resource": f"arn:aws:ssm:{REGION}:{ACCOUNT}:parameter/wecare/config/sms-dlt-india"},
        {"Sid": "SinchCredentialsReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": [f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/sinch/sms-H7xm3S",
                      f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/sinch/rcs-18kRci"]},
        {"Sid": "ExistingSenderFunctions", "Effect": "Allow", "Action": ["lambda:InvokeFunction"],
         "Resource": [f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live",
                      f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-rcs-send:live",
                      f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-sms-aws:live"]},
        {"Sid": "NotificationQueueConsume", "Effect": "Allow",
         "Action": ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-notification-queue"},
        {"Sid": "ExistingFailureDestination", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-async-failure-destinations-dlq"},
        XRAY],
        "probe": {"jobId": "iam-probe-nonexistent-job"}, "probe_expect": (200,),
        "smoke": [{"event": {"action": "status"}, "status": 200},
                  {"event": {"iam_probe": True}, "status": 400}],
        "must_deny": [
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-NotificationOutbox"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-NotificationDeliveries"),
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-NotificationDeliveries"),
            ("dynamodb:Scan", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("dynamodb:UpdateItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("sms-voice:SendTextMessage", f"arn:aws:sms-voice:{REGION}:{ACCOUNT}:phone-number/phone-8b753d69919447bf93e21e35e2363d09"),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-razorpay-webhook:live"),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-notification-queue"),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe")]},
    # Reviewed 16 Dec 2026 against the LIVE zip (CodeSha256 mqaJWj5Z...). handler.py (4,726 lines) + lambda_utils
    # middleware/message_store/contact_store/identity_claims/live_smoke/direct_send/payment_readiness/
    # notifications.alerts (producer only)/ecommerce helpers. The ecommerce modules (order_keys,
    # wa_payment_request, business_identity, checkout_pricing, default_coupon, wa_order_status) are imported
    # for pure helpers only: the handler passes them no table, so no Orders/Payments/Invoices/PaymentAttempts
    # grant exists. Tables: WhatsAppOutboundTable GetItem/PutItem/UpdateItem (send claim, final row);
    # MessagesTable PutItem (put_message); ContactsTable GetItem, Scan (contactId fallback), PutItem
    # (conditional create), UpdateItem, Query on phone-index only (find_by_phone; bsuid lookup is never
    # called); IdentityClaimsTable GetItem/UpdateItem/DeleteItem (aws/dynamodb key, no KMS grant);
    # RateLimitTable Get/Put/Update; SystemConfigTable GetItem (whatsapp_auto_thumb); WhatsAppInboundTable
    # GetItem + Query on senderPhone-status-index (typing-indicator wamid). Meta token secret read (default
    # key). S3 wecare-digital-get: GetObject (head_object/get_object of a caller-named key) under the
    # whatsapp tree and customer invoice images (same read scope as messages-read; those are the only
    # callers' prefixes: staff uploads, wa-tpl assets, invoice-engine PNG/PDF); PutObject only under
    # whatsapp/outgoing/ (base64 upload and presigned PUT) and whatsapp/wa-tpl/ (presigned POST for reusable
    # assets). Lambda invoke: wecare-whatsapp-business-api:live (payment readiness reads) and
    # wecare-notification-worker:live (async alert producer). cloudwatch:PutMetricData restricted to
    # namespace WECARE.DIGITAL. Async OnFailure -> wecare-async-failure-destinations-dlq. Staff-pool auth
    # (ADMIN_MFA_REQUIRED=true). No SES/SNS/SQS-consume/Cognito-write/Bedrock/Textract; the checkout
    # payment-template path calls Meta over HTTPS only.
    # Probe: unauthenticated API-shaped POST -> 401 from require_auth before any lookup or send.
    # Smoke: an internal {"action":"getUploadUrl"} request (skips auth by design) returns a presigned
    # PUT for a never-used key under outgoing/: signs with the role credentials, no S3 call, no send, no write.
    "wecare-outbound-whatsapp": {"statements": [
        {"Sid": "OutboundMessageRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppOutboundTable"},
        {"Sid": "UnifiedMessageWrite", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"},
        {"Sid": "ContactRecords", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"},
        {"Sid": "ContactPhoneIndex", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable/index/phone-index"},
        {"Sid": "IdentityClaims", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-IdentityClaimsTable"},
        {"Sid": "SendRateLimit", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-RateLimitTable"},
        {"Sid": "AutoThumbConfigRead", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SystemConfigTable"},
        {"Sid": "InboundWindowRead", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppInboundTable"},
        {"Sid": "InboundSenderIndex", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppInboundTable/index/senderPhone-status-index"},
        {"Sid": "MetaTokenReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"},
        {"Sid": "MediaRead", "Effect": "Allow", "Action": ["s3:GetObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/*",
                      "arn:aws:s3:::wecare-digital-get/secure/d/public/Invoice/customer_invoice/*"]},
        {"Sid": "OutgoingAndTemplateAssetWrite", "Effect": "Allow", "Action": ["s3:PutObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/outgoing/*",
                      "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/wa-tpl/*"]},
        {"Sid": "ExistingInvokeTargets", "Effect": "Allow", "Action": ["lambda:InvokeFunction"],
         "Resource": [f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-whatsapp-business-api:live",
                      f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-notification-worker:live"]},
        {"Sid": "DeliveryMetrics", "Effect": "Allow", "Action": ["cloudwatch:PutMetricData"], "Resource": "*",
         "Condition": {"StringEquals": {"cloudwatch:namespace": "WECARE.DIGITAL"}}},
        {"Sid": "ExistingFailureDestination", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-async-failure-destinations-dlq"},
        STAFF_AUTH, XRAY], "probe": api_probe("/whatsapp/send"),
        "smoke": {"event": {"body": json.dumps({"action": "getUploadUrl", "mediaType": "image/png",
                                                 "filename": "iam-probe.png"})}, "status": 200},
        "must_deny": [
            ("dynamodb:GetItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PaymentsTable"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PaymentsTable"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-InvoicesTable"),
            ("dynamodb:UpdateItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppInboundTable"),
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppOutboundTable"),
            ("dynamodb:Scan", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/Invoice/customer_invoice/probe.png"),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/outgoing/probe"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/drop-docs/probe"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-razorpay-webhook:live"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-rcs-send:live"),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/sinch/rcs-18kRci"),
            ("ses:SendEmail", f"arn:aws:ses:{REGION}:{ACCOUNT}:identity/wecare.digital"),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue")]},
    # Reviewed 16 Dec 2026 against the LIVE zip (CodeSha256 U4bcIgi0...). handler.py + lambda_utils
    # partner_billing/partner_tokens/audit/rate_limit/middleware/ecommerce.order_keys (top-up intent only).
    # No Lambda invoke, S3, SQS, SES, DLQ, async destination, event-source mapping or VPC. Tables:
    # SystemConfigTable GetItem/PutItem (conditional tenant create, disconnect rewrite) + Scan (tenant
    # list; partner_tokens.list_tenants); PartnerWallet Get/Put/Update + Scan (wallet suspend, top-up,
    # settings, list); PartnerLedger Put + Query (no index); AuditLogsTable PutItem; RateLimitTable
    # UpdateItem (public signup throttle); CommerceKeys Put/Get/Update (allocate_payment_reference +
    # reserve_topup_intent claim rows, bind_topup_payment_link update; no delete); MessagesTable Query on
    # partnerWabaId-index only (the bounded-Scan fallback runs only if that index is missing, and the index
    # is ACTIVE, so no Scan grant). SNS Publish to the one alert topic (default key, no KMS grant). Secrets:
    # Meta token (app secret for appsecret_proof), wecare/razorpay/api (payment-link creation), and the
    # wecare/partners/* namespace (GetSecretValue for partner_tokens, CreateSecret for create-only token
    # storage; the refresh job owns PutSecretValue, so it is not granted here). All three use the default
    # key. Staff pool: AdminGetUser/AdminListGroupsForUser (middleware, partner-login check) and
    # AdminDisableUser (disconnect, guarded in code to a Partner-only login bound to that WABA).
    # Probe: unauthenticated API-shaped GET /partners/me -> 401 from require_auth. Smoke: internal
    # GET /partners/tenants (no requestContext skips auth) runs one SystemConfigTable Scan and filters to
    # the caller's own (absent) WABA, so it returns an empty list: read-only, nothing sent or written.
    # Not exercised (provider/payment side effects): embedded-signup, top-up, send, disconnect, charge.
    "wecare-partner-onboarding": {"statements": [
        {"Sid": "SystemConfigRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Scan"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SystemConfigTable"},
        {"Sid": "PartnerWallet", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Scan"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PartnerWallet"},
        {"Sid": "PartnerLedger", "Effect": "Allow", "Action": ["dynamodb:PutItem", "dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PartnerLedger"},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-AuditLogsTable"},
        {"Sid": "SignupRateLimit", "Effect": "Allow", "Action": ["dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-RateLimitTable"},
        {"Sid": "TopupIntentRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-CommerceKeys"},
        {"Sid": "PartnerMessagesIndex", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable/index/partnerWabaId-index"},
        {"Sid": "WalletAlertTopic", "Effect": "Allow", "Action": ["sns:Publish"],
         "Resource": f"arn:aws:sns:{REGION}:{ACCOUNT}:stack-wecare-digital"},
        {"Sid": "ApplicationSecretsReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": [f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3",
                      f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/razorpay/api-vaHEaM"]},
        {"Sid": "TenantCredentialNamespace", "Effect": "Allow",
         "Action": ["secretsmanager:GetSecretValue", "secretsmanager:CreateSecret"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/partners/*"},
        {"Sid": "PartnerLoginDisable", "Effect": "Allow", "Action": ["cognito-idp:AdminDisableUser"],
         "Resource": STAFF_POOL},
        STAFF_AUTH, XRAY], "probe": api_probe("/partners/me"),
        "smoke": {"event": {"httpMethod": "GET", "path": "/partners/tenants"}, "status": 200},
        "must_deny": [
            ("secretsmanager:PutSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/partners/probe-AbCdEf"),
            ("secretsmanager:DeleteSecret", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/partners/probe-AbCdEf"),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/razorpay-webhook-AbCdEf"),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/sinch/rcs-18kRci"),
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-CommerceKeys"),
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PartnerWallet"),
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PartnerLedger"),
            ("dynamodb:UpdateItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PartnerLedger"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-PaymentsTable"),
            ("dynamodb:Scan", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"),
            ("dynamodb:GetItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("cognito-idp:AdminDisableUser", "arn:aws:cognito-idp:us-east-1:775261844268:userpool/us-east-1_46ULYuukt"),
            ("cognito-idp:AdminCreateUser", STAFF_POOL),
            ("cognito-idp:AdminDeleteUser", STAFF_POOL),
            ("cognito-idp:AdminAddUserToGroup", STAFF_POOL),
            ("sns:Publish", f"arn:aws:sns:{REGION}:{ACCOUNT}:push-fixture"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-razorpay-webhook:live")]},
    # Reviewed 17 Dec 2026 against the LIVE alias (v315, scoped role) and handler.py + lambda_utils
    # contact_store/audit/flow_records/flow_completion/media_paths/shared_tables/ecommerce (order_*,
    # website_drop_docs*). The role also carries ONE attached managed policy, F003ServiceApiAssumeDownloadSigner
    # (Deny sts:AssumeRole on wecare-f003-staff-download-signer unless lambda:SourceFunctionArn is this function,
    # plus the matching Allow); ATTACHED_MANAGED lists it so ensure_role/verify tolerate exactly that policy.
    # The signer role's trust names this scoped role as well as the shared role (rollback path). Statements below
    # are the live inline policy `function-scoped-access` (renamed from `service-api-runtime`). Document S3 grants:
    # manual/ Get+Put (presigned upload/download, HEAD), flow/ Get, whatsapp/incoming Get. No DeleteItem on
    # OrderTable, no GetObjectVersion (versioned downloads go through the signer role), no secrets.
    # Probe: API-shaped unauthenticated GET -> 401. Smoke: signer preflight (body key, no statusCode) plus
    # internal GET /faq and /service/history (read-only Scans).
    "wecare-service-api": {"statements": [
        {"Sid": "OrderAndDocumentRecords", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": [DDB + "OrderTable", DDB + "DocumentTable"]},
        {"Sid": "ReadIdentityAndPaymentState", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": [DDB + "ContactsTable", DDB + "PaymentAttemptsTable", DDB + "CommerceKeys"]},
        {"Sid": "SubmissionRecords", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": [DDB + "FlowSubmissionTable"]},
        {"Sid": "History", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": [DDB + "RequestStatusHistoryTable", DDB + "DocumentHistoryTable", DDB + "AuditLogsTable"]},
        {"Sid": "StatusListing", "Effect": "Allow", "Action": ["dynamodb:Scan"],
         "Resource": [DDB + "RequestStatusHistoryTable"]},
        {"Sid": "Drafts", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem"],
         "Resource": [DDB + "FlowDraftTable"]},
        {"Sid": "Faq", "Effect": "Allow",
         "Action": ["dynamodb:Scan", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
         "Resource": [DDB + "FaqTable"]},
        {"Sid": "MessageState", "Effect": "Allow", "Action": ["dynamodb:UpdateItem"],
         "Resource": [DDB + "MessagesTable"]},
        {"Sid": "NamedIndexes", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": [DDB + "OrderTable/index/customerPhone", DDB + "OrderTable/index/orderStatus",
                      DDB + "OrderTable/index/source", DDB + "OrderTable/index/shortId",
                      DDB + "FlowSubmissionTable/index/orderId", DDB + "FlowSubmissionTable/index/flowCode",
                      DDB + "ContactsTable/index/phone-index",
                      DDB + "RequestStatusHistoryTable/index/orderId",
                      DDB + "RequestStatusHistoryTable/index/submissionId",
                      DDB + "DocumentTable/index/orderId", DDB + "DocumentTable/index/verificationStatus",
                      DDB + "DocumentTable/index/sourceType", DDB + "FaqTable/index/category",
                      DDB + "MessagesTable/index/whatsappMessageId-index"]},
        {"Sid": "ManualFiles", "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/drop-docs/manual/*"]},
        {"Sid": "IncomingFiles", "Effect": "Allow", "Action": ["s3:GetObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/*"]},
        {"Sid": "InvoiceCancellation", "Effect": "Allow", "Action": ["lambda:InvokeFunction"],
         "Resource": [f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-commerce:live"]},
        {"Sid": "StaffIdentity", "Effect": "Allow",
         "Action": ["cognito-idp:AdminGetUser", "cognito-idp:AdminListGroupsForUser"], "Resource": [STAFF_POOL]},
        XRAY,
        {"Sid": "OrderBatchRead", "Effect": "Allow", "Action": ["dynamodb:BatchGetItem"],
         "Resource": [DDB + "OrderTable"]},
        {"Sid": "FlowDropDocsRead", "Effect": "Allow", "Action": ["s3:GetObject"],
         "Resource": ["arn:aws:s3:::wecare-digital-get/secure/d/public/drop-docs/flow/*"]}],
        "probe": api_probe("/service/orders"),
        "smoke": [{"event": {"internalAction": "f003SignerPreflight"}, "body_key": "signerAvailable", "body_value": True},
                  {"event": {"httpMethod": "GET", "path": "/faq"}, "status": 200},
                  {"event": {"httpMethod": "GET", "path": "/service/history"}, "status": 200}],
        "must_deny": [
            ("dynamodb:DeleteItem", DDB + "OrderTable"),
            ("dynamodb:PutItem", DDB + "ContactsTable"),
            ("s3:GetObjectVersion", "arn:aws:s3:::wecare-digital-get/secure/d/public/drop-docs/manual/probe.pdf"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe.jpg"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-commerce"),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-Probe0")]},
    # Reviewed 16 Dec 2026 against the LIVE zip (CodeSha256 uiGthkhm...). handler.py + lambda_utils
    # media_paths/middleware/response/validation/privacy/logging (rate_limit is imported by the package
    # __init__ but never called). Every route needs auth (Admin for POST/PUT/DELETE); internal invokes skip
    # it as everywhere else. Tables: WhatsAppVoiceTable Scan/PutItem/BatchWriteItem (call logs, clear-logs);
    # WhatsAppOutboundTable GetItem/PutItem/UpdateItem (audio send record, transcription writeback);
    # WhatsAppInboundTable GetItem/UpdateItem (transcription lookup/writeback); MessagesTable UpdateItem
    # (transcription on the unified row); SystemConfigTable GetItem/PutItem (language-config); ContactsTable
    # GetItem. Meta token secret read (default key). Polly SynthesizeSpeech has no resource-level permission.
    # S3 wecare-digital-get: PutObject voice/ (TTS mp3, base64 recording); GetObject whatsapp/* (send existing
    # audio). The legacy o/stack/whatsapp-media/incoming/ tree holds no objects. Async OnFailure -> existing
    # failure queue. The POST /transcribe route calls Transcribe and Translate, which the shared role never
    # granted (Transcribe job history is empty), so that route fails today. It is deliberately NOT granted
    # at migration. Enabled 17 Dec 2026 (owner-authorised reviewed change, handler _handle_transcribe): job names
    # are `wecare-<12 hex>`, so GetTranscriptionJob is limited to transcription-job/wecare-*; StartTranscriptionJob has no resource-level support
    # (Resource "*") and is pinned by condition to OutputBucketName=wecare-digital-get and OutputKey whatsapp/transcriptions/*;
    # translate:TranslateText has no resource-level support (Resource "*"); the job reads the media with the
    # caller's credentials (GetObject on whatsapp/* already granted) and writes OutputKey under
    # whatsapp/transcriptions/, which the handler then reads and deletes (Get/Put/Delete on that prefix only).
    # No DataAccessRole is passed, so no iam:PassRole. The bucket default encryption is AES256 (no KMS).
    # No SQS consume, SNS, SES, Lambda invoke, VPC, mapping.
    # Probe: unauthenticated API-shaped GET -> 401. Smoke: internal GET (method read from requestContext.http) /whatsapp-voice/logs?limit=1
    # (VoiceTable Scan, read-only) and GET /whatsapp-voice/voices (static list).
    "wecare-whatsapp-voice": {"statements": [
        {"Sid": "VoiceLogRows", "Effect": "Allow",
         "Action": ["dynamodb:Scan", "dynamodb:PutItem", "dynamodb:BatchWriteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppVoiceTable"},
        {"Sid": "OutboundMessageRows", "Effect": "Allow",
         "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppOutboundTable"},
        {"Sid": "InboundTranscriptionRows", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppInboundTable"},
        {"Sid": "UnifiedTranscriptionWriteback", "Effect": "Allow", "Action": ["dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"},
        {"Sid": "VoiceLanguageConfig", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SystemConfigTable"},
        {"Sid": "ContactRead", "Effect": "Allow", "Action": ["dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"},
        {"Sid": "MetaTokenReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"},
        {"Sid": "SpeechSynthesis", "Effect": "Allow", "Action": ["polly:SynthesizeSpeech"], "Resource": "*"},
        {"Sid": "VoiceWrite", "Effect": "Allow", "Action": ["s3:PutObject"],
         "Resource": "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/voice/*"},
        {"Sid": "WhatsappMediaRead", "Effect": "Allow", "Action": ["s3:GetObject"],
         "Resource": "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/*"},
        {"Sid": "ExistingFailureDestination", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:wecare-async-failure-destinations-dlq"},
        STAFF_AUTH, XRAY,
        {"Sid": "TranscribeStart", "Effect": "Allow", "Action": ["transcribe:StartTranscriptionJob"], "Resource": "*",
         "Condition": {"StringEquals": {"transcribe:OutputBucketName": "wecare-digital-get"},
                       "StringLike": {"transcribe:OutputKey": "secure/d/public/whatsapp/transcriptions/*"}}},
        {"Sid": "TranscribeStatus", "Effect": "Allow", "Action": ["transcribe:GetTranscriptionJob"],
         "Resource": f"arn:aws:transcribe:{REGION}:{ACCOUNT}:transcription-job/wecare-*"},
        {"Sid": "TranslateText", "Effect": "Allow", "Action": ["translate:TranslateText"], "Resource": "*"},
        {"Sid": "TranscriptionOutput", "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
         "Resource": "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/transcriptions/*"}],
        "probe": api_probe("/whatsapp-voice/logs"),
        "smoke": [{"event": {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/whatsapp-voice/logs",
                             "queryStringParameters": {"limit": "1"}}, "status": 200},
                  {"event": {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/whatsapp-voice/voices"},
                   "status": 200}],
        "must_deny": [
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppVoiceTable"),
            ("dynamodb:Scan", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppOutboundTable"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("dynamodb:UpdateItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/outgoing/probe.ogg"),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/voice/probe.mp3"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/Invoice/customer_invoice/probe.png"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/Invoice/customer_invoice/probe.png"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live"),
            ("sms-voice:SendVoiceMessage", f"arn:aws:sms-voice:{REGION}:{ACCOUNT}:phone-number/phone-8b753d69919447bf93e21e35e2363d09"),
            ("transcribe:StartTranscriptionJob", "*", [
                {"ContextKeyName": "transcribe:OutputBucketName", "ContextKeyValues": ["other-bucket"], "ContextKeyType": "string"},
                {"ContextKeyName": "transcribe:OutputKey", "ContextKeyValues": ["secure/d/public/whatsapp/transcriptions/probe.json"], "ContextKeyType": "string"}]),
            ("transcribe:StartTranscriptionJob", "*", [
                {"ContextKeyName": "transcribe:OutputBucketName", "ContextKeyValues": ["wecare-digital-get"], "ContextKeyType": "string"},
                {"ContextKeyName": "transcribe:OutputKey", "ContextKeyValues": ["secure/d/public/whatsapp/outgoing/probe.json"], "ContextKeyType": "string"}]),
            ("transcribe:GetTranscriptionJob", f"arn:aws:transcribe:{REGION}:{ACCOUNT}:transcription-job/other-probe"),
            ("transcribe:DeleteTranscriptionJob", f"arn:aws:transcribe:{REGION}:{ACCOUNT}:transcription-job/wecare-probe"),
            ("s3:DeleteObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe.ogg"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe.ogg"),
            ("bedrock:InvokeModel", f"arn:aws:bedrock:{REGION}::foundation-model/amazon.nova-lite-v1:0"),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue")]},
    # Reviewed 16 Dec 2026 against the LIVE zip (CodeSha256 BK/KCIeo...). handler.py + lambda_utils
    # audit/message_store/webhook_dedup/wa_internal_event/media_paths/middleware/notifications.alerts
    # (producer only). Shapes: public Meta webhook (GET verify, signed POST), Admin routes (config, logs,
    # active, reject/hangup, outbound, clear-logs), and internal {"action": post_call_sip|cert_check} from the
    # Asterisk box. Tables: WhatsAppCallingTable Put/Update/Scan/BatchWrite + Query on callId-index;
    # SystemConfigTable GetItem/PutItem; ContactsTable Query on phone-index (contact lookup); WebhookDedup
    # PutItem (webhook_dedup.claim_event only); MessagesTable PutItem (put_call_breadcrumb); AuditLogsTable
    # PutItem. Meta token secret (tokens, app secrets and webhook verify token live in it; default key).
    # Lambda invoke: wecare-inbound-whatsapp:live (async forward of non-call webhooks) and
    # wecare-notification-worker:live (async alert producer). SQS SendMessage to the inbound DLQ (parking a
    # webhook that could not be forwarded; no consume). Polly SynthesizeSpeech (no resource-level permission)
    # + S3 PutObject under whatsapp/whatsapp-calling/ for the IVR greeting mp3. cloudwatch:PutMetricData
    # restricted to namespace Wecare/SIP (cert expiry). No Transcribe/Bedrock/SNS/SES, DLQ, async
    # destination or event-source mapping. No S3 read (the IVR URL is served through the CDN).
    # Probe: Meta verify with an invalid token (public route) -> 403, and it only reaches 403 after the
    # Meta secret is read, so it proves GetSecretValue. Smoke: unauthenticated Admin route -> 401.
    # Not exercised: signed webhook POST, outbound, reject/hangup, post_call_sip, cert_check, clear-logs.
    "wecare-whatsapp-calling": {"statements": [
        {"Sid": "CallLogRows", "Effect": "Allow",
         "Action": ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Scan", "dynamodb:BatchWriteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppCallingTable"},
        {"Sid": "CallLogByCallId", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppCallingTable/index/callId-index"},
        {"Sid": "CallingConfig", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-SystemConfigTable"},
        {"Sid": "ContactPhoneLookup", "Effect": "Allow", "Action": ["dynamodb:Query"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable/index/phone-index"},
        {"Sid": "WebhookClaims", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WebhookDedup"},
        {"Sid": "CallBreadcrumb", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"},
        {"Sid": "AuditAppend", "Effect": "Allow", "Action": ["dynamodb:PutItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-AuditLogsTable"},
        {"Sid": "MetaTokenReadOnly", "Effect": "Allow", "Action": ["secretsmanager:GetSecretValue"],
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-5vu2o3"},
        {"Sid": "ExistingInvokeTargets", "Effect": "Allow", "Action": ["lambda:InvokeFunction"],
         "Resource": [f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-inbound-whatsapp:live",
                      f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-notification-worker:live"]},
        {"Sid": "ParkFailedForward", "Effect": "Allow", "Action": ["sqs:SendMessage"],
         "Resource": f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-inbound-dlq"},
        {"Sid": "IvrSpeech", "Effect": "Allow", "Action": ["polly:SynthesizeSpeech"], "Resource": "*"},
        {"Sid": "IvrGreetingWrite", "Effect": "Allow", "Action": ["s3:PutObject"],
         "Resource": "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/whatsapp-calling/*"},
        {"Sid": "SipCertMetric", "Effect": "Allow", "Action": ["cloudwatch:PutMetricData"], "Resource": "*",
         "Condition": {"StringEquals": {"cloudwatch:namespace": "Wecare/SIP"}}},
        STAFF_AUTH, XRAY],
        "probe": {"httpMethod": "GET", "path": "/whatsapp", "headers": {},
                  "queryStringParameters": {"hub.mode": "subscribe", "hub.verify_token": "iam-probe-invalid",
                                            "hub.challenge": "iam-probe"},
                  "requestContext": {"apiId": "zllr9lrg7j", "domainName": "probe.invalid",
                                     "http": {"method": "GET", "sourceIp": "192.0.2.1", "path": "/whatsapp"}}},
        "smoke": {"event": api_probe("/whatsapp/config"), "status": 401},
        "must_deny": [
            ("dynamodb:DeleteItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WhatsAppCallingTable"),
            ("dynamodb:GetItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("dynamodb:PutItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-ContactsTable"),
            ("dynamodb:UpdateItem", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WebhookDedup"),
            ("dynamodb:Scan", f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-MessagesTable"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/incoming/probe"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/public/whatsapp/outgoing/probe"),
            ("sqs:ReceiveMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-inbound-dlq"),
            ("sqs:DeleteMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-inbound-dlq"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-rcs-send:live"),
            ("transcribe:StartTranscriptionJob", "*"),
            ("cloudwatch:PutMetricData", "*", [{"ContextKeyName": "cloudwatch:namespace",
                                                "ContextKeyValues": ["Other/Namespace"], "ContextKeyType": "string"}]),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/sinch/rcs-18kRci"),
            ("sns:Publish", f"arn:aws:sns:{REGION}:{ACCOUNT}:stack-wecare-digital")]},
    # Reviewed 18 Dec 2026 from the deployed v314 package (handler.py plus the lambda_utils modules it
    # reaches) and scripts/plan_service_api_role.py. The grant lives there and is reused here, so the
    # reviewed document, the simulator and the deployed role cannot drift apart. The F003
    # signer assumption is not inline: it comes from managed policy F003ServiceApiAssumeDownloadSigner.
    # Apply order: ensure signer trust admits the new role (additive, old role kept), then `apply`,
    # whose candidate gate also runs the deny-all f003SignerPreflight (the only positive proof of
    # lambda:SourceFunctionArn). Every probe is unauthenticated and is rejected before any read,
    # write or send. The staff download, upload, order and cancel paths are not invoked.
    "wecare-service-api": {"probe": api_probe("/orders"),
                           "smoke": [{"event": {**api_probe("/orders"), "httpMethod": "POST",
                                                "body": "{}"}, "status": 401},
                                     {"event": {**api_probe("/faq/x"), "httpMethod": "DELETE"}, "status": 401},
                                     {"event": {**api_probe("/documents"), "httpMethod": "PUT",
                                                "body": "{}"}, "status": 401}],
                           "preflight": {"internalAction": "f003SignerPreflight"},
                           "must_deny": []},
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

# Managed policies a scoped role may carry besides its inline policy (name -> exact ARN), per function.
ATTACHED_MANAGED = {"wecare-service-api": {"F003ServiceApiAssumeDownloadSigner"}}


def attached_ok(fn: str, attached: list) -> bool:
    allowed = {f"arn:aws:iam::{ACCOUNT}:policy/{n}" for n in ATTACHED_MANAGED.get(fn, ())}
    return {p["PolicyArn"] for p in attached} <= allowed and len(attached) == len({p["PolicyArn"] for p in attached})


def smoke_ok(smoke: dict, body: dict) -> bool:
    """A smoke passes on its HTTP statusCode, or (body_key/body_value) on a result key for events that
    return a bare dict with no statusCode (internal actions such as the F003 signer preflight)."""
    if "body_key" in smoke:
        return body.get(smoke["body_key"]) == smoke["body_value"]
    return body.get("statusCode") == smoke["status"]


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


SERVICE_API = "wecare-service-api"
SIGNER_ROLE = f"arn:aws:iam::{ACCOUNT}:role/wecare-f003-staff-download-signer"
def service_api_policy() -> dict:
    """The reviewed grant from scripts/plan_service_api_role.py (single source of truth)."""
    from plan_service_api_role import proposal
    if proposal()["trust"] != trust():
        raise ValueError("Reviewed trust differs from the deployed trust template")
    return proposal()["runtime"]
def service_api_cases(policy: dict) -> list:
    """(action, resource, allowed, context). The signer assumption depends on lambda:SourceFunctionArn,
    which the simulator ignores (BLOCKERS 18 Dec); it is proven by the runtime preflight instead. Here
    it is only required to be denied for every other target and absent from the simulator result."""
    cases = []
    for st in policy["Statement"]:
        if st["Action"] == "sts:AssumeRole":
            continue
        for action in st["Action"]:
            for res in (st["Resource"] if isinstance(st["Resource"], list) else [st["Resource"]]):
                res = res.replace(":*", ":log-stream:probe") if st["Sid"] == "OwnLogs" else res
                res = res[:-1] + "synthetic-permission-probe" if res.endswith("/*") else res
                cases.append((action, res, True, None))
    t = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-"
    media = "arn:aws:s3:::wecare-digital-get/secure/d/public/"
    native = media + "drop-docs/WD-ORD-12345678/2026-12-18/00-00-00Z/" + "a" * 32 + ".pdf"
    for action, res in [
            ("dynamodb:DeleteItem", t + "OrderTable"), ("dynamodb:DeleteItem", t + "DocumentTable"),
            ("dynamodb:DeleteTable", t + "OrderTable"), ("dynamodb:PutItem", t + "CommerceKeys"),
            ("dynamodb:UpdateItem", t + "PaymentAttemptsTable"), ("dynamodb:Scan", t + "ContactsTable"),
            ("dynamodb:PutItem", t + "ContactsTable"), ("dynamodb:Scan", t + "AuditLogsTable"),
            ("dynamodb:GetItem", t + "AuditLogsTable"), ("dynamodb:DeleteItem", t + "AuditLogsTable"),
            ("dynamodb:GetItem", t + "ScheduledMessagesTable"), ("dynamodb:GetItem", t + "PaymentsTable"),
            ("dynamodb:Query", t + "OrderTable/index/customerId-createdAt-index"),
            ("dynamodb:Scan", t + "FlowSubmissionTable"), ("dynamodb:Scan", t + "DocumentHistoryTable"),
            ("dynamodb:GetItem", t + "base-wecare-digital-ContactsTable"),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/razorpay-AbCdEf"),
            ("secretsmanager:GetSecretValue", f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-Probe0"),
            ("kms:Decrypt", f"arn:aws:kms:{REGION}:{ACCOUNT}:key/00000000-0000-0000-0000-000000000000"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-commerce"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-commerce:314"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-outbound-whatsapp:live"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-secure-files:live"),
            ("lambda:InvokeFunction", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{SERVICE_API}:live"),
            ("lambda:UpdateFunctionConfiguration", f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{SERVICE_API}"),
            ("s3:GetObject", media + "drop-docs/WD-ORD-12345678/synthetic"),
            ("s3:GetObject", native), ("s3:GetObjectVersion", native), ("s3:PutObject", native),
            ("s3:GetObjectVersion", media + "drop-docs/manual/synthetic"),
            ("s3:DeleteObject", media + "drop-docs/manual/synthetic"),
            ("s3:PutObject", media + "whatsapp/incoming/synthetic"),
            ("s3:GetObject", media + "whatsapp/outgoing/synthetic"),
            ("s3:GetObject", "arn:aws:s3:::wecare-digital-get/secure/d/internal/audit/cloudtrail/synthetic"),
            ("s3:PutObject", "arn:aws:s3:::wecare-digital-get/secure/d/internal/audit/cloudtrail/synthetic"),
            ("s3:ListBucket", "arn:aws:s3:::wecare-digital-get"),
            ("sqs:SendMessage", f"arn:aws:sqs:{REGION}:{ACCOUNT}:stack-wecare-digital-bulk-queue"),
            ("sns:Publish", f"arn:aws:sns:{REGION}:{ACCOUNT}:stack-wecare-digital"),
            ("ses:SendEmail", "*"), ("bedrock:InvokeModel", "*"), ("social-messaging:SendWhatsAppMessage", "*"),
            ("cognito-idp:AdminDeleteUser", STAFF_POOL),
            ("cognito-idp:AdminGetUser", f"arn:aws:cognito-idp:{REGION}:{ACCOUNT}:userpool/us-east-1_other"),
            ("iam:PassRole", SHARED_ROLE), ("iam:CreateAccessKey", f"arn:aws:iam::{ACCOUNT}:user/synthetic"),
            ("sts:AssumeRole", SHARED_ROLE),
            ("sts:AssumeRole", f"arn:aws:iam::{ACCOUNT}:role/wecare-service-api-release-role"),
            ("logs:PutLogEvents", f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/wecare-checkout:log-stream:x")]:
        cases.append((action, res, False, None))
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
    if fn == SERVICE_API:
        return service_api_policy()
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
    if not attached_ok(fn, iam.list_attached_role_policies(RoleName=name)["AttachedPolicies"]):
        raise RuntimeError(f"{name} has unexpected attached managed policies; refusing")
    if set(iam.list_role_policies(RoleName=name)["PolicyNames"]) != {POLICY_NAME}:
        raise RuntimeError(f"{name} has unexpected inline policies; refusing")
    return arn


def simulate(fn: str, arn: str) -> list[str]:
    problems = []
    for st in policy_for(fn)["Statement"]:
        for action, res, ctx in sim_cases(st):
            r = simulate_one(arn, action, res, ctx)
            result = r["EvaluationResults"][0]
            if result["EvalDecision"] != "allowed" or result.get("MissingContextValues"):
                problems.append(f"expected ALLOW {action} on {res}")
    for action, res, *rest in [*MUST_DENY, *MANIFEST[fn].get("must_deny", [])]:
        r = simulate_one(arn, action, res, rest[0] if rest else None)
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
    if inline.get("IsTruncated") or attached.get("IsTruncated") or not attached_ok(fn, attached.get("AttachedPolicies", [])):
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
    if fn == SERVICE_API:
        for action, resource, allowed, context in service_api_cases(doc):
            kwargs = {"ContextEntries": context} if context else {}
            response = iam.simulate_principal_policy(PolicySourceArn=arn, ActionNames=[action],
                                                      ResourceArns=[resource], **kwargs)
            decisions = response.get("EvaluationResults", [])
            if (response.get("IsTruncated") or len(decisions) != 1
                    or decisions[0].get("EvalActionName") != action
                    or decisions[0].get("EvalResourceName") != resource
                    or (allowed and decisions[0].get("MissingContextValues"))  # denies may list the managed signer policy's SourceFunctionArn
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
        if "Condition" in statement:
            for action, resource, ctx in sim_cases(statement):
                response = simulate_one(arn, action, resource, ctx)
                decisions = response.get("EvaluationResults", [])
                if (response.get("IsTruncated") or len(decisions) != 1
                        or decisions[0].get("EvalActionName") != action
                        or decisions[0].get("MissingContextValues")
                        or decisions[0].get("EvalDecision") != "allowed"):
                    return False
            continue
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
    denies = [*MUST_DENY, *MANIFEST[fn].get("must_deny", [])]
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
    for action, resource, *rest in denies:
        response = simulate_one(arn, action, resource, rest[0] if rest else None)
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
    # Conditional precondition: remember the alias revision and refuse to move it if anything else
    # (another session, a deploy) changed `live` while the candidate was being built and probed.
    alias_before = lam.get_alias(FunctionName=fn, Name="live")
    if alias_before["FunctionVersion"] != before["Version"]:
        raise RuntimeError(f"{fn}: alias moved during preparation; refusing")
    wait_role_usable(fn, arn)
    published = lam.publish_version(FunctionName=fn, CodeSha256=before["CodeSha256"],
                                    Description=f"Scoped role {role_name(fn)}; code unchanged")
    version = published["Version"]
    lam.get_waiter("published_version_active").wait(FunctionName=fn, Qualifier=version)
    if published["CodeSha256"] != before["CodeSha256"] or published["Role"] != arn:
        raise RuntimeError(f"{fn}: published version {version} does not match code/role")
    spec = MANIFEST[fn]
    probe = lam.invoke(FunctionName=fn, Qualifier=version, Payload=json.dumps(spec["probe"]).encode())
    raw = probe["Payload"].read() or b"{}"
    body = json.loads(raw)
    expect = spec.get("probe_expect", (401, 403))
    if probe.get("FunctionError") or not isinstance(body, dict) or (
            expect is not None and body.get("statusCode") not in expect):
        raise RuntimeError(f"{fn} v{version} probe failed: {probe.get('FunctionError')} {str(body)[:200]}")
    if b"AccessDenied" in raw or b"not authorized" in raw:
        raise RuntimeError(f"{fn} v{version} probe hit an authorisation error")
    smokes = spec.get("smoke") or []
    for smoke in ([smokes] if isinstance(smokes, dict) else smokes):
        # Harmless positive checks on the candidate version, before `live` moves. Each event must
        # be read-only or rejected before any write/send; the manifest comment says why.
        out = lam.invoke(FunctionName=fn, Qualifier=version, Payload=json.dumps(smoke["event"]).encode())
        out_raw = out["Payload"].read() or b"{}"
        out_body = json.loads(out_raw)
        if (out.get("FunctionError") or not isinstance(out_body, dict)
                or not smoke_ok(smoke, out_body)
                or b"AccessDenied" in out_raw or b"not authorized" in out_raw):
            raise RuntimeError(f"{fn} v{version} smoke failed: {out.get('FunctionError')} {str(out_body)[:120]}")
        print(f"  smoke ok: {smoke.get('body_key') or 'status'} "
              f"{out_body.get(smoke['body_key']) if 'body_key' in smoke else out_body.get('statusCode')}")
    lam.update_alias(FunctionName=fn, Name="live", FunctionVersion=version,
                     RevisionId=alias_before["RevisionId"])
    after = live(fn)
    assert after["Version"] == version and after["Role"] == arn and after["CodeSha256"] == before["CodeSha256"]
    print(f"  {fn}: live v{before['Version']} -> v{version}, role {role_name(fn)}, "
          f"code {before['CodeSha256'][:12]} unchanged, probe {body.get('statusCode') if isinstance(body, dict) else body}")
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
              f" ({sum(len(s['Action']) for s in policy_for(fn)['Statement'])} allow, "
              f"{len(MUST_DENY) + len(MANIFEST[fn].get('must_deny', []))} deny)")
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
