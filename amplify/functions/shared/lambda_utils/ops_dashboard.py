"""Read-only business dashboard endpoint: GET /wa-business/ops-dashboard?days=1|7|30.

Mounted in wecare-whatsapp-business-api next to /wa-business/workspace-settings. The caller has already passed
`require_auth` (a GET needs at least Viewer). This module adds its own checks, so it stays safe if it is mounted
elsewhere:
  * GET only.
  * The principal must hold Admin, Operator or Viewer. A Partner (tenant) account, an ungrouped user and an
    internal invoke carrying no `_auth` are all refused, because this is whole-business data, not tenant data.
  * Operators and Admins see which resources a health check named; Viewers see status and the summary without
    resource names for the credential and drift checks.

Data: bounded reads of governed tables through lambda_utils.ops_metrics, plus the monitor's last stored result
(SystemConfig `ops.monitor.latest`, written by wecare-ops-alerts). Nothing is written. Responses carry
no phone numbers, names, message bodies, or provider ids.
"""
from __future__ import annotations

import json
from typing import Any, Dict, Optional, Tuple

try:
    from lambda_utils import ops_metrics as metrics
except ImportError:  # flat module layout in tests
    import ops_metrics as metrics

default_tables = metrics.default_tables
STAFF_ROLES = ("Admin", "Operator", "Viewer")
DETAIL_ROLES = ("Admin", "Operator")
STALE_AFTER_SECONDS = 13 * 3600   # the monitor runs every 6 hours; two missed runs plus margin
REDACT_FOR_VIEWER = ("credential.age", "lambda.drift")


def _latest(config_table: Any) -> Optional[Dict[str, Any]]:
    item = config_table.get_item(Key={"id": "ops.monitor.latest"}).get("Item")
    value = (item or {}).get("value")
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return None
    return value if isinstance(value, dict) else None


def provider_health(latest: Optional[Dict[str, Any]], role: str, now: int) -> Dict[str, Any]:
    if not latest or not isinstance(latest.get("results"), list):
        return {"available": False, "checkedAt": None, "stale": None, "checks": []}
    since = latest.get("since") if isinstance(latest.get("since"), dict) else {}
    checks = []
    for r in latest["results"]:
        if not isinstance(r, dict):
            continue
        summary = str(r.get("summary") or "")
        if r.get("id") in REDACT_FOR_VIEWER and role not in DETAIL_ROLES:
            summary = "Needs attention. An administrator can see which resources." if r.get("status") in ("warn", "critical") else "No issue found."
        checks.append({"id": r.get("id"), "label": r.get("label"), "status": r.get("status"), "summary": summary,
                       "since": since.get(r.get("id"))})
    at = latest.get("at") if isinstance(latest.get("at"), int) else None
    return {"available": True, "checkedAt": at, "stale": (now - at > STALE_AFTER_SECONDS) if at else None, "checks": checks}


def _spend(latest: Optional[Dict[str, Any]], check_id: str) -> Optional[Dict[str, Any]]:
    for r in (latest or {}).get("results") or []:
        if isinstance(r, dict) and r.get("id") == check_id and r.get("status") != "unknown":
            m = r.get("metrics") or {}
            return {"spent": m.get("spent"), "limit": m.get("limit"), "usedPct": m.get("usedPct"),
                    "unit": m.get("unit", "USD"), "forecast": m.get("forecast")}
    return None


def handle(method: str, params: Dict[str, Any], auth: Optional[Dict[str, Any]], tables: Dict[str, Any],
           config_table: Any, now: Optional[int] = None) -> Tuple[int, Dict[str, Any]]:
    import time
    if (method or "").upper() != "GET":
        return 405, {"error": "GET only"}
    role = (auth or {}).get("role") if isinstance(auth, dict) else None
    if role not in STAFF_ROLES:
        return 403, {"error": "Staff access required"}
    now = int(now if now is not None else time.time())
    days = metrics.parse_days((params or {}).get("days"))
    body = metrics.business_summary(tables, days, now)
    try:
        latest = _latest(config_table)
        monitor_missing = latest is None
    except Exception:  # noqa: BLE001
        latest, monitor_missing = None, True
    ai, cloud = _spend(latest, "ai.spend"), _spend(latest, "aws.cost")
    body["providerHealth"] = provider_health(latest, role, now)
    body["spend"] = {"ai": ai, "cloud": cloud}
    cov = body["coverage"]
    if monitor_missing:
        cov["missing"].append("monitor")
    cov["notes"].append("AI spend shows today only (UTC) whatever range is chosen. The AI ledger keeps three days."
                        if ai is not None else "AI spend is not available until the monitor has run.")
    if cloud is None:
        cov["notes"].append("Cloud spend is not available until the monitor has run.")
    else:
        cov["notes"].append("Cloud spend is month to date from AWS Budgets and can lag by a day.")
    body["generatedAt"] = now
    body["role"] = role
    return 200, body
