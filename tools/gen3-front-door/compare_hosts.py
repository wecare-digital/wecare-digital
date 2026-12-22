#!/usr/bin/env python3
"""Compare status, redirects and response headers of two hosts for the same paths.

Used to prove the Gen 3 front door (amplify/infra/gen3-front-door.json) behaves like the
classic Amplify app: `compare_hosts.py https://wecare.digital https://gen3.wecare.digital`.
Only GET/HEAD requests, no cookies, no credentials. Exit 1 on any difference.
"""
from __future__ import annotations

import http.client
import re
import sys
import urllib.parse

# Headers that must be identical (lower case). Everything else is ignored.
COMPARED = (
    "content-type", "cache-control", "location", "content-security-policy",
    "content-security-policy-report-only", "x-frame-options", "x-content-type-options",
    "referrer-policy", "permissions-policy", "strict-transport-security",
)
PAGES = (
    "/", "/shop/", "/shop", "/blog/", "/hilos/", "/orders/", "/workspace/", "/checkout/", "/vault/",
    "/contact/", "/privacy/", "/terms/", "/dastavez/", "/atmos/nano-climate/", "/atmos/nano-climate",
    "/nano-climate-globe.html", "/404.html", "/no-such-page/", "/no-such-page", "/x.js",
    "/dastavez/drafting", "/dastavez/drafting/", "/dastavez/legal-reference", "/dastavez/legal-reference/",  # retired: 404
    "/dastavez/legal/drafting/", "/dastavez/legal/case-law/",
    "/fonts/InterVariable-4.1.woff2", "/fonts/MaterialSymbolsRounded-v392-95258bc5.woff2",
    "/robots.txt", "/sitemap.xml", "/manifest.json", "/favicon.ico",
    "/.well-known/apple-app-site-association", "/.well-known/assetlinks.json",
    "/api/nonexistent", "/auth/state", "/auth/step", "/r/zzzz", "/get/", "/get/o/nonexistent.png",
)


def fetch(base: str, path: str, method: str = "GET"):
    u = urllib.parse.urlsplit(base)
    conn = http.client.HTTPSConnection(u.netloc, timeout=30)
    conn.request(method, path, headers={"User-Agent": "wecare-gen3-compare/1", "Accept-Encoding": "identity"})
    r = conn.getresponse()
    body = r.read(3_000_000)
    headers = {k.lower(): v for k, v in r.getheaders()}
    conn.close()
    return r.status, headers, body


def discovered(base: str) -> list[str]:
    status, _, body = fetch(base, "/")
    html = body.decode("utf-8", "replace")
    found = []
    for pattern in (r'/_next/static/[^"\'\s\\)]+\.js', r'/vendor/global-public\.[0-9a-f]+\.css'):
        m = re.search(pattern, html)
        if m:
            found.append(m.group(0))
    return found


def view(status, headers):
    out = {"status": status}
    for h in COMPARED:
        if h in headers:
            out[h] = headers[h]
    return out


def main() -> int:
    a, b = sys.argv[1].rstrip("/"), sys.argv[2].rstrip("/")
    paths = list(PAGES) + discovered(a)
    bad = 0
    for p in paths:
        va = view(*fetch(a, p)[:2])
        vb = view(*fetch(b, p)[:2])
        if va == vb:
            print(f"SAME  {va['status']} {p}")
            continue
        bad += 1
        print(f"DIFF  {p}")
        for k in sorted(set(va) | set(vb)):
            if va.get(k) != vb.get(k):
                print(f"   {k}: {str(va.get(k))[:140]!r} != {str(vb.get(k))[:140]!r}")
    print(f"{len(paths) - bad}/{len(paths)} identical")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
