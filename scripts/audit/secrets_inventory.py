#!/usr/bin/env python3
"""Secrets Manager inventory: metadata and JSON key NAMES only. Values are never printed or saved."""
import json
from audit_common import *

def main():
    a = parser(__doc__).parse_args()
    sm = client(session(a.profile), "secretsmanager")
    rows = []
    for s in paginate(sm, "list_secrets", "SecretList", IncludePlannedDeletion=False):
        row = {k: (str(s[k]) if k in s else None) for k in
               ("Name", "LastChangedDate", "LastAccessedDate", "KmsKeyId", "RotationEnabled", "PrimaryRegion", "OwningService")}
        row["RotationEnabled"] = bool(s.get("RotationEnabled"))
        row["KmsKeyId"] = s.get("KmsKeyId") or "aws/secretsmanager (default)"
        row["Tags"] = {t["Key"]: t["Value"] for t in s.get("Tags", [])}
        try:  # value is parsed in-process; only structure is kept
            v = sm.get_secret_value(SecretId=s["ARN"])["SecretString"]
            try:
                j = json.loads(v)
                if isinstance(j, dict):
                    row["Shape"] = "json"
                    row["Keys"] = sorted(j)
                    row["EmptyKeys"] = sorted(k for k, x in j.items() if x in ("", None))
                else:
                    row["Shape"] = "json-non-object"
            except ValueError:
                row["Shape"] = "raw-string" + (" (empty)" if not v.strip() else "")
        except Exception as e:
            row["Shape"] = "unreadable: " + type(e).__name__
        rows.append(row)
    rows.sort(key=lambda r: r["Name"])
    names = {r["Name"] for r in rows}
    out = {"date": today(), "count": len(rows), "secrets": rows,
           "openai_conversions_api_exists": "wecare/openai-conversions-api" in names}
    save(a.out, "secrets.json", out)
    print("secrets:", len(rows), "| wecare/openai-conversions-api exists:", out["openai_conversions_api_exists"])
    for r in rows:
        print(" ", r["Name"], r["Shape"], "rot=%s" % r["RotationEnabled"], "keys=%s" % ",".join(r.get("Keys", [])))

main()
