"""Read-only F003 S3/IAM release planner. Never applies live changes.

Run with the production AWS profile only after the scanner stack is reviewed.
Print proposed additive statements and a hash of the current bucket policy;
do not overwrite the shared bucket policy or install grants automatically.
"""
import argparse
import hashlib
import json

import boto3

BUCKET = "wecare-digital-get"
ACCOUNT = "775261844268"
REGION = "us-east-1"
STAGING = f"arn:aws:s3:::{BUCKET}/secure/u/service-requests/drop-docs/*"
FINAL = f"arn:aws:s3:::{BUCKET}/secure/d/public/drop-docs/*"
SCANNER = f"arn:aws:iam::{ACCOUNT}:role/wecare-f003-malware-scanner"
DOCS = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-DocumentTable"


def guard_statements():
    def deny(sid, actions, condition):
        return {"Sid": sid, "Effect": "Deny", "Principal": "*",
                "Action": actions, "Resource": STAGING, "Condition": condition}
    except_scanner = {"ArnNotEquals": {"aws:PrincipalArn": SCANNER}}
    return [
        deny("F003DenyUnconditionalStagingWrite", "s3:PutObject",
             {"StringNotEquals": {"s3:if-none-match": "*"},
              "Bool": {"s3:ObjectCreationOperation": "true"}}),
        deny("F003OnlyScannerCanTagStaging",
             ["s3:PutObjectTagging", "s3:PutObjectVersionTagging",
              "s3:DeleteObjectTagging", "s3:DeleteObjectVersionTagging"], except_scanner),
        deny("F003NoForgedScanTagOnUpload", "s3:PutObject",
             {**except_scanner, "ForAnyValue:StringEquals":
                 {"s3:RequestObjectTagKeys": "GuardDutyMalwareScanStatus"}}),
        deny("F003NoUnscannedStagingRead", ["s3:GetObject", "s3:GetObjectVersion"],
             {**except_scanner, "StringNotEquals":
                 {"s3:ExistingObjectTag/GuardDutyMalwareScanStatus": "NO_THREATS_FOUND"}}),
    ]


def merge_policy(current):
    """Preserve all existing non-F003 statements; refuse conflicting owned SIDs."""
    existing = current.get("Statement", [])
    if not isinstance(existing, list):
        raise ValueError("Unexpected bucket policy")
    guards = guard_statements()
    wanted = {s["Sid"]: s for s in guards}
    for statement in existing:
        if statement.get("Sid") in wanted and statement != wanted[statement["Sid"]]:
            raise ValueError("Conflicting F003 bucket-policy statement")
    seen = {s.get("Sid") for s in existing}
    return {**current, "Statement": existing + [s for s in guards if s["Sid"] not in seen]}


def proposed_grants(plan_arn):
    # Separate policies, no broad s3:* or table wildcard. No delete permission.
    return {
        "checkout": [
            {"Effect": "Allow", "Action": ["dynamodb:GetItem"], "Resource": DOCS},
            {"Effect": "Allow", "Action": ["s3:PutObject", "s3:GetObject",
                                          "s3:GetObjectVersion", "s3:GetObjectVersionTagging"],
             "Resource": STAGING},
            {"Effect": "Allow", "Action": ["guardduty:GetMalwareProtectionPlan"], "Resource": plan_arn},
        ],
        "serviceApi": [
            {"Effect": "Allow", "Action": ["s3:GetObjectVersion"], "Resource": FINAL},
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan-arn", required=True)
    args = parser.parse_args()
    expected = f"arn:aws:guardduty:{REGION}:{ACCOUNT}:malware-protection-plan/"
    if not args.plan_arn.startswith(expected) or not args.plan_arn[len(expected):].isalnum():
        raise SystemExit("Expected exact account/region GuardDuty protection plan ARN")
    session = boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"] != ACCOUNT:
        raise SystemExit("Refusing nonproduction account")
    s3 = session.client("s3")
    policy = json.loads(s3.get_bucket_policy(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT)["Policy"])
    if s3.get_bucket_versioning(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT).get("Status") != "Enabled":
        raise SystemExit("Versioning must be enabled")
    blocks = s3.get_public_access_block(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT)["PublicAccessBlockConfiguration"]
    if not all(blocks.get(k) is True for k in ("BlockPublicAcls", "IgnorePublicAcls",
                                               "BlockPublicPolicy", "RestrictPublicBuckets")):
        raise SystemExit("Public access must be fully blocked")
    canonical = json.dumps(policy, sort_keys=True, separators=(",", ":")).encode()
    print(json.dumps({"mode": "READ_ONLY", "currentPolicySha256": hashlib.sha256(canonical).hexdigest(),
                      "additiveBucketPolicy": merge_policy(policy), "proposedGrants": proposed_grants(args.plan_arn)},
                     indent=2))


if __name__ == "__main__":
    main()
