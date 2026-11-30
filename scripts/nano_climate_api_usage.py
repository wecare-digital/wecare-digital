#!/usr/bin/env python3
"""Read existing Google API request counters, not billable SKU usage.

Run in authenticated Cloud Shell: python3 scripts/nano_climate_api_usage.py
No Weather, Air Quality, Gemini, BigQuery query or provisioning calls.
Monitoring itself is an API call; coverage and reporting latency vary.
"""
import argparse
import collections
import datetime as dt
import json
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

SERVICES = (
    "weather.googleapis.com", "airquality.googleapis.com",
    "places.googleapis.com", "places-backend.googleapis.com",
    "maps-backend.googleapis.com", "geocoding-backend.googleapis.com",
    "timezone-backend.googleapis.com", "generativelanguage.googleapis.com",
    "routes.googleapis.com", "run.googleapis.com",
)


def summarize(series, totals):
    for row in series:
        resource = row.get("resource", {}).get("labels", {})
        metric = row.get("metric", {}).get("labels", {})
        key = (resource.get("service", "unknown"),
               resource.get("method", "unknown"),
               metric.get("response_code", "unknown"))
        totals[key] += sum(int(p["value"]["int64Value"])
                           for p in row.get("points", []))


def collect(project, start, end, token):
    query = {
        "filter": (
            'metric.type="serviceruntime.googleapis.com/api/request_count" '
            'AND resource.type="consumed_api" '
            f'AND resource.labels.project_id="{project}"'
        ),
        "interval.startTime": start.astimezone(dt.timezone.utc).isoformat(),
        "interval.endTime": end.astimezone(dt.timezone.utc).isoformat(),
        "aggregation.alignmentPeriod": "3600s",
        "aggregation.perSeriesAligner": "ALIGN_SUM",
        "aggregation.crossSeriesReducer": "REDUCE_SUM",
        "aggregation.groupByFields": [
            "resource.labels.service", "resource.labels.method",
            "metric.labels.response_code",
        ],
        "view": "FULL",
    }
    totals = collections.Counter()
    while True:
        url = (f"https://monitoring.googleapis.com/v3/projects/{project}/timeSeries?"
               + urllib.parse.urlencode(query, doseq=True))
        req = urllib.request.Request(url, headers={
            "Authorization": f"Bearer {token}",
            "x-goog-user-project": project,
        })
        try:
            with urllib.request.urlopen(req, timeout=60) as response:
                data = json.load(response)
        except urllib.error.HTTPError as exc:
            raise SystemExit(f"Monitoring request failed: HTTP {exc.code}; check project and monitoring.timeSeries.list access.") from None
        summarize(data.get("timeSeries", []), totals)
        if not data.get("nextPageToken"):
            return totals
        query["pageToken"] = data["nextPageToken"]


def report(totals, start, end, project):
    print(f"Project: {project}; {start.isoformat()} to {end.isoformat()}")
    print("Recorded completed requests (not billable events; missing metrics are not zero).")
    for service in SERVICES:
        rows = [(method, code, count) for (name, method, code), count in totals.items()
                if name == service]
        if not rows:
            print(f"{service}: no matching metrics")
            continue
        success = sum(n for _, code, n in rows if code.startswith("2"))
        failures = sum(n for _, code, n in rows if code.startswith(("4", "5")))
        print(f"{service}: total={sum(n for _, _, n in rows)} 2xx={success} 4xx/5xx={failures}")
        for method, code, n in sorted(rows):
            print(f"  {method} | HTTP {code} | {n}")
    print("Use Billing Reports grouped by SKU across the billing account for actual charges/free eligibility.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default="wecaredigitalbw")
    parser.add_argument("--days", type=int, help="Optional rolling lookback (1-31 days); default month-to-date Pacific time")
    parser.add_argument("--self-test", action="store_true", help="Offline aggregation check; no credentials needed")
    args = parser.parse_args()
    if args.self_test:
        totals = collections.Counter()
        summarize([
            {"resource": {"labels": {"service": SERVICES[0], "method": "current"}},
             "metric": {"labels": {"response_code": "429"}},
             "points": [{"value": {"int64Value": "2"}}, {"value": {"int64Value": "3"}}]},
            {"resource": {"labels": {"service": SERVICES[0], "method": "current"}},
             "metric": {"labels": {"response_code": "200"}},
             "points": [{"value": {"int64Value": "10"}}]},
        ], totals)
        assert totals[(SERVICES[0], "current", "429")] == 5
        assert totals[(SERVICES[0], "current", "200")] == 10
        print("Offline request aggregation check passed.")
        return
    if args.days is not None and not 1 <= args.days <= 31:
        parser.error("--days must be in 1-31")
    if not args.project or any(c not in "abcdefghijklmnopqrstuvwxyz0123456789-" for c in args.project):
        parser.error("expected a Google Cloud project ID")
    end = dt.datetime.now(ZoneInfo("America/Los_Angeles"))
    start = (end - dt.timedelta(days=args.days) if args.days is not None
             else end.replace(day=1, hour=0, minute=0, second=0, microsecond=0))
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    report(collect(args.project, start, end, token), start, end, args.project)


if __name__ == "__main__":
    main()
