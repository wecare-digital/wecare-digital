#!/usr/bin/env python3
"""Check canonical short-link delivery and missing-code fallback only.

A configured test code may increment its normal click counter. Supply an
explicit test code and its expected destination; no writes are performed by
this script itself, and redirects are not followed.
"""
import argparse
import urllib.error
import urllib.request
from urllib.parse import urlsplit
from uuid import uuid4

SITE = "https://wecare.digital"
FALLBACK = SITE + "/"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def probe(code):
    request = urllib.request.Request(SITE + "/r/" + code)
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as response:
            return response.status, response.headers.get("Location")
    except urllib.error.HTTPError as error:
        return error.code, error.headers.get("Location")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--code", required=True, help="Explicitly selected configured test code")
    parser.add_argument("--expected", required=True, help="Exact configured HTTPS destination")
    args = parser.parse_args()
    if not args.code or any(c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-" for c in args.code):
        parser.error("Invalid short code")
    target = urlsplit(args.expected)
    if target.scheme != "https" or not target.netloc:
        parser.error("Expected an absolute HTTPS destination")
    status, location = probe(args.code)
    missing_status, missing_location = probe("qa-missing-" + uuid4().hex)
    active_ok = status in (301, 302, 307, 308) and location == args.expected
    missing_ok = missing_status in (301, 302) and missing_location == FALLBACK
    print(f"Configured short-link redirect: {'PASS' if active_ok else 'FAIL'} (HTTP {status})")
    print(f"Unknown short-link Home fallback: {'PASS' if missing_ok else 'FAIL'} (HTTP {missing_status})")
    return 0 if active_ok and missing_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
