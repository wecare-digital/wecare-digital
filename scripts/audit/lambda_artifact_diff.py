#!/usr/bin/env python3
"""Compare the live-alias artifact of functions that are NOT in scripts/deploy_all_lambdas.py's map against the
handler committed in this checkout. Downloads the AWS-provided presigned artifact URL for our own function and
compares file contents in memory (handler.py, plus any bundled file that exists in the repo directory).
Read-only. Output: <out>/artifact_diff.json"""
import io, pathlib, urllib.request, zipfile
from audit_common import *

REPO = pathlib.Path(__file__).resolve().parents[2]
MAP = {
    "wecare-razorpay-shipping-info": "amplify/functions/payments/razorpay-shipping-info",
    "wecare-razorpay-abandoned-checkout": "amplify/functions/payments/razorpay-abandoned-checkout",
    "wecare-whatsapp-analytics-export": "amplify/functions/operations/whatsapp-analytics-export",
    "wecare-dastavez-sonnet-Draft-updnGsllz0DD": None,  # no source in this repository
}

def main():
    a = parser(__doc__).parse_args(); lam = client(session(a.profile), "lambda"); out = {}
    for fn, src in MAP.items():
        q = "live" if any(x["Name"] == "live" for x in paginate(lam, "list_aliases", "Aliases", FunctionName=fn)) else None
        kw = {"Qualifier": q} if q else {}
        g = lam.get_function(FunctionName=fn, **kw)
        z = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(g["Code"]["Location"], timeout=60).read()))
        names = sorted(z.namelist())
        row = {"qualifier": q or "$LATEST (no live alias)", "sha": g["Configuration"]["CodeSha256"], "files": len(names), "has_repo_source": bool(src)}
        if src:
            d = REPO / src; res = {}
            for n in names:
                if n.endswith((".py", ".json")) and (d / n).exists():
                    res[n] = "same" if (d / n).read_bytes() == z.read(n) else "DIFFERS"
            row["compared"] = res
            row["verdict"] = "verified identical" if res and all(v == "same" for v in res.values()) else ("differs" if res else "nothing comparable")
        else:
            row["verdict"] = "unverified: no source in repository"
        out[fn] = row
        print(fn, row["verdict"], row.get("compared", ""))
    save(a.out, "artifact_diff.json", {"date": today(), "functions": out})

main()
