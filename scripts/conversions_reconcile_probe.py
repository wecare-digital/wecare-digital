#!/usr/bin/env python3
"""Operator probe for ph_conversions. Read-only against Razorpay and DynamoDB; prints counts and statuses only.

  AWS_PROFILE=wecare-admin AWS_DEFAULT_REGION=us-east-1 python scripts/conversions_reconcile_probe.py [--hours 24]
      [--meta-test-event-code TESTxxxx]

* Runs the dry-run reconciliation in-process over the last N hours of captured payments.
* Meta: pass --meta-test-event-code ONLY with the active code shown in Events Manager > Test Events. An inactive code is
  received like a normal event.
* Reports which credentials exist (names only) and, with --meta-test-event-code, sends ONE clearly synthetic
  event (id `dryrun:...`, hashed placeholder identifiers, Meta `test_event_code`) to prove the Meta endpoint and token.
  Nothing is sent to any platform without a validate-only/test flag. No real customer data is ever posted.
"""
import argparse
import json
import os
import sys
import time
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for sub in ("amplify/functions/shared", "amplify/functions/integrations/platform-hub"):
    sys.path.insert(0, os.path.join(ROOT, sub))

import ph_conversions as pc  # noqa: E402
import ph_core as core  # noqa: E402
import ph_hub  # noqa: E402
import ph_razorpay as rz  # noqa: E402

PAYMENT_ATTEMPTS = os.environ.get("PAYMENT_ATTEMPTS_TABLE", "stack-wecare-digital-PaymentAttemptsTable")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hours", type=int, default=24)
    ap.add_argument("--meta-test-event-code", default="")
    ap.add_argument("--meta-dataset-id", default=os.environ.get("META_CAPI_DATASET_ID", ""))
    args = ap.parse_args()
    import boto3
    secrets = ph_hub.SecretCache()
    http = core.Http()
    table = boto3.resource("dynamodb").Table(PAYMENT_ATTEMPTS)
    adapter = rz.RazorpayAdapter(lambda: secrets.get("wecare/razorpay/api") or {}, http)
    rec = pc.Reconciler(adapter, pc.DynamoAttemptStore(table), pc.MemoryLedger(), http,
                        openai_key_fn=lambda: (secrets.get("wecare/openai-conversions-api") or {}).get("api_key", ""),
                        meta_secret_fn=lambda: secrets.get("wecare/meta-system-user-token") or {},
                        ga4_secret_fn=lambda: (secrets.get(os.environ["GA4_MP_SECRET"]) or {}) if os.environ.get("GA4_MP_SECRET") else {},
                        meta_dataset_id=args.meta_dataset_id)
    now = int(time.time())
    out = rec.reconcile(now - args.hours * 3600, now)
    print(json.dumps({"summary": out["summary"],
                      "perPaymentDecisions": [{"paymentRef": r["paymentRef"], "join": r["join"], "consent": r["consent"],
                                               "platforms": {p: v["decision"] for p, v in r.get("platforms", {}).items()}}
                                              for r in out["payments"]]}, indent=1))
    if args.meta_test_event_code:
        meta = secrets.get("wecare/meta-system-user-token") or {}
        rec2 = pc.Reconciler(adapter, None, None, http, meta_secret_fn=lambda: meta, meta_dataset_id=args.meta_dataset_id)
        synthetic = {"event_name": "Purchase", "event_time": now, "event_id": "dryrun:" + uuid.uuid4().hex[:12],
                     "action_source": "system_generated",
                     "user_data": {"em": [pc.sha256_hex("dryrun-placeholder@example.invalid")]},
                     "custom_data": {"currency": "INR", "value": 1.0, "order_id": "dryrun"}}
        print(json.dumps({"metaTestEvent": rec2._meta_test(synthetic, args.meta_test_event_code),
                          "localValidation": pc.validate_meta(synthetic)}, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
