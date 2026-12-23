#!/usr/bin/env python3
"""Unauthenticated negative probes against https://wecare.digital/api (GET, or POST with an EMPTY body)
for routes that must reject anonymous callers. Never sends credentials. Does not probe
POST /razorpay-abandoned-checkout (known to accept unsigned requests; it writes a dedup row).
Output: <out>/api_probes.json"""
import json, urllib.request, urllib.error
from audit_common import *

BASE = "https://wecare.digital/api"
PROBES = [  # (method, path, accepted statuses)
 ("POST", "/razorpay-webhook", (401, 403)), ("POST", "/whatsapp/inbound", (401, 403)),
 ("POST", "/whatsapp", (401, 403)), ("GET", "/whatsapp", (401, 403)),
 ("POST", "/plivo/answer", (401, 403)), ("POST", "/wa-business/flow-data", (401, 403, 432)),  # 432 = Meta Flows "signature invalid" convention

 ("POST", "/dastavez/legal/ai", (401,)), ("GET", "/integrations/google/mcp", (401, 405)),  # 405: no SSE GET; returns no data

 ("GET", "/contacts", (401, 403)), ("GET", "/messages", (401, 403)), ("GET", "/payments", (401, 403)),
 ("GET", "/crm/leads", (401, 403)), ("GET", "/wa-business/profile", (401, 403)),
 ("GET", "/marketing-ads", (401, 403)), ("GET", "/billing", (401, 403)),
 ("GET", "/secure-files", (401, 403)), ("GET", "/mattercount/v1", (401, 403, 404, 405)),
]

def probe(method, path):
    req = urllib.request.Request(BASE + path, method=method, data=(b"" if method == "POST" else None),
                                 headers={"User-Agent": "wecare-audit-readonly/1"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception as e:
        return type(e).__name__

def main():
    a = parser(__doc__).parse_args()
    rows = []
    for m, p, ok in PROBES:
        s = probe(m, p)
        rows.append({"request": "%s %s" % (m, p), "status": s, "expected": list(ok), "ok": s in ok})
        print(m, p, s, "OK" if s in ok else "UNEXPECTED")
    save(a.out, "api_probes.json", {"date": today(), "probes": rows})

main()
