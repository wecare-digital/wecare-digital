"""Threshold, evaluation and de-duplication logic of the platform monitor."""
import json

from lambda_utils import ops_monitor_core as c

NOW = 1_800_000_000
TH = c.resolve_thresholds(None)


def test_defaults_when_config_missing_or_garbage():
    assert c.resolve_thresholds(None) == c.DEFAULTS
    assert c.resolve_thresholds("not json") == c.DEFAULTS
    assert c.resolve_thresholds({"value": "[1,2]"}) == c.DEFAULTS


def test_config_overrides_accept_dict_json_and_item_shape():
    for raw in ({"tokenWarnDays": 30}, json.dumps({"tokenWarnDays": 30}), {"id": "x", "value": json.dumps({"tokenWarnDays": 30})}):
        assert c.resolve_thresholds(raw)["tokenWarnDays"] == 30


def test_bad_values_are_ignored_not_trusted():
    cfg = c.resolve_thresholds({"tokenWarnDays": -5, "webhookWarnErrorRate": "high", "renotifyHours": True,
                                "aiCriticalPct": 0.0001, "requiredScopes": [1], "disabledChecks": ["nope", "monitor.run", "ai.spend"]})
    assert cfg["tokenWarnDays"] == c.DEFAULTS["tokenWarnDays"]
    assert cfg["webhookWarnErrorRate"] == c.DEFAULTS["webhookWarnErrorRate"]
    assert cfg["renotifyHours"] == c.DEFAULTS["renotifyHours"]
    assert cfg["aiCriticalPct"] == c.DEFAULTS["aiCriticalPct"]
    assert cfg["requiredScopes"] == c.DEFAULTS["requiredScopes"]
    assert cfg["disabledChecks"] == ["ai.spend"], "monitor.run can never be disabled"


def test_inverted_warn_critical_pairs_fall_back():
    cfg = c.resolve_thresholds({"webhookWarnErrorRate": 0.5, "webhookCriticalErrorRate": 0.1})
    assert cfg["webhookWarnErrorRate"] < cfg["webhookCriticalErrorRate"]


# ---- token ----
def tok(**kw):
    d = {"is_valid": True, "expires_at": 0, "scopes": ["whatsapp_business_management", "whatsapp_business_messaging"]}
    d.update(kw)
    return d


def test_token_invalid_is_critical():
    assert c.eval_token(tok(is_valid=False), NOW, TH)["status"] == c.CRITICAL


def test_token_never_expires_is_ok():
    assert c.eval_token(tok(), NOW, TH)["status"] == c.OK


def test_token_expiry_levels():
    day = 86400
    assert c.eval_token(tok(expires_at=NOW + 60 * day), NOW, TH)["status"] == c.OK
    assert c.eval_token(tok(expires_at=NOW + 10 * day), NOW, TH)["status"] == c.WARN
    assert c.eval_token(tok(expires_at=NOW + 2 * day), NOW, TH)["status"] == c.CRITICAL
    assert c.eval_token(tok(expires_at=NOW - 5), NOW, TH)["status"] == c.CRITICAL


def test_token_missing_permission_is_critical_and_named():
    r = c.eval_token(tok(scopes=["whatsapp_business_messaging"]), NOW, TH)
    assert r["status"] == c.CRITICAL and "whatsapp_business_management" in r["summary"]


def test_token_no_data_is_unknown_not_ok():
    assert c.eval_token({}, NOW, TH)["status"] == c.UNKNOWN


# ---- phone numbers ----
def phone(q="GREEN", tier="TIER_1K", status="CONNECTED", pid="1055232054343117"):
    return {"id": pid, "quality": q, "tier": tier, "status": status}


def test_phone_first_run_ok_and_state_recorded():
    res, state = c.eval_phone_numbers([phone()], None)
    assert res["status"] == c.OK and state["1055232054343117"]["tier"] == "TIER_1K"


def test_phone_quality_drop_and_red():
    _, state = c.eval_phone_numbers([phone()], None)
    res, _ = c.eval_phone_numbers([phone(q="YELLOW")], state)
    assert res["status"] == c.WARN and "fell" in res["summary"]
    res, _ = c.eval_phone_numbers([phone(q="RED")], state)
    assert res["status"] == c.CRITICAL


