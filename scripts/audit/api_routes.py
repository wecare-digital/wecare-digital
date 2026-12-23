#!/usr/bin/env python3
"""API Gateway HTTP API routes (read-only). Lists routes by AuthorizationType and their target function.
Output: <out>/api_routes.json"""
from audit_common import *

def main():
    a = parser(__doc__).parse_args()
    g = client(session(a.profile), "apigatewayv2")
    integ = {i["IntegrationId"]: i.get("IntegrationUri", "") for i in paginate(g, "get_integrations", "Items", ApiId=API_ID)}
    rows = []
    for r in paginate(g, "get_routes", "Items", ApiId=API_ID):
        uri = integ.get(r.get("Target", "").split("/")[-1], "")
        fn = uri.split(":function:")[-1].split("/")[0] if ":function:" in uri else (uri[:60] or None)
        rows.append({"route": r["RouteKey"], "auth": r.get("AuthorizationType"),
                     "authorizer": r.get("AuthorizerId"), "function": fn})
    rows.sort(key=lambda x: x["route"])
    save(a.out, "api_routes.json", {"date": today(), "api": API_ID, "total": len(rows), "routes": rows})
    from collections import Counter
    print("total", len(rows), dict(Counter(r["auth"] for r in rows)))
    for r in rows:
        if r["auth"] in (None, "NONE"):
            print(r["route"], "->", r["function"])

main()
