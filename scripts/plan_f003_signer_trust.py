"""Offline review only. Compare a fresh GetRole response to the reviewed baseline.
No AWS client, policy application or execution-role provisioning.
"""
import copy
import json
import sys

PREFIX = "arn:aws:iam::775261844268:"
OLD = PREFIX + "role/wecare-digital-lambda-role"
NEW = PREFIX + "role/wecare-service-api-scoped-role"
SIGNER = PREFIX + "role/wecare-f003-staff-download-signer"
BASE = {"Version": "2012-10-17", "Statement": [{
    "Effect": "Allow", "Principal": {"AWS": PREFIX + "root"},
    "Action": "sts:AssumeRole",
    "Condition": {"ArnEquals": {"aws:PrincipalArn": OLD}},
}]}


def proposal(response):
    role = response["Role"]
    if role["Arn"] != SIGNER or role["AssumeRolePolicyDocument"] != BASE:
        raise ValueError("Unexpected signer or trust drift. Stop for review.")
    candidate = copy.deepcopy(BASE)
    candidate["Statement"][0]["Condition"]["ArnEquals"]["aws:PrincipalArn"] = [OLD, NEW]
    return {"reviewOnly": True, "proposedTrust": candidate, "rollbackTrust": BASE}


if __name__ == "__main__":
    print(json.dumps(proposal(json.load(sys.stdin)), indent=2))
