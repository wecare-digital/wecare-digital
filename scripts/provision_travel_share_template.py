#!/usr/bin/env python3
"""Submit the WhatsApp template used by "Send these results to WhatsApp" on /elsewhere/flight.

Text, variables, samples and the button come verbatim from docs/design/travel-whatsapp-share-build.md
("Owner steps", step 1), and match what amplify/functions/core/travel-share/handler.py sends:
four body variables (route, dates, travellers, cabin) and one URL button with one variable (the
search token). UTILITY, language en, no header, sent from WABA1.

It goes through wecare-whatsapp-template-management:live (POST /templates), exactly like
scripts/provision_order_status_template.py, so Meta credentials stay inside that Lambda and are
never read here. Approval is Meta's: this submits and reports status; it does not wait.

    python scripts/provision_travel_share_template.py --dry-run   # local validation, no AWS call
    python scripts/provision_travel_share_template.py             # submit (skips if the name exists)
    python scripts/provision_travel_share_template.py --verify    # APPROVED / UTILITY / en ?
"""
from __future__ import annotations
import argparse
import json
import os
import sys

REGION = "us-east-1"
WABA_ID = "2094615664435155"
TEMPLATES_FUNCTION = "wecare-whatsapp-template-management:live"
TEMPLATE_NAME = "wecare_flight_search_summary_v1"
LANGUAGE = "en"

BODY = (
    "Hello. Here is the flight search you asked us to send from WECARE.DIGITAL.\n"
    "Route: {{1}}\n"
    "Dates: {{2}}\n"
    "Travellers: {{3}}\n"
    "Cabin: {{4}}\n"
    "Open the search to see current fares. Fares change and are not included here."
)
BODY_SAMPLES = ["DEL to BOM", "28 Jan 2027, return 4 Feb 2027", "2 adults, 1 child", "Economy"]
BUTTON_URL = "https://wecare.digital/elsewhere/flight/?s={{1}}"
BUTTON_SAMPLE = "r~DEL-BOM-20270128_BOM-DEL-20270204~2.1.0.0~E"


def definition() -> dict:
    return {
        "name": TEMPLATE_NAME,
        "language": LANGUAGE,
        "category": "UTILITY",
        "components": [
            {"type": "BODY", "text": BODY, "example": {"body_text": [BODY_SAMPLES]}},
            {"type": "BUTTONS", "buttons": [
                {"type": "URL", "text": "View search", "url": BUTTON_URL, "example": [BUTTON_URL.replace("{{1}}", BUTTON_SAMPLE)]},
            ]},
        ],
    }


def validate_locally() -> dict:
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "amplify", "functions", "shared"))
    from lambda_utils import template_validation as tv  # same check the Lambda runs before Meta
    return tv.validate_template(definition())


def _invoke(payload: dict) -> tuple[int, dict]:
    import boto3
    response = boto3.client("lambda", region_name=REGION).invoke(
        FunctionName=TEMPLATES_FUNCTION, InvocationType="RequestResponse", Payload=json.dumps(payload).encode())
    raw = response["Payload"].read()
    result = json.loads(raw.decode()) if raw else {}
    if response.get("FunctionError"):
        return 500, {"error": "invoked function raised"}
    body = result.get("body")
    if isinstance(body, str):
        try:
            body = json.loads(body)
        except json.JSONDecodeError:
            body = {}
    return int(result.get("statusCode") or 0), (body if isinstance(body, dict) else {})


def existing() -> dict | None:
    status, body = _invoke({"requestContext": {"http": {"method": "GET", "path": "/templates"}}, "rawPath": "/templates",
                            "queryStringParameters": {"wabaId": WABA_ID, "name": TEMPLATE_NAME}})
    if status >= 300:
        raise SystemExit(f"ABORT could not list templates: HTTP {status}")
    rows = body.get("templates") or body.get("data") or []
    for row in rows if isinstance(rows, list) else []:
        if isinstance(row, dict) and (row.get("templateName") or row.get("name")) == TEMPLATE_NAME:
            return row
    return None


def _field(row: dict, *names: str) -> str:
    for n in names:
        if row.get(n):
            return str(row[n])
    return ""


def verify() -> int:
    row = existing()
    if not row:
        print(f"FAIL {TEMPLATE_NAME} not found in WABA {WABA_ID}")
        return 1
    checks = {
        "status == APPROVED": _field(row, "templateStatus", "status").upper() == "APPROVED",
        "category == UTILITY": _field(row, "category").upper() == "UTILITY",
        f"language == {LANGUAGE}": _field(row, "language", "templateLanguage") == LANGUAGE,
    }
    for label, ok in checks.items():
        print(f"{'PASS' if ok else 'FAIL'} {label}")
    if all(checks.values()):
        print(f"\nready: TRAVEL_SHARE_TEMPLATE={TEMPLATE_NAME} python scripts/deploy_travel_share.py --enable")
        return 0
    print(f"\n{TEMPLATE_NAME} is {_field(row, 'templateStatus', 'status') or '?'}; re-run --verify later.")
    return 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args(argv)
    result = validate_locally()
    if not result.get("ok"):
        print("ABORT local validation failed: " + "; ".join(result.get("errors", [])))
        return 1
    if args.dry_run:
        print(json.dumps(definition(), indent=2))
        print("local validation: ok" + (f" (warnings: {result['warnings']})" if result.get("warnings") else ""))
        print("dry run: nothing submitted")
        return 0
    if args.verify:
        return verify()
    found = existing()
    if found:
        print(f"{TEMPLATE_NAME} already exists, status={_field(found, 'templateStatus', 'status')}; nothing submitted")
        return 0
    status, body = _invoke({"requestContext": {"http": {"method": "POST", "path": "/templates"}}, "rawPath": "/templates",
                            "queryStringParameters": {"wabaId": WABA_ID},
                            "body": json.dumps({"templateDefinition": definition()})})
    if status >= 300:
        print(f"ABORT submission failed HTTP {status}: {body.get('error') or body.get('message') or ''}"[:400])
        return 1
    print(f"submitted {TEMPLATE_NAME}: id={body.get('metaTemplateId')} status={body.get('templateStatus')} category={body.get('category')}")
    for w in body.get("warnings") or []:
        print(f"warning: {w}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
