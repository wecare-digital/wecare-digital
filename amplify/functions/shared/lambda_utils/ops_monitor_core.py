"""Decision logic for the platform monitor (pure, no AWS or network calls).

The collectors live in amplify/functions/core/ops-alerts/monitor.py and feed measured values into the
`eval_*` functions here. Each returns a check: {id, label, status, summary, metrics}. `status` is one of
ok, warn, critical, unknown. `unknown` means the check could not run, which is never reported as ok.

Thresholds are read from SystemConfig key `ops.monitor.thresholds` and merged over DEFAULTS. A bad or
out-of-range value is ignored and the default stays, so a typo cannot silence an alert.

Alert de-duplication (`decide_alert`): a check alerts once when it turns bad, again if it escalates from
warn to critical, again as a reminder while it stays bad (`renotifyHours` for critical, `renotifyWarnHours` for warn), and once when it recovers.
A check that cannot run alerts only after `unknownAlertAfterRuns` consecutive unknown results.

Nothing here handles secrets, phone numbers or customer data. Only counts, amounts and resource names.
"""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Tuple

OK, WARN, CRITICAL, UNKNOWN = "ok", "warn", "critical", "unknown"
RANK = {OK: 0, UNKNOWN: 1, WARN: 2, CRITICAL: 3}

# (default, minimum, maximum). Bounds stop a typo from disabling a check.
_NUMERIC = {
    "tokenWarnDays": (14, 1, 365), "tokenCriticalDays": (3, 0, 90),
    "webhookWarnErrorRate": (0.05, 0.001, 1.0), "webhookCriticalErrorRate": (0.20, 0.001, 1.0),
    "webhookMinInvocations": (10, 1, 100000),
    "providerWarnErrorRate": (0.05, 0.001, 1.0), "providerCriticalErrorRate": (0.20, 0.001, 1.0),
    "providerMinInvocations": (20, 1, 100000),
    "reconWindowHours": (24, 1, 72), "reconGraceMinutes": (30, 0, 360),
    "aiWarnPct": (0.80, 0.1, 1.0), "aiCriticalPct": (1.0, 0.2, 5.0),
    "costWarnPct": (0.80, 0.1, 1.0), "costCriticalPct": (1.0, 0.2, 5.0),
    "credentialWarnDays": (90, 7, 3650), "credentialCriticalDays": (180, 14, 3650),
    "renotifyHours": (24, 1, 720), "renotifyWarnHours": (168, 1, 2160), "unknownAlertAfterRuns": (3, 1, 100),
    "templateLookbackHours": (48, 1, 720), "driftGraceMinutes": (30, 0, 1440),
}
DEFAULTS: Dict[str, Any] = {k: v[0] for k, v in _NUMERIC.items()}
DEFAULTS["requiredScopes"] = ["whatsapp_business_management", "whatsapp_business_messaging"]
DEFAULTS["disabledChecks"] = []

LABELS = {
    "meta.token": "Meta token", "whatsapp.phone": "WhatsApp number quality and limits",
    "whatsapp.templates": "WhatsApp template status", "webhook.inbound_whatsapp": "Inbound WhatsApp webhook",
    "webhook.razorpay": "Razorpay webhook", "provider.errors": "Provider API errors",
    "razorpay.reconciliation": "Razorpay vs ledger (24h)", "ai.spend": "AI spend vs daily budget",
    "aws.cost": "AWS cost vs budget", "lambda.drift": "Lambda live alias drift",
    "credential.age": "Credential age", "monitor.run": "Monitor run",
}

TIER_ORDER = ["TIER_50", "TIER_250", "TIER_1K", "TIER_2K", "TIER_10K", "TIER_100K", "TIER_UNLIMITED"]
QUALITY_RANK = {"GREEN": 3, "YELLOW": 2, "RED": 1}
BAD_TEMPLATE_STATES = ("REJECTED", "PAUSED", "DISABLED")


