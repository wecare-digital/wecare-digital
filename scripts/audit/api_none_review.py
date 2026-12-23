#!/usr/bin/env python3
"""Join live AuthorizationType=NONE routes on the HTTP API with the committed authorization register
(docs/continuity/API-AUTHORIZATION-REGISTER.json) and re-check that every evidence marker still exists in
this checkout. Read-only: no route is ever called. Output: <out>/api_none_review.json
Routes absent from the register are labelled UNREGISTERED (needs a handler read)."""
import json, pathlib, re
from audit_common import *

REPO = pathlib.Path(__file__).resolve().parents[2]
REG = REPO / "docs/continuity/API-AUTHORIZATION-REGISTER.json"

def main():
    a = parser(__doc__).parse_args()
    g = client(session(a.profile), "apigatewayv2")
    integ = {i["IntegrationId"]: i.get("IntegrationUri", "") for i in paginate(g, "get_integrations", "Items", ApiId=API_ID)}
    reg = {r["routeKey"]: r for r in json.load(open(REG))["routes"] if r["api"] == API_ID}
    rows, stale = [], []
    for r in paginate(g, "get_routes", "Items", ApiId=API_ID):
        if r.get("AuthorizationType") not in (None, "NONE"):
            continue
        uri = integ.get(r.get("Target", "").split("/")[-1], "")
        fn = uri.split(":function:")[-1].split("/")[0] if ":function:" in uri else uri
        e = reg.get(r["RouteKey"])
        row = {"route": r["RouteKey"], "function": fn, "register_class": e and e["class"],
               "public_kind": e and e.get("publicKind"), "gap": e and e["gap"],
               "controls": e and e["controls"], "registered": bool(e)}
        if e:
            for ev in e.get("evidence", []):
                f = REPO / ev["file"]
                ok = f.exists() and re.search(ev["marker"], f.read_text(errors="ignore")) is not None
                if not ok:
                    stale.append((r["RouteKey"], ev["file"], ev["marker"]))
        rows.append(row)
    rows.sort(key=lambda x: x["route"])
    save(a.out, "api_none_review.json", {"date": today(), "none_routes": len(rows), "routes": rows, "stale_evidence": stale})
    from collections import Counter
    print("NONE routes:", len(rows), dict(Counter(r["register_class"] or "UNREGISTERED" for r in rows)))
    print("stale evidence markers:", len(stale))
    for s in stale[:10]: print("  stale", s)
    print("unregistered:", [r["route"] for r in rows if not r["registered"]])

main()