def test_phone_limit_change_detected_both_ways():
    _, state = c.eval_phone_numbers([phone(tier="TIER_10K")], None)
    assert c.eval_phone_numbers([phone(tier="TIER_1K")], state)[0]["status"] == c.WARN
    up = c.eval_phone_numbers([phone(tier="TIER_100K")], state)[0]
    assert up["status"] == c.OK and "rose" in up["summary"]


def test_phone_restricted_is_critical_and_number_is_masked():
    res, _ = c.eval_phone_numbers([phone(status="RESTRICTED")], None)
    assert res["status"] == c.CRITICAL and "1055232054343117" not in res["summary"]


# ---- templates ----
def test_templates_first_run_is_baseline_even_if_some_rejected():
    res, state = c.eval_templates({"a": "APPROVED", "b": "REJECTED"}, None, NOW, TH)
    assert res["status"] == c.OK and state["bad"] == {}


def test_template_turning_rejected_or_paused_warns():
    _, state = c.eval_templates({"a": "APPROVED", "b": "APPROVED"}, None, NOW, TH)
    res, state2 = c.eval_templates({"a": "REJECTED", "b": "PAUSED"}, state, NOW + 10, TH)
    assert res["status"] == c.WARN and "a REJECTED" in res["summary"] and "b PAUSED" in res["summary"]
    # still flagged on the next run, then ages out of the lookback window
    assert c.eval_templates({"a": "REJECTED", "b": "PAUSED"}, state2, NOW + 3600, TH)[0]["status"] == c.WARN
    late = NOW + (TH["templateLookbackHours"] + 1) * 3600
    assert c.eval_templates({"a": "REJECTED", "b": "PAUSED"}, state2, late, TH)[0]["status"] == c.OK


def test_template_fixed_clears_flag():
    _, base = c.eval_templates({"a": "APPROVED"}, None, NOW, TH)
    _, bad = c.eval_templates({"a": "PAUSED"}, base, NOW + 1, TH)
    assert c.eval_templates({"a": "APPROVED"}, bad, NOW + 2, TH)[0]["status"] == c.OK


# ---- error rates ----
def test_error_rate_thresholds_and_minimum_volume():
    rows = lambda inv, err: [{"name": "fn", "invocations": inv, "errors": err}]
    ev = lambda inv, err: c.eval_error_rate("webhook.razorpay", rows(inv, err), 0.05, 0.2, 10, "Razorpay webhook")["status"]
    assert ev(100, 1) == c.OK
    assert ev(100, 5) == c.WARN
    assert ev(100, 20) == c.CRITICAL
    assert ev(5, 5) == c.OK, "too few invocations to judge"
    assert c.eval_error_rate("x", [], 0.05, 0.2, 10, "x")["status"] == c.UNKNOWN


# ---- reconciliation ----
def test_reconciliation_match_ok():
    r = c.eval_reconciliation({"count": 3, "paise": 30000}, {"count": 3, "paise": 30000}, 24)
    assert r["status"] == c.OK and r["metrics"]["countDiff"] == 0


def test_reconciliation_razorpay_ahead_is_critical():
    r = c.eval_reconciliation({"count": 3, "paise": 30000}, {"count": 2, "paise": 20000}, 24)
    assert r["status"] == c.CRITICAL and r["metrics"]["paiseDiff"] == 10000


def test_reconciliation_amount_mismatch_same_count_is_flagged():
    assert c.eval_reconciliation({"count": 1, "paise": 1000}, {"count": 1, "paise": 900}, 24)["status"] == c.CRITICAL


def test_reconciliation_ledger_ahead_is_warn():
    assert c.eval_reconciliation({"count": 1, "paise": 1000}, {"count": 2, "paise": 2000}, 24)["status"] == c.WARN


def test_reconciliation_zero_zero_ok():
    assert c.eval_reconciliation({"count": 0, "paise": 0}, {"count": 0, "paise": 0}, 24)["status"] == c.OK


# ---- budgets ----
def test_budget_levels():
    b = lambda spent, **kw: c.eval_budget("aws.cost", "AWS cost", spent, 200, 0.8, 1.0, **kw)["status"]
    assert b(50) == c.OK and b(160) == c.WARN and b(200) == c.CRITICAL and b(250) == c.CRITICAL
    assert b(100, forecast=240) == c.WARN, "forecast over the limit warns early"


def test_budget_without_limit_or_figure_is_unknown():
    assert c.eval_budget("ai.spend", "AI", 1.0, None, 0.8, 1.0)["status"] == c.UNKNOWN
    assert c.eval_budget("ai.spend", "AI", None, 5, 0.8, 1.0)["status"] == c.UNKNOWN