def resolve_thresholds(raw: Any) -> Dict[str, Any]:
    """DEFAULTS overlaid with valid values from the SystemConfig item. Accepts a dict, a JSON string, or
    an item shaped {"value": <either>}. Invalid entries are ignored, never raised."""
    cfg = dict(DEFAULTS)
    data = raw
    for _ in range(2):
        if isinstance(data, dict) and "value" in data and not any(k in data for k in _NUMERIC):
            data = data["value"]
        if isinstance(data, str):
            try:
                data = json.loads(data)
            except ValueError:
                data = None
    if not isinstance(data, dict):
        return cfg
    for key, (_, lo, hi) in _NUMERIC.items():
        value = data.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            continue
        if lo <= value <= hi:
            cfg[key] = value
    scopes = data.get("requiredScopes")
    if isinstance(scopes, list) and all(isinstance(s, str) and s.strip() for s in scopes) and len(scopes) <= 30:
        cfg["requiredScopes"] = [s.strip() for s in scopes]
    off = data.get("disabledChecks")
    if isinstance(off, list) and all(isinstance(s, str) for s in off):
        cfg["disabledChecks"] = [s for s in off if s in LABELS and s != "monitor.run"]
    if cfg["tokenCriticalDays"] >= cfg["tokenWarnDays"]:
        cfg["tokenCriticalDays"] = DEFAULTS["tokenCriticalDays"]
        cfg["tokenWarnDays"] = max(cfg["tokenWarnDays"], DEFAULTS["tokenWarnDays"])
    if cfg["credentialCriticalDays"] <= cfg["credentialWarnDays"]:
        cfg["credentialWarnDays"], cfg["credentialCriticalDays"] = (DEFAULTS["credentialWarnDays"],
                                                                    DEFAULTS["credentialCriticalDays"])
    for lo_key, hi_key in (("webhookWarnErrorRate", "webhookCriticalErrorRate"),
                           ("providerWarnErrorRate", "providerCriticalErrorRate"),
                           ("aiWarnPct", "aiCriticalPct"), ("costWarnPct", "costCriticalPct")):
        if cfg[lo_key] >= cfg[hi_key]:
            cfg[lo_key], cfg[hi_key] = DEFAULTS[lo_key], DEFAULTS[hi_key]
    return cfg


