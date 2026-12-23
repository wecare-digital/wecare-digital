#!/usr/bin/env python3
"""DynamoDB reuse matrix (read-only describe calls only; no Scan/Query/GetItem). Output: <out>/dynamodb.json"""
from audit_common import *

def main():
    p = parser(__doc__); a = p.parse_args()
    ddb = client(session(a.profile), "dynamodb")
    rows = []
    for name in sorted(paginate(ddb, "list_tables", "TableNames")):
        t = ddb.describe_table(TableName=name)["Table"]
        try:
            ttl = ddb.describe_time_to_live(TableName=name)["TimeToLiveDescription"]
            ttl = ttl.get("AttributeName") if ttl.get("TimeToLiveStatus") in ("ENABLED", "ENABLING") else None
        except Exception: ttl = "?"
        try:
            pitr = ddb.describe_continuous_backups(TableName=name)["ContinuousBackupsDescription"]["PointInTimeRecoveryDescription"]["PointInTimeRecoveryStatus"]
        except Exception: pitr = "?"
        sse = t.get("SSEDescription", {})
        rows.append({"name": name,
            "keys": [("%s:%s" % (k["AttributeName"], k["KeyType"])) for k in t["KeySchema"]],
            "gsi": [g["IndexName"] for g in t.get("GlobalSecondaryIndexes", [])],
            "lsi": [g["IndexName"] for g in t.get("LocalSecondaryIndexes", [])],
            "ttl": ttl, "pitr": pitr,
            "sse": (sse.get("SSEType") or "default-owned-key") if sse.get("Status") in ("ENABLED", "ENABLING") else "default-owned-key",
            "kms": sse.get("KMSMasterKeyArn", "").split("/")[-1] or None,
            "deletion_protection": t.get("DeletionProtectionEnabled", False),
            "items": t.get("ItemCount"), "size_bytes": t.get("TableSizeBytes"),
            "billing": t.get("BillingModeSummary", {}).get("BillingMode", "PROVISIONED"),
            "stream": bool(t.get("StreamSpecification", {}).get("StreamEnabled"))})
    save(a.out, "dynamodb.json", {"date": today(), "tables": rows})
    print("tables:", len(rows))
    for r in rows:
        print(r["name"].replace("stack-wecare-digital-", "S:"), r["keys"], "gsi=%d" % len(r["gsi"]), "ttl=%s" % r["ttl"], "pitr=%s" % r["pitr"], "dp=%s" % r["deletion_protection"], r["items"], r["sse"])

main()
