"""Razorpay: verified-revenue reads, webhook verification, and ad-attribution maths.

Trust model (see lambda_utils.integrations.razorpay_verify): a webhook body is a TRIGGER, not
evidence. Money is counted only for payments that an authenticated GET to Razorpay reports as
`captured`. Refunds stay in the existing `razorpay_refund` module (FINANCIAL, approval gated);
this module is read-only.
"""
import base64
import hashlib
import hmac
from typing import Any, Dict, Iterable, List, Optional

import ph_core as core
from ph_core import HubError, ToolSpec, object_schema

API = "https://api.razorpay.com/v1/"
MAX_PAGE = 100
SUMMARY_MAX_PAGES = 5


def verify_webhook_signature(raw_body: bytes, signature: str, secret: str) -> bool:
    """HMAC-SHA256 over the exact raw body, constant-time compare. True means authentic origin only."""
    if not raw_body or not signature or not secret:
        return False
    want = hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, signature.strip())


class RazorpayAdapter:
    def __init__(self, creds_fn, http: Optional[core.Http] = None):
        self._creds_fn, self.http = creds_fn, http or core.Http()

    def _get(self, path: str, query: Dict[str, Any]):
        creds = self._creds_fn()
        if not creds.get("key_id") or not creds.get("key_secret"):
            raise HubError("Razorpay API credentials are not configured.")
        basic = base64.b64encode(("%s:%s" % (creds["key_id"], creds["key_secret"])).encode()).decode()
        q = "&".join("%s=%s" % (k, int(v)) for k, v in query.items() if v is not None)
        status, body = self.http.request("GET", API + path + ("?" + q if q else ""),
                                         headers={"Authorization": "Basic " + basic})
        if status in (401, 403):
            raise HubError("Razorpay rejected the API credentials (HTTP %s)." % status)
        if status != 200 or not isinstance(body, dict):
            raise HubError("Razorpay request failed (HTTP %s)." % status)
        return body

    @staticmethod
    def _window(args):
        extra = set(args) - {"from_ts", "to_ts", "count", "skip"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        out = {}
        for k, lo, hi in (("from_ts", 0, 4_102_444_800), ("to_ts", 0, 4_102_444_800),
                          ("count", 1, MAX_PAGE), ("skip", 0, 100_000)):
            v = args.get(k)
            if v is None:
                continue
            if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
                raise HubError("%s must be an integer %d..%d" % (k, lo, hi))
            out[k.replace("_ts", "")] = v
        out.setdefault("count", 25)
        return out

    def list_payments(self, args):
        body = self._get("payments", self._window(args))
        keep = ("id", "order_id", "status", "amount", "currency", "amount_refunded", "refund_status", "method",
                "captured", "created_at", "notes", "email_sha256")
        items = []
        for p in body.get("items", []):
            row = {k: p.get(k) for k in keep if k in p}
            if p.get("email"):  # never hand raw contact data to downstream reporting
                row["email_sha256"] = hashlib.sha256(p["email"].strip().lower().encode()).hexdigest()
            items.append(row)
        return {"count": len(items), "items": items}

    def list_settlements(self, args):
        body = self._get("settlements", self._window(args))
        keep = ("id", "entity", "amount", "status", "fees", "tax", "utr", "created_at")
        return {"count": len(body.get("items", [])), "items": [{k: s.get(k) for k in keep} for s in body.get("items", [])]}

    def summary(self, args):
        """Counts by status, verified (captured, net of refunds) revenue and a settlement total for a window.
        Paginates at most SUMMARY_MAX_PAGES x MAX_PAGE records per entity and says when it stopped early."""
        extra = set(args) - {"from_ts", "to_ts"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        base = {k: v for k, v in self._window(dict(args, count=MAX_PAGE)).items() if k in ("from", "to")}
        def pages(path):
            rows, truncated = [], True
            for i in range(SUMMARY_MAX_PAGES):
                items = self._get(path, dict(base, count=MAX_PAGE, skip=i * MAX_PAGE)).get("items", [])
                rows += items
                if len(items) < MAX_PAGE:
                    truncated = False
                    break
            return rows, truncated
        pay, pay_cut = pages("payments")
        sett, sett_cut = pages("settlements")
        by_status: Dict[str, int] = {}
        for p in pay:
            by_status[str(p.get("status"))] = by_status.get(str(p.get("status")), 0) + 1
        settled: Dict[str, int] = {}
        for s in sett:
            settled[str(s.get("status"))] = settled.get(str(s.get("status")), 0) + int(s.get("amount") or 0)
        return {"payments": {"count": len(pay), "truncated": pay_cut, "by_status": by_status,
                             "verified_revenue_minor_units": verified_revenue(pay)},
                "settlements": {"count": len(sett), "truncated": sett_cut, "amount_minor_units_by_status": settled}}
    def tools(self):
        win = {"from_ts": {"type": "integer"}, "to_ts": {"type": "integer"},
               "count": {"type": "integer", "minimum": 1, "maximum": MAX_PAGE}, "skip": {"type": "integer", "minimum": 0}}
        return [
            ToolSpec("razorpay_list_payments", "razorpay", "List payments (read-only). Email is returned only as a SHA-256.",
                     core.READ, object_schema(win), self.list_payments),
            ToolSpec("razorpay_list_settlements", "razorpay", "List settlements (read-only).", core.READ,
                     object_schema(win), self.list_settlements),
            ToolSpec("razorpay_summary", "razorpay", "Payment counts by status, captured net revenue and settlement totals for a window (read-only; capped at %d records per entity)."
                     % (MAX_PAGE * SUMMARY_MAX_PAGES), core.READ,
                     object_schema({"from_ts": {"type": "integer"}, "to_ts": {"type": "integer"}}), self.summary),
        ]


# ---- verified revenue and attribution (pure) --------------------------------

def verified_revenue(payments: Iterable[Dict[str, Any]]) -> Dict[str, int]:
    """Net captured revenue by currency in minor units. `authorized`/`failed` never count."""
    totals: Dict[str, int] = {}
    for p in payments:
        if p.get("status") != "captured":
            continue
        net = int(p.get("amount", 0)) - int(p.get("amount_refunded") or 0)
        if net > 0:
            cur = str(p.get("currency", "INR")).upper()
            totals[cur] = totals.get(cur, 0) + net
    return totals


def attribute_payments(payments: List[Dict[str, Any]], touchpoints: List[Dict[str, Any]],
                       join_key: str = "attemptId") -> Dict[str, Any]:
    """Last-touch attribution of captured payments.

    touchpoints: [{"key": <value of payments[].notes[join_key]>, "platform": "google_ads", "at": 1700000000,
                   "campaign": "...", "click_id": "..."}]. A touchpoint after the payment is ignored.
    """
    by_key: Dict[str, List[Dict[str, Any]]] = {}
    for t in touchpoints:
        by_key.setdefault(str(t.get("key")), []).append(t)
    per_platform: Dict[str, Dict[str, Any]] = {}
    unattributed = {"payments": 0, "amount": {}}
    for p in payments:
        if p.get("status") != "captured":
            continue
        net = int(p.get("amount", 0)) - int(p.get("amount_refunded") or 0)
        if net <= 0:
            continue
        cur = str(p.get("currency", "INR")).upper()
        key = str((p.get("notes") or {}).get(join_key, ""))
        prior = [t for t in by_key.get(key, []) if int(t.get("at", 0)) <= int(p.get("created_at", 0))]
        if not prior:
            unattributed["payments"] += 1
            unattributed["amount"][cur] = unattributed["amount"].get(cur, 0) + net
            continue
        platform = max(prior, key=lambda t: int(t.get("at", 0)))["platform"]
        row = per_platform.setdefault(platform, {"payments": 0, "revenue": {}, "customers": set()})
        row["payments"] += 1
        row["revenue"][cur] = row["revenue"].get(cur, 0) + net
        row["customers"].add(p.get("email_sha256") or p.get("id"))
    return {"platforms": {k: {"payments": v["payments"], "revenue": v["revenue"], "customers": len(v["customers"])}
                          for k, v in per_platform.items()}, "unattributed": unattributed}


def roas_and_cac(attribution: Dict[str, Any], spend: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    """spend: {platform: {"amount": minor_units, "currency": "INR"}}. Same-currency only; no FX guessing."""
    out: Dict[str, Any] = {}
    for platform, s in spend.items():
        row = attribution["platforms"].get(platform, {"payments": 0, "revenue": {}, "customers": 0})
        cur, amt = str(s["currency"]).upper(), int(s["amount"])
        revenue = row["revenue"].get(cur, 0)
        foreign = sorted(c for c in row["revenue"] if c != cur)
        out[platform] = {
            "spend": amt, "currency": cur, "revenue": revenue, "customers": row["customers"],
            "roas": round(revenue / amt, 4) if amt > 0 else None,
            "cac": round(amt / row["customers"], 2) if row["customers"] else None,
            "notes": (["revenue in %s excluded (no FX conversion)" % ",".join(foreign)] if foreign else [])
                     + ["customers = distinct paying customers in window, not verified first-time buyers"],
        }
    return out


def reconcile_conversions(payments: List[Dict[str, Any]], sent_event_ids: Iterable[str],
                          join_key: str = "attemptId", prefix: str = "purchase:") -> Dict[str, List[str]]:
    """Compare verified captures with the conversion events a platform was sent."""
    sent = set(sent_event_ids)
    expected = {}
    for p in payments:
        if p.get("status") == "captured":
            attempt = (p.get("notes") or {}).get(join_key)
            if attempt:
                expected[prefix + str(attempt)] = p.get("id")
    return {"missing_events": sorted(e for e in expected if e not in sent),
            "events_without_captured_payment": sorted(e for e in sent if e.startswith(prefix) and e not in expected)}
