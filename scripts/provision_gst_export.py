#!/usr/bin/env python3
"""Render the source-controlled GST export stack; apply only with explicit --apply.
This stack owns its Lambda code; do not add it to deploy_all_lambdas.py.
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STACK = "wecare-gst-export"

def template_body():
    template = json.loads((ROOT / "infra/gst-export.json").read_text())
    source = (ROOT / "amplify/functions/payments/gst-export/handler.py").read_text()
    compile(source, "gst-export/handler.py", "exec")
    template["Resources"]["Function"]["Properties"]["Code"]["ZipFile"] = source
    result = json.dumps(template)
    if len(result.encode()) > 51200:
        raise ValueError("Template exceeds inline CloudFormation limit")
    return result

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--region", default="us-east-1")
    parser.add_argument("--api-id", required=True)
    parser.add_argument("--authorizer-id", required=True)
    parser.add_argument("--seller-gstin", required=True)
    parser.add_argument("--table-prefix", default="stack-wecare-digital")
    args = parser.parse_args()
    body = template_body()
    if not args.apply:
        print(body)
        return
    import boto3
    from botocore.exceptions import ClientError
    cf = boto3.client("cloudformation", region_name=args.region)
    cf.validate_template(TemplateBody=body)
    params = [{"ParameterKey": k, "ParameterValue": v} for k, v in {
        "ApiId": args.api_id, "AuthorizerId": args.authorizer_id,
        "SellerGstin": args.seller_gstin, "TablePrefix": args.table_prefix,
    }.items()]
    common = dict(StackName=STACK, TemplateBody=body, Parameters=params, Capabilities=["CAPABILITY_IAM"])
    try:
        cf.describe_stacks(StackName=STACK)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ValidationError" or "does not exist" not in str(exc):
            raise
        cf.create_stack(**common, EnableTerminationProtection=True)
        cf.get_waiter("stack_create_complete").wait(StackName=STACK)
    else:
        try:
            cf.update_stack(**common)
        except ClientError as exc:
            if "No updates are to be performed" in str(exc):
                return
            raise
        cf.get_waiter("stack_update_complete").wait(StackName=STACK)

if __name__ == "__main__":
    main()