def check(check_id: str, status: str, summary: str, metrics: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    return {"id": check_id, "label": LABELS.get(check_id, check_id), "status": status,
            "summary": str(summary)[:300], "metrics": metrics or {}}


def unknown(check_id: str, reason: str) -> Dict[str, Any]:
    return check(check_id, UNKNOWN, "Could not run: %s" % reason)


def worst(statuses: List[str]) -> str:
    return max(statuses, key=lambda s: RANK.get(s, 0)) if statuses else OK


# ---- Meta token ---------------------------------------------------------------------------

def eval_token(data: Dict[str, Any], now: int, th: Dict[str, Any]) -> Dict[str, Any]:
    """`data` is the Graph debug_token `data` object (validity, expiry, scopes)."""
    if not isinstance(data, dict) or not data:
        return unknown("meta.token", "no token details returned")
    if data.get("is_valid") is not True:
        return check("meta.token", CRITICAL, "Meta token is not valid; WhatsApp sending will fail", {"valid": False})
    scopes = {str(s) for s in (data.get("scopes") or [])}
    missing = [s for s in th["requiredScopes"] if s not in scopes]
    metrics: Dict[str, Any] = {"valid": True, "scopes": len(scopes), "missingScopes": missing}
    status, parts = OK, []
    if missing:
        status = CRITICAL
        parts.append("missing permissions: " + ", ".join(missing))
    for field, label in (("expires_at", "token"), ("data_access_expires_at", "data access")):
        at = data.get(field)
        if not isinstance(at, (int, float)) or isinstance(at, bool) or at <= 0:
            parts.append("%s does not expire" % label)
            continue
        days = (int(at) - now) / 86400.0
        metrics[field.replace("_at", "") + "Days"] = round(days, 1)
        if days <= th["tokenCriticalDays"]:
            status = worst([status, CRITICAL])
        elif days <= th["tokenWarnDays"]:
            status = worst([status, WARN])
        parts.append("%s expires in %.0f days" % (label, max(days, 0)))
    return check("meta.token", status, "; ".join(parts) or "valid", metrics)


# ---- WhatsApp numbers and templates -------------------------------------------------------

def _tier_rank(tier: Any) -> Optional[int]:
    return TIER_ORDER.index(tier) if tier in TIER_ORDER else None


def eval_phone_numbers(current: List[Dict[str, Any]], previous: Optional[Dict[str, Any]]
                       ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Returns (check, new_state). `previous` is the state returned last run (id -> quality/tier), or None."""
    if not current:
        return unknown("whatsapp.phone", "no phone numbers returned"), previous or {}
    state: Dict[str, Any] = {}
    problems: List[str] = []
    notes: List[str] = []
    status = OK
    for p in current:
        pid = str(p.get("id") or "")
        if not pid:
            continue
        quality, tier, conn = p.get("quality"), p.get("tier"), p.get("status")
        state[pid] = {"quality": quality, "tier": tier, "status": conn}
        tag = "number ..." + pid[-4:]
        if quality == "RED":
            status = worst([status, CRITICAL]); problems.append("%s quality RED" % tag)
        elif quality == "YELLOW":
            status = worst([status, WARN]); problems.append("%s quality YELLOW" % tag)
        if conn and conn not in ("CONNECTED",):
            sev = CRITICAL if conn in ("RESTRICTED", "BANNED", "DISCONNECTED", "FLAGGED") else WARN
            status = worst([status, sev]); problems.append("%s status %s" % (tag, conn))
        prev = (previous or {}).get(pid)
        if prev:
            pq, nq = QUALITY_RANK.get(prev.get("quality")), QUALITY_RANK.get(quality)
            if pq and nq and nq < pq:
                status = worst([status, WARN]); problems.append("%s quality fell %s to %s" % (tag, prev["quality"], quality))
            pt, nt = _tier_rank(prev.get("tier")), _tier_rank(tier)
            if pt is not None and nt is not None and nt != pt:
                if nt < pt:
                    status = worst([status, WARN]); problems.append("%s messaging limit fell %s to %s" % (tag, prev["tier"], tier))
                else:
                    notes.append("%s limit rose to %s" % (tag, tier))
    summary = "; ".join(problems + notes) or "%d number(s) connected, quality and limits unchanged" % len(state)
    return check("whatsapp.phone", status, summary, {"numbers": len(state), "state": state}), state


def eval_templates(current: Dict[str, str], previous: Optional[Dict[str, Any]], now: int,
                   th: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """`current` maps template name to status. `previous` is the stored state {names, bad}.
    A template that turns REJECTED, PAUSED or DISABLED is flagged for `templateLookbackHours`.
    The first run only records a baseline, so templates that were already bad do not alert."""
    if not current:
        return unknown("whatsapp.templates", "no templates returned"), previous or {}
    prev_names = (previous or {}).get("names")
    prev_bad = dict((previous or {}).get("bad") or {})
    window = th["templateLookbackHours"] * 3600
    bad: Dict[str, Any] = {}
    for name, since in prev_bad.items():
        if current.get(name) in BAD_TEMPLATE_STATES and now - int(since.get("at", 0)) <= window:
            bad[name] = since
    if isinstance(prev_names, dict):
        for name, st in current.items():
            if st in BAD_TEMPLATE_STATES and prev_names.get(name) != st and name not in bad:
                bad[name] = {"at": now, "status": st, "from": prev_names.get(name, "NEW")}
    state = {"names": dict(current), "bad": bad}
    counts: Dict[str, int] = {}
    for st in current.values():
        counts[st] = counts.get(st, 0) + 1
    if bad:
        items = ["%s %s" % (n, v["status"]) for n, v in sorted(bad.items())][:6]
        return check("whatsapp.templates", WARN, "Template(s) newly flagged: " + ", ".join(items),
                     {"flagged": len(bad), "counts": counts}), state
    note = "baseline recorded" if prev_names is None else "no template newly rejected or paused"
    return check("whatsapp.templates", OK, "%d templates, %s" % (len(current), note), {"counts": counts}), state


# ---- error rates, reconciliation, budgets, credentials, drift ----------------------------

def eval_error_rate(check_id: str, rows: List[Dict[str, Any]], warn: float, crit: float,
                    min_invocations: int, what: str) -> Dict[str, Any]:
    """`rows`: [{name, invocations, errors}] from the last window. A row under `min_invocations` is too small
    to judge and is reported but never alerts."""
    if not rows:
        return unknown(check_id, "no metrics returned")
    status, bad, detail = OK, [], []
    for r in rows:
        inv, err = int(r.get("invocations") or 0), int(r.get("errors") or 0)
        rate = (err / inv) if inv else 0.0
        detail.append({"name": r["name"], "invocations": inv, "errors": err, "rate": round(rate, 4)})
        if inv < min_invocations:
            continue
        if rate >= crit:
            status = worst([status, CRITICAL]); bad.append("%s %.0f%% (%d/%d)" % (r["name"], rate * 100, err, inv))
        elif rate >= warn:
            status = worst([status, WARN]); bad.append("%s %.0f%% (%d/%d)" % (r["name"], rate * 100, err, inv))
    total_inv = sum(d["invocations"] for d in detail)
    summary = ("%s error rate high: " % what) + ", ".join(bad) if bad else \
        "%s ok: %d invocations, %d errors" % (what, total_inv, sum(d["errors"] for d in detail))
    return check(check_id, status, summary, {"functions": detail})


def eval_reconciliation(provider: Dict[str, int], ledger: Dict[str, int], hours: int) -> Dict[str, Any]:
    """Counts and amounts only. `provider` is what Razorpay says was captured, `ledger` what PaymentsTable has."""
    pc, pa = int(provider.get("count", 0)), int(provider.get("paise", 0))
    lc, la = int(ledger.get("count", 0)), int(ledger.get("paise", 0))
    metrics = {"windowHours": hours, "razorpayCount": pc, "razorpayPaise": pa, "ledgerCount": lc, "ledgerPaise": la,
               "countDiff": pc - lc, "paiseDiff": pa - la}
    if pc == lc and pa == la:
        return check("razorpay.reconciliation", OK, "%d captured payment(s), Rs %.2f, match the ledger (last %dh)" % (pc, pa / 100, hours), metrics)
    if pc > lc or pa > la:
        return check("razorpay.reconciliation", CRITICAL,
                     "Razorpay captured %d (Rs %.2f) but the ledger has %d (Rs %.2f) in the last %dh; money may be unrecorded"
                     % (pc, pa / 100, lc, la / 100, hours), metrics)
    return check("razorpay.reconciliation", WARN,
                 "Ledger shows %d captured (Rs %.2f) but Razorpay lists %d (Rs %.2f) in the last %dh"
                 % (lc, la / 100, pc, pa / 100, hours), metrics)


def eval_budget(check_id: str, what: str, spent: Optional[float], limit: Optional[float], warn_pct: float,
                crit_pct: float, unit: str = "USD", forecast: Optional[float] = None) -> Dict[str, Any]:
    if spent is None:
        return unknown(check_id, "no %s figure available" % what)
    if not limit or limit <= 0:
        return check(check_id, UNKNOWN, "No %s limit configured, so the spend cannot be judged" % what,
                     {"spent": spent, "limit": limit})
    used = spent / limit
    metrics = {"spent": round(spent, 4), "limit": limit, "usedPct": round(used * 100, 1), "unit": unit}
    if forecast is not None:
        metrics["forecast"] = round(forecast, 2)
    text = "%s %.2f of %.2f %s (%.0f%%)" % (what, spent, limit, unit, used * 100)
    if used >= crit_pct:
        return check(check_id, CRITICAL, text + " is at or over the limit", metrics)
    if used >= warn_pct:
        return check(check_id, WARN, text + " is near the limit", metrics)
    if forecast is not None and forecast >= limit * crit_pct:
        return check(check_id, WARN, text + "; forecast %.2f %s exceeds the limit" % (forecast, unit), metrics)
    return check(check_id, OK, text, metrics)


def eval_credentials(items: List[Dict[str, Any]], th: Dict[str, Any]) -> Dict[str, Any]:
    """`items`: [{kind, name, ageDays}]. Names are resource names (an IAM user, a secret name), never values."""
    if not items:
        return unknown("credential.age", "no credentials listed")
    old_c = [i for i in items if i["ageDays"] >= th["credentialCriticalDays"]]
    old_w = [i for i in items if th["credentialWarnDays"] <= i["ageDays"] < th["credentialCriticalDays"]]
    oldest = max(items, key=lambda i: i["ageDays"])
    metrics = {"checked": len(items), "oldestDays": int(oldest["ageDays"]), "warnCount": len(old_w), "criticalCount": len(old_c)}
    fmt = lambda xs: ", ".join("%s %s (%dd)" % (i["kind"], i["name"], i["ageDays"]) for i in sorted(xs, key=lambda i: -i["ageDays"])[:5])
    if old_c:
        return check("credential.age", CRITICAL, "Credentials past %d days: %s" % (th["credentialCriticalDays"], fmt(old_c)), metrics)
    if old_w:
        return check("credential.age", WARN, "Credentials past %d days: %s" % (th["credentialWarnDays"], fmt(old_w)), metrics)
    return check("credential.age", OK, "%d credentials checked, oldest %d days" % (len(items), oldest["ageDays"]), metrics)


def eval_drift(functions: List[Dict[str, Any]], release: Optional[Dict[str, Any]], th: Dict[str, Any]) -> Dict[str, Any]:
    """`functions`: [{name, aliasModified (epoch), aliasSha, latestSha}] for functions that have a `live` alias.
    `release`: {sha, finishedAt} of the newest successful release build, or None.
    A live alias whose version was published after the newest successful release build finished (plus a grace
    period) was changed outside the release train. An alias that does not run the same code as $LATEST is
    reported as informational; $LATEST can legitimately be ahead of live."""
    if not functions:
        return unknown("lambda.drift", "no functions with a live alias found")
    metrics: Dict[str, Any] = {"functions": len(functions)}
    if not release or not release.get("finishedAt"):
        return check("lambda.drift", UNKNOWN, "No successful release build found to compare against", metrics)
    cutoff = int(release["finishedAt"]) + int(th["driftGraceMinutes"]) * 60
    out_of_band = sorted(f["name"] for f in functions if int(f.get("aliasModified") or 0) > cutoff)
    behind = sorted(f["name"] for f in functions if f.get("aliasSha") and f.get("latestSha") and f["aliasSha"] != f["latestSha"])
    metrics.update(releaseSha=str(release.get("sha") or "")[:12], outOfBand=out_of_band[:20], liveDiffersFromLatest=len(behind))
    if out_of_band:
        return check("lambda.drift", WARN, "%d live alias(es) changed after release %s: %s" % (
            len(out_of_band), metrics["releaseSha"] or "?", ", ".join(out_of_band[:6])), metrics)
    return check("lambda.drift", OK, "%d functions, no live alias changed after release %s" % (len(functions), metrics["releaseSha"] or "?"), metrics)


# ---- alert de-duplication ----------------------------------------------------------------

def decide_alert(prev: Optional[Dict[str, Any]], result: Dict[str, Any], now: int,
                 th: Dict[str, Any]) -> Tuple[Optional[str], Dict[str, Any]]:
    """Returns (kind, entry). kind is new, escalated, repeat, recovered or None (suppressed).
    `entry` is the state to store for this check; `lastAlertAt` moves only when an alert is sent."""
    prev = prev or {}
    status = result["status"]
    old = prev.get("status", OK)
    entry = {"status": status, "since": prev.get("since", now) if old == status else now,
             "lastAlertAt": prev.get("lastAlertAt"), "unknownRuns": 0}
    kind: Optional[str] = None
    if status == UNKNOWN:
        runs = int(prev.get("unknownRuns", 0)) + 1 if old == UNKNOWN else 1
        entry["unknownRuns"] = runs
        if runs >= th["unknownAlertAfterRuns"] and not _alerted_this_state(prev, old, status):
            kind = "new"
        elif runs > th["unknownAlertAfterRuns"] and _due(prev, now, th, WARN):
            kind = "repeat"
    elif status in (WARN, CRITICAL):
        if old not in (WARN, CRITICAL):
            kind = "new"
        elif RANK[status] > RANK[old]:
            kind = "escalated"
        elif _due(prev, now, th, status):
            kind = "repeat"
    elif old in (WARN, CRITICAL, UNKNOWN) and prev.get("lastAlertAt"):
        kind = "recovered"
        entry["lastAlertAt"] = None
    if status == OK and kind is None:
        entry["lastAlertAt"] = None
    if kind in ("new", "escalated", "repeat"):
        entry["lastAlertAt"] = now
    return kind, entry


def _alerted_this_state(prev: Dict[str, Any], old: str, status: str) -> bool:
    return old == status and bool(prev.get("lastAlertAt"))


def _due(prev: Dict[str, Any], now: int, th: Dict[str, Any], status: str = CRITICAL) -> bool:
    """Reminders are slower for warn/unknown than for critical, so a long-lived finding does not nag daily."""
    last = prev.get("lastAlertAt")
    hours = th["renotifyHours"] if status == CRITICAL else th["renotifyWarnHours"]
    return not last or now - int(last) >= hours * 3600


def format_alert(result: Dict[str, Any], kind: str) -> Tuple[str, str]:
    """(subject, message). Subject is ASCII and under 100 characters; the first 200 characters of the message
    must stand alone because the WhatsApp alert template truncates there."""
    word = {"new": "", "escalated": "ESCALATED ", "repeat": "STILL ", "recovered": "RECOVERED "}.get(kind, "")
    level = "ok" if kind == "recovered" else result["status"]
    subject = ("Monitor %s%s: %s" % (word, level, result["id"]))[:99]
    return subject, ("%s. %s" % (result["label"], result["summary"]))[:1500]


def apply_decisions(results: List[Dict[str, Any]], state: Dict[str, Any], now: int, th: Dict[str, Any]
                    ) -> Tuple[Dict[str, Any], List[Tuple[str, Dict[str, Any]]]]:
    """Runs `decide_alert` for every result. Returns (new check state, [(kind, result)] to send)."""
    new_state: Dict[str, Any] = {}
    outgoing: List[Tuple[str, Dict[str, Any]]] = []
    for r in results:
        kind, entry = decide_alert(state.get(r["id"]), r, now, th)
        new_state[r["id"]] = entry
        if kind:
            outgoing.append((kind, r))
    return new_state, outgoing