# ---- credentials and drift ----
def test_credential_age_levels_and_no_values():
    items = [{"kind": "IAM key", "name": "svc", "ageDays": 10}]
    assert c.eval_credentials(items, TH)["status"] == c.OK
    assert c.eval_credentials(items + [{"kind": "IAM key", "name": "old", "ageDays": 100}], TH)["status"] == c.WARN
    assert c.eval_credentials(items + [{"kind": "secret", "name": "wecare/x", "ageDays": 200}], TH)["status"] == c.CRITICAL


def test_drift_out_of_band_alias_change_warns():
    release = {"sha": "abcdef1234567890", "finishedAt": NOW}
    fns = [{"name": "wecare-a", "aliasModified": NOW - 100, "aliasSha": "x", "latestSha": "x"},
           {"name": "wecare-b", "aliasModified": NOW + 3 * 3600, "aliasSha": "y", "latestSha": "z"}]
    r = c.eval_drift(fns, release, TH)
    assert r["status"] == c.WARN and "wecare-b" in r["summary"] and "wecare-a" not in r["summary"]
    assert r["metrics"]["releaseSha"] == "abcdef123456"


def test_drift_within_grace_and_unknown_without_release():
    release = {"sha": "abc", "finishedAt": NOW}
    ok = c.eval_drift([{"name": "wecare-a", "aliasModified": NOW + 60, "aliasSha": "x", "latestSha": "y"}], release, TH)
    assert ok["status"] == c.OK and ok["metrics"]["liveDiffersFromLatest"] == 1
    assert c.eval_drift([{"name": "wecare-a", "aliasModified": NOW}], None, TH)["status"] == c.UNKNOWN


# ---- dedup ----
def step(prev, status, t, th=TH):
    return c.decide_alert(prev, c.check("webhook.razorpay", status, "s"), t, th)


def test_alert_once_then_suppressed_then_repeat_then_recovered():
    kind, e = step(None, c.CRITICAL, NOW)
    assert kind == "new" and e["lastAlertAt"] == NOW
    kind, e = step(e, c.CRITICAL, NOW + 6 * 3600)
    assert kind is None, "same state inside the reminder window is suppressed"
    kind, e = step(e, c.CRITICAL, NOW + 25 * 3600)
    assert kind == "repeat"
    kind, e = step(e, c.OK, NOW + 26 * 3600)
    assert kind == "recovered" and e["lastAlertAt"] is None
    kind, e = step(e, c.OK, NOW + 27 * 3600)
    assert kind is None


def test_ok_to_ok_never_alerts():
    assert step(None, c.OK, NOW)[0] is None


def test_escalation_alerts_immediately():
    _, e = step(None, c.WARN, NOW)
    kind, _ = step(e, c.CRITICAL, NOW + 60)
    assert kind == "escalated"


def test_warn_reminders_are_slower_than_critical():
    _, e = step(None, c.WARN, NOW)
    assert step(e, c.WARN, NOW + 25 * 3600)[0] is None
    assert step(e, c.WARN, NOW + 169 * 3600)[0] == "repeat"


def test_unknown_alerts_only_after_consecutive_runs():
    e = None
    kinds = []
    for i in range(4):
        k, e = step(e, c.UNKNOWN, NOW + i * 3600)
        kinds.append(k)
    assert kinds == [None, None, "new", None]


def test_unknown_streak_resets_on_success():
    _, e = step(None, c.UNKNOWN, NOW)
    _, e = step(e, c.OK, NOW + 1)
    _, e = step(e, c.UNKNOWN, NOW + 2)
    assert e["unknownRuns"] == 1


def test_since_is_kept_while_state_unchanged_and_reset_on_change():
    _, e = step(None, c.WARN, NOW)
    _, e2 = step(e, c.WARN, NOW + 100)
    assert e2["since"] == NOW
    _, e3 = step(e2, c.CRITICAL, NOW + 200)
    assert e3["since"] == NOW + 200


def test_format_alert_is_safe_for_sns_and_whatsapp():
    subject, message = c.format_alert(c.check("razorpay.reconciliation", c.CRITICAL, "x" * 3000), "escalated")
    assert len(subject) < 100 and subject.isascii() and "\n" not in subject
    assert message.startswith("Razorpay vs ledger")
    assert c.format_alert(c.check("ai.spend", c.OK, "fine"), "recovered")[0].startswith("Monitor RECOVERED ok")
