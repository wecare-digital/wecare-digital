"""Read-only native F003 publication and dedicated download-signer plan.

No changes to legacy flow/manual folders; no delete or lifecycle mutation.
Apply only after inspecting the live policy hash and release acceptance.
"""
import hashlib
import json
import boto3
from plan_f003_upload_security import ACCOUNT, REGION, BUCKET, FINAL, DOCS, SERVICE, merge_policy

COMMERCE = f"arn:aws:iam::{ACCOUNT}:role/wecare-commerce-role"
SHARED = f"arn:aws:iam::{ACCOUNT}:role/wecare-digital-lambda-role"
SIGNER = f"arn:aws:iam::{ACCOUNT}:role/wecare-f003-staff-download-signer"
NATIVE = [FINAL[:-1] + prefix + "/????-??-??/??-??-??Z/" + "?" * 32 + ext
          for prefix in ("WD-ORD-????????", "????????????") for ext in (".pdf", ".jpg", ".jpeg", ".png")]


def policy(statements):
    return {"Version": "2012-10-17", "Statement": statements}


def guards():
    def deny(sid, actions, condition=None):
        row = {"Sid": sid, "Effect": "Deny", "Principal": "*", "Action": actions, "Resource": NATIVE}
        if condition:
            row["Condition"] = condition
        return row
    return [
        deny("F003FinalOnlyCommerceWrites", ["s3:PutObject", "s3:PutObjectTagging", "s3:PutObjectVersionTagging",
                                             "s3:DeleteObjectTagging", "s3:DeleteObjectVersionTagging"],
             {"ArnNotEquals": {"aws:PrincipalArn": COMMERCE}}),
        deny("F003FinalImmutableConditionalPut", "s3:PutObject",
             {"StringNotEquals": {"s3:if-none-match": "*"}, "Bool": {"s3:ObjectCreationOperation": "true"}}),
        deny("F003FinalNoDeletion", ["s3:DeleteObject", "s3:DeleteObjectVersion"]),
        deny("F003FinalNoSharedRoleRead", ["s3:GetObject", "s3:GetObjectVersion"],
             {"ArnNotEquals": {"aws:PrincipalArn": [COMMERCE, SIGNER]}}),
        deny("F003SignerNoLatestRead", "s3:GetObject",
             {"ArnEquals": {"aws:PrincipalArn": SIGNER}}),
    ]


def publication_policy():
    return policy([
        {"Sid": "F003AtomicDocumentPublication", "Effect": "Allow",
         "Action": ["dynamodb:PutItem"], "Resource": DOCS},
        {"Sid": "F003ImmutableFinalObjects", "Effect": "Allow",
         "Action": ["s3:PutObject", "s3:GetObject", "s3:GetObjectVersion"], "Resource": NATIVE},
    ])


def signer_trust():
    # Account principal requires a matching identity grant. Restrict to the
    # existing Service API role; its identity policy further constrains the
    # calling Lambda function. No broad shared role S3 permission.
    return policy([{"Effect": "Allow", "Principal": {"AWS": f"arn:aws:iam::{ACCOUNT}:root"},
                    "Action": "sts:AssumeRole", "Condition": {"ArnEquals": {"aws:PrincipalArn": SHARED}}}])


def signer_policy():
    return policy([{"Sid": "F003NativeVersionOnly", "Effect": "Allow",
                    "Action": ["s3:GetObjectVersion"], "Resource": NATIVE}])


def assume_policy():
    return policy([
        {"Sid": "F003OnlyServiceApiCanAssume", "Effect": "Deny", "Action": "sts:AssumeRole", "Resource": SIGNER,
         "Condition": {"ArnNotEquals": {"lambda:SourceFunctionArn": SERVICE}}},
        {"Sid": "F003ServiceApiCanAssume", "Effect": "Allow", "Action": "sts:AssumeRole", "Resource": SIGNER,
         "Condition": {"ArnEquals": {"lambda:SourceFunctionArn": SERVICE}}},
    ])


def candidate(current):
    old = merge_policy(current)
    wanted = {row["Sid"]: row for row in guards()}
    for row in old["Statement"]:
        if row.get("Sid") in wanted and wanted[row["Sid"]] != row:
            raise ValueError("Conflicting native final policy")
    existing = {row.get("Sid") for row in old["Statement"]}
    return {**old, "Statement": old["Statement"] + [row for row in guards() if row["Sid"] not in existing]}


def main():
    session = boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"] != ACCOUNT:
        raise SystemExit("Wrong account")
    s3 = session.client("s3")
    current = json.loads(s3.get_bucket_policy(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT)["Policy"])
    if s3.get_bucket_versioning(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT).get("Status") != "Enabled":
        raise SystemExit("Versioning required")
    if not all(s3.get_public_access_block(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT)["PublicAccessBlockConfiguration"].values()):
        raise SystemExit("Public access must be blocked")
    print(json.dumps({"mode": "READ_ONLY", "currentHash": hashlib.sha256(json.dumps(
        current, sort_keys=True, separators=(",", ":")).encode()).hexdigest(),
        "bucketPolicy": candidate(current), "commercePublicationPolicy": publication_policy(),
        "signerTrust": signer_trust(), "signerPolicy": signer_policy(),
        "sharedRoleAssumePolicy": assume_policy()}, indent=2))


if __name__ == "__main__":
    main()
