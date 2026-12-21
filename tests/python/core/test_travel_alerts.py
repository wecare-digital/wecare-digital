"""Flight price alerts (PR13): subscribe, confirm, unsubscribe, the scheduled runner and the deploy plan.

boto3 is stubbed, so nothing here touches AWS. The checks cover the owner rules: flag off by default,
no fare stored/logged/emailed, double opt-in, one-click unsubscribe that works with the flag off,
caps that fail closed, and the budget stop at 80% of the shared cap.
"""
import base64
import datetime as dt
import hashlib
import importlib.util
import json
import logging
import pathlib
import re
import sys
import types
import urllib.parse

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[3]
CORE = ROOT / "amplify/functions/core"
PEPPER = "p" * 40


class _Cond(Exception):
    pass


class FakeDDB:
    """Records calls; answers from simple in-memory fixtures."""

    class exceptions:  # noqa: N801
        ConditionalCheckFailedException = _Cond

    def __init__(self):
        self.calls = []
        self.counters = {}
        self.items = {}
        self.query_items = []
        self.scan_items = []
        self.fail_counter = False
        self.fail_put = False
        self.cond_fail = False
        self.shared_used = 0

    def update_item(self, **kw):
        self.calls.append(("update_item", kw))
        table, key = kw["TableName"], kw["Key"]
        if table.endswith("RateLimitTable"):
            if self.fail_counter:
                raise RuntimeError("store down")
            cid = key["id"]["S"]
            self.counters[cid] = self.counters.get(cid, 0) + 1
            return {"Attributes": {"messageCount": {"N": str(self.counters[cid])}}}
        if self.cond_fail:
            raise _Cond()
        return {}

    def get_item(self, **kw):
        self.calls.append(("get_item", kw))
        if kw["TableName"].endswith("RateLimitTable"):
            return {"Item": {"messageCount": {"N": str(self.shared_used)}}} if self.shared_used else {}
        k = (kw["Key"]["emailKey"]["S"], kw["Key"]["alertId"]["S"])
        return {"Item": self.items[k]} if k in self.items else {}

    def put_item(self, **kw):
        self.calls.append(("put_item", kw))
        if self.fail_put:
            raise RuntimeError("down")
        self.items[(kw["Item"]["emailKey"]["S"], kw["Item"]["alertId"]["S"])] = kw["Item"]

    def delete_item(self, **kw):
        self.calls.append(("delete_item", kw))
        self.items.pop((kw["Key"]["emailKey"]["S"], kw["Key"]["alertId"]["S"]), None)

    def query(self, **kw):
        self.calls.append(("query", kw))
        return {"Items": self.query_items}

    def scan(self, **kw):
        self.calls.append(("scan", kw))
        return {"Items": self.scan_items}

    def names(self):
        return [c[0] for c in self.calls]


class FakeSES:
    def __init__(self):
        self.sent = []
        self.fail = False

    def send_email(self, **kw):
        if self.fail:
            raise RuntimeError("ses down to user@example.com")
        self.sent.append(kw)
        return {"MessageId": "m"}


def _load(monkeypatch, directory, name):
    fake = types.ModuleType("boto3")
    fake.client = lambda *a, **k: (_ for _ in ()).throw(AssertionError("unexpected AWS client"))
    monkeypatch.setitem(sys.modules, "boto3", fake)
    spec = importlib.util.spec_from_file_location(name, CORE / directory / "handler.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def sub(monkeypatch):
    m = _load(monkeypatch, "travel-alerts-subscribe", "alerts_subscribe_t")
    m._ddb, m._ses = FakeDDB(), FakeSES()
    m._pepper_cache["v"] = PEPPER.encode()
    monkeypatch.setenv("TRAVEL_ALERTS_ENABLED", "true")
    return m


@pytest.fixture
def conf(monkeypatch):
    m = _load(monkeypatch, "travel-alerts-confirm", "alerts_confirm_t")
    m._ddb = FakeDDB()
    monkeypatch.setenv("TRAVEL_ALERTS_ENABLED", "true")
    return m


@pytest.fixture
def unsub(monkeypatch):
    m = _load(monkeypatch, "travel-alerts-unsubscribe", "alerts_unsub_t")
    m._ddb = FakeDDB()
    m._pepper_cache["v"] = PEPPER.encode()
    return m


@pytest.fixture
def run(monkeypatch):
    m = _load(monkeypatch, "travel-alerts-run", "alerts_run_t")
    m._ddb, m._ses = FakeDDB(), FakeSES()
    m._cache[m.PEPPER_SECRET] = PEPPER
    m._cache[m.AMADEUS_SECRET] = "k"
    monkeypatch.setenv("TRAVEL_ALERTS_ENABLED", "true")
    return m


def _day(offset=10):
    return (dt.datetime.now(dt.timezone.utc).date() + dt.timedelta(days=offset)).isoformat()


def _body(**over):
    body = {"email": "Person@Example.com", "origins": ["DEL", "BOM"], "destinations": ["BOM", "DEL"],
            "dates": [_day(10), _day(17)], "adults": 1, "children": 0, "infants": 0, "cabin": "ECONOMY",
            "currency": "INR", "threshold": 8000, "consent": True, "consentVersion": "TRAVEL-ALERT-EMAIL-v1"}
    body.update(over)
    return body


def _post(body, origin="https://wecare.digital", path="/travel/alerts"):
    return {"rawPath": path, "headers": {"origin": origin} if origin else {},
            "requestContext": {"http": {"method": "POST", "sourceIp": "198.51.100.4"}}, "body": json.dumps(body)}


def _get(path, token=None, method="GET", body=None, headers=None):
    event = {"rawPath": path, "headers": headers or {}, "requestContext": {"http": {"method": method}},
             "queryStringParameters": {"t": token} if token else None}
    if body is not None:
        event["body"] = body
    return event


# ---- subscribe ----
def test_status_reports_flag_and_is_false_by_default(sub, monkeypatch):
    status = _get("/travel/alerts/status")
    assert json.loads(sub.handler(status, None)["body"]) == {"enabled": True}
    monkeypatch.delenv("TRAVEL_ALERTS_ENABLED")
    assert json.loads(sub.handler(status, None)["body"]) == {"enabled": False}


def test_flag_off_post_is_404_and_makes_no_aws_call(sub, monkeypatch):
    monkeypatch.delenv("TRAVEL_ALERTS_ENABLED")
    assert sub.handler(_post(_body()), None)["statusCode"] == 404
    assert sub._ddb.calls == [] and sub._ses.sent == []


def test_cross_origin_post_is_refused_before_any_write(sub):
    assert sub.handler(_post(_body(), origin="https://evil.example"), None)["statusCode"] == 403
    assert sub.handler(_post(_body(), origin=""), None)["statusCode"] == 403
    assert sub._ddb.calls == []


@pytest.mark.parametrize("over", [
    {"consent": False}, {"consent": "true"}, {"consentVersion": "old"}, {"email": "nope"}, {"email": "a..b@c.in"},
    {"threshold": 0}, {"threshold": 12.5}, {"threshold": True}, {"threshold": 10_000_001}, {"currency": "XXX"},
    {"cabin": "SEAT"}, {"origins": ["DEL", "DEL"], "destinations": ["DEL", "BOM"]},
    {"dates": ["2001-01-01", "2001-01-08"]}, {"dates": [_day(400), _day(401)]}, {"dates": [_day(20), _day(10)]},
    {"origins": ["DEL"]}, {"adults": 0}, {"adults": 1, "infants": 2}, {"origins": ["DE1", "BOM"]}])
def test_invalid_input_is_rejected_without_a_write(sub, over):
    assert sub.handler(_post(_body(**over)), None)["statusCode"] == 400
    assert "put_item" not in sub._ddb.names() and sub._ses.sent == []


def test_oversize_and_bad_json_bodies(sub):
    big = _post(_body())
    big["body"] = "x" * 3000
    assert sub.handler(big, None)["statusCode"] == 413
    junk = _post(_body())
    junk["body"] = "{"
    assert sub.handler(junk, None)["statusCode"] == 400


def test_success_stores_pending_search_and_consent_and_mails_confirmation(sub, caplog):
    caplog.set_level(logging.INFO)
    reply = sub.handler(_post(_body()), None)
    assert reply["statusCode"] == 202 and json.loads(reply["body"]) == {"status": "check_email"}
    item = next(iter(sub._ddb.items.values()))
    assert item["status"]["S"] == "PENDING"
    assert item["email"]["S"] == "person@example.com"
    assert item["consentVersion"]["S"] == sub.CONSENT_VERSION and item["consentText"]["S"] == sub.CONSENT_TEXT
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", item["consentAt"]["S"])
    assert item["channel"]["S"] == "email" and item["threshold"]["N"] == "8000"
    assert not [k for k in item if re.search("price|fare|total", k, re.I)]
    ttl, expiry = int(item["expiresAt"]["N"]), int(item["alertExpiresAt"]["N"])
    assert ttl - expiry == sub.TTL_GRACE_SECONDS and 0 < expiry - __import__("time").time() <= 24 * 3600 + 5
    (mail,) = sub._ses.sent
    assert mail["Destination"]["ToAddresses"] == ["person@example.com"]
    assert mail["ConfigurationSetName"] == "wecare-digital" and "one@wecare.digital" in mail["FromEmailAddress"]
    text = mail["Content"]["Simple"]["Body"]["Text"]["Data"]
    link = re.search(r"https://wecare\.digital/api/travel/alerts/confirm\?t=(\S+)", text).group(1)
    key, alert_id, secret = link.split(".")
    assert hashlib.sha256(secret.encode()).hexdigest() == item["confirmHash"]["S"]
    assert secret not in json.dumps(item) and link not in json.dumps(item)
    assert "/travel/alerts/unsubscribe?t=" in text
    headers = {h["Name"]: h["Value"] for h in mail["Content"]["Simple"]["Headers"]}
    assert headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert headers["List-Unsubscribe"].startswith("<https://wecare.digital/api/travel/alerts/unsubscribe?t=")
    logged = caplog.text
    assert "example.com" not in logged and "198.51.100.4" not in logged and secret not in logged and "8000" not in logged


def test_full_address_and_repeat_search_get_the_same_reply_and_no_mail(sub):
    s = sub.validate(_body())
    full = [{"alertId": {"S": str(i)}, "searchHash": {"S": f"h{i}"}, "status": {"S": "ACTIVE"},
             "alertExpiresAt": {"N": str(2**31)}} for i in range(3)]
    sub._ddb.query_items = full
    assert sub.handler(_post(_body()), None)["statusCode"] == 202
    sub._ddb.query_items = [{"alertId": {"S": "x"}, "searchHash": {"S": sub.search_hash(s)}, "status": {"S": "PENDING"},
                             "alertExpiresAt": {"N": str(2**31)}}]
    assert sub.handler(_post(_body(threshold=5000)), None)["statusCode"] == 202
    assert "put_item" not in sub._ddb.names() and sub._ses.sent == []


def test_expired_or_unsubscribed_rows_do_not_count_toward_three(sub):
    old = [{"alertId": {"S": str(i)}, "searchHash": {"S": f"h{i}"}, "status": {"S": s},
            "alertExpiresAt": {"N": str(2**31 if s != "ACTIVE" else 5)}} for i, s in enumerate(["UNSUBSCRIBED", "EXPIRED", "ACTIVE"])]
    sub._ddb.query_items = old
    assert sub.handler(_post(_body()), None)["statusCode"] == 202
    assert len(sub._ses.sent) == 1


def test_caps_fail_closed(sub, monkeypatch):
    sub._ddb.fail_counter = True
    assert sub.handler(_post(_body()), None)["statusCode"] == 503
    assert sub._ses.sent == [] and "put_item" not in sub._ddb.names()
    sub._ddb.fail_counter = False
    monkeypatch.setenv("TRAVEL_ALERTS_IP_PER_MINUTE", "1")
    assert sub.handler(_post(_body()), None)["statusCode"] == 202
    limited = sub.handler(_post(_body(threshold=7000)), None)
    assert limited["statusCode"] == 429 and "Retry-After" in limited["headers"]


def test_per_address_daily_cap_counts_the_hashed_key(sub, monkeypatch):
    monkeypatch.setenv("TRAVEL_ALERTS_IP_PER_MINUTE", "99")
    codes = [sub.handler(_post(_body(threshold=1000 + i)), None)["statusCode"] for i in range(4)]
    assert codes[-1] == 429
    assert not any("person@example.com" in k for k in sub._ddb.counters)


def test_ses_failure_removes_the_pending_row_and_leaks_nothing(sub, caplog):
    caplog.set_level(logging.INFO)
    sub._ses.fail = True
    assert sub.handler(_post(_body()), None)["statusCode"] == 503
    assert sub._ddb.items == {}
    assert "example.com" not in caplog.text


def test_unsubscribe_token_from_subscribe_is_accepted_by_unsubscribe(sub, unsub, monkeypatch):
    key = sub.email_key("a@b.in")
    token = sub.unsubscribe_token(key, "a" * 32)
    unsub._pepper_cache["v"] = PEPPER.encode()
    assert unsub.TOKEN.match(token)
    reply = unsub.handler(_get("/travel/alerts/unsubscribe", token), None)
    assert reply["statusCode"] == 200


def test_trusted_proxy_peer_uses_rightmost_untrusted_forwarded_address(sub, monkeypatch):
    monkeypatch.setenv("TRAVEL_TRUSTED_PROXY_CIDRS", "3.232.32.124/32,10.0.0.0/8")
    event = {"headers": {"x-forwarded-for": "9.9.9.9, 203.0.113.7"},
             "requestContext": {"http": {"sourceIp": "3.232.32.124"}}}
    assert sub._client_ip(event) == "203.0.113.7"
    event["requestContext"]["http"]["sourceIp"] = "198.51.100.9"
    assert sub._client_ip(event) == "198.51.100.9"


# ---- confirm ----
def _pending(conf, secret="b" * 32, **over):
    key, alert_id = "c" * 32, "d" * 32
    item = {"emailKey": {"S": key}, "alertId": {"S": alert_id}, "status": {"S": "PENDING"},
            "confirmHash": {"S": hashlib.sha256(secret.encode()).hexdigest()},
            "dates": {"S": f"{_day(60)},{_day(67)}"}, "alertExpiresAt": {"N": str(2**31)}}
    item.update(over)
    conf._ddb.items[(key, alert_id)] = item
    return f"{key}.{alert_id}.{secret}"


def test_confirm_get_shows_a_button_and_changes_nothing(conf):
    token = _pending(conf)
    reply = conf.handler(_get("/travel/alerts/confirm", token), None)
    assert reply["statusCode"] == 200 and 'method="post"' in reply["body"] and token in reply["body"]
    assert "update_item" not in conf._ddb.names()
    assert reply["headers"]["Cache-Control"] == "no-store" and reply["headers"]["Referrer-Policy"] == "no-referrer"


def test_confirm_post_activates_for_30_days_and_drops_the_secret(conf):
    token = _pending(conf)
    reply = conf.handler(_get("/travel/alerts/confirm", token, method="POST"), None)
    assert reply["statusCode"] == 200
    (kw,) = [c[1] for c in conf._ddb.calls if c[0] == "update_item"]
    assert "REMOVE confirmHash" in kw["UpdateExpression"] and kw["ExpressionAttributeValues"][":active"] == {"S": "ACTIVE"}
    now = __import__("time").time()
    exp = int(kw["ExpressionAttributeValues"][":exp"]["N"])
    assert abs(exp - (now + 30 * 86400)) < 5
    assert int(kw["ExpressionAttributeValues"][":ttl"]["N"]) - exp == conf.TTL_GRACE_SECONDS


def test_confirm_expires_at_departure_when_sooner_than_30_days(conf):
    token = _pending(conf, dates={"S": f"{_day(5)},{_day(12)}"})
    conf.handler(_get("/travel/alerts/confirm", token, method="POST"), None)
    (kw,) = [c[1] for c in conf._ddb.calls if c[0] == "update_item"]
    departure = int(dt.datetime.fromisoformat(_day(5)).replace(tzinfo=dt.timezone.utc).timestamp())
    assert int(kw["ExpressionAttributeValues"][":exp"]["N"]) == departure


def test_confirm_post_accepts_a_form_body_and_base64(conf):
    token = _pending(conf)
    form = base64.b64encode(urllib.parse.urlencode({"t": token}).encode()).decode()
    event = _get("/travel/alerts/confirm", None, method="POST", body=form)
    event["isBase64Encoded"] = True
    assert conf.handler(event, None)["statusCode"] == 200


@pytest.mark.parametrize("mutate", [
    lambda t: t[:-1] + ("0" if t[-1] != "0" else "1"), lambda t: "junk", lambda t: t.replace(".", "-")])
def test_confirm_rejects_wrong_or_malformed_tokens(conf, mutate):
    token = _pending(conf)
    assert conf.handler(_get("/travel/alerts/confirm", mutate(token), method="POST"), None)["statusCode"] == 400
    assert "update_item" not in conf._ddb.names()


def test_confirm_rejects_late_used_and_unknown(conf):
    late = _pending(conf, alertExpiresAt={"N": "5"})
    assert conf.handler(_get("/travel/alerts/confirm", late, method="POST"), None)["statusCode"] == 400
    used = _pending(conf, status={"S": "ACTIVE"})
    assert conf.handler(_get("/travel/alerts/confirm", used, method="POST"), None)["statusCode"] == 400
    unknown = "e" * 32 + "." + "f" * 32 + "." + "0" * 32
    assert conf.handler(_get("/travel/alerts/confirm", unknown, method="POST"), None)["statusCode"] == 400
    assert "update_item" not in conf._ddb.names()


def test_confirm_race_loser_is_rejected_and_flag_off_is_404(conf, monkeypatch):
    token = _pending(conf)
    conf._ddb.cond_fail = True
    assert conf.handler(_get("/travel/alerts/confirm", token, method="POST"), None)["statusCode"] == 400
    monkeypatch.delenv("TRAVEL_ALERTS_ENABLED")
    assert conf.handler(_get("/travel/alerts/confirm", token, method="POST"), None)["statusCode"] == 404


def test_confirm_post_from_another_origin_is_refused(conf):
    token = _pending(conf)
    event = _get("/travel/alerts/confirm", token, method="POST", headers={"origin": "https://evil.example"})
    assert conf.handler(event, None)["statusCode"] == 403


# ---- unsubscribe ----
def _unsub_token(unsub, key="a" * 32, alert_id="b" * 32):
    return f"{key}.{alert_id}.{unsub._mac('unsub', key, alert_id)[:32]}"


def test_unsubscribe_works_with_the_flag_off_and_clears_the_search_but_keeps_consent(unsub, monkeypatch):
    monkeypatch.delenv("TRAVEL_ALERTS_ENABLED", raising=False)
    reply = unsub.handler(_get("/travel/alerts/unsubscribe", _unsub_token(unsub)), None)
    assert reply["statusCode"] == 200
    (kw,) = [c[1] for c in unsub._ddb.calls if c[0] == "update_item"]
    removed = kw["UpdateExpression"].split("REMOVE")[1]
    for field in ("email", "threshold", "origins", "dates", "searchHash"):
        assert field in removed
    assert "consentVersion" not in removed and "consentAt" not in removed
    assert kw["ExpressionAttributeValues"][":u"] == {"S": "UNSUBSCRIBED"}


def test_unsubscribe_one_click_post_and_repeat_click(unsub):
    token = _unsub_token(unsub)
    event = _get("/travel/alerts/unsubscribe", token, method="POST", body="List-Unsubscribe=One-Click")
    assert unsub.handler(event, None)["statusCode"] == 200
    unsub._ddb.cond_fail = True  # row already gone
    assert unsub.handler(_get("/travel/alerts/unsubscribe", token), None)["statusCode"] == 200


@pytest.mark.parametrize("token", ["", "junk", "a" * 32 + "." + "b" * 32 + "." + "0" * 32])
def test_unsubscribe_rejects_a_bad_mac_without_a_write(unsub, token):
    assert unsub.handler(_get("/travel/alerts/unsubscribe", token or None), None)["statusCode"] == 400
    assert unsub._ddb.calls == []


def test_unsubscribe_post_from_another_origin_is_refused(unsub):
    event = _get("/travel/alerts/unsubscribe", _unsub_token(unsub), method="POST", headers={"origin": "https://evil.example"})
    assert unsub.handler(event, None)["statusCode"] == 403


# ---- runner ----
def _alert(run, n=1, threshold=8000, search_hash="s1", **over):
    base = {"emailKey": "a" * 32, "alertId": f"{n:032x}", "status": "ACTIVE", "email": f"u{n}@example.com",
            "searchHash": search_hash, "origins": "DEL,BOM", "destinations": "BOM,DEL", "dates": "2999-01-01,2999-01-08",
            "adults": 1, "children": 0, "infants": 0, "cabin": "ECONOMY", "currency": "INR", "threshold": threshold,
            "alertExpiresAt": 2**31, "notifyCount": 0}
    base.update(over)
    return {k: ({"S": v} if isinstance(v, str) else {"N": str(v)}) for k, v in base.items()}


def _upstream(run, monkeypatch, replies):
    calls = []

    def fake(path):
        calls.append(path)
        return replies[min(len(calls), len(replies)) - 1]
    monkeypatch.setattr(run, "_get", fake)
    return calls


def _offer(total, currency="INR"):
    return {"results": [{"fare": {"currency": currency, "itinerary_price": {"total_fare": total}}}], "errors": {}}


def test_runner_failure_keeps_private_data_out_of_runtime_logs(run, monkeypatch, caplog, capsys):
    import traceback

    def fail(**kwargs):
        raise ValueError("visitor@example.com +12025550123 private itinerary")

    monkeypatch.setattr(run, "run", fail)
    with pytest.raises(RuntimeError, match="^Travel alert run failed$") as caught:
        run.handler({}, None)

    output = capsys.readouterr()
    logged = caplog.text + output.out + output.err + "".join(traceback.format_exception(caught.value))
    assert "travel_alerts_error" in logged and "ValueError" in logged
    assert caught.value.__context__ is None
    for private in ("visitor@example.com", "+12025550123", "private itinerary"):
        assert private not in logged


def test_runner_is_a_no_op_with_the_flag_off(run, monkeypatch):
    monkeypatch.delenv("TRAVEL_ALERTS_ENABLED")
    assert run.handler({}, None) == {"status": "disabled"}
    assert run._ddb.calls == []


def test_upstream_query_is_one_result_with_an_explicit_currency(run):
    q = run.search_query(run._plain(_alert(run)))
    assert "number_of_results=1" in q and "currency=INR" in q and "flow=NETWORK" in q and "disable_deep_links=TRUE" in q
    assert "AUTO" not in q


def test_lowest_fare_ignores_other_currencies_and_junk(run):
    body = {"results": [{"fare": {"currency": "USD", "itinerary_price": {"total_fare": 1}}},
                        {"fare": {"currency": "INR", "itinerary_price": {"total_fare": "5"}}},
                        {"fare": {"currency": "INR", "itinerary_price": {"total_fare": 7000}}},
                        {"fare": {"currency": "INR", "itinerary_price": {"total_fare": 6500.5}}}, None]}
    assert run.lowest_fare(body, "INR") == 6500.5
    assert run.lowest_fare({"results": []}, "INR") is None and run.lowest_fare(None, "INR") is None


def test_one_call_per_distinct_search_and_mail_has_no_price(run, monkeypatch, caplog):
    caplog.set_level(logging.INFO)
    run._ddb.scan_items = [_alert(run, 1, 8000), _alert(run, 2, 5000), _alert(run, 3, 9000, search_hash="s2")]
    calls = _upstream(run, monkeypatch, [(200, _offer(6543.21), None)])
    stats = run.run(sleep=lambda s: None)
    assert len(calls) == 2 and stats["searches"] == 2
    assert stats["notified"] == 2  # u1 (8000) and u3 (9000); u2 (5000) stays quiet
    addresses = sorted(m["Destination"]["ToAddresses"][0] for m in run._ses.sent)
    assert addresses == ["u1@example.com", "u3@example.com"]
    for mail in run._ses.sent:
        blob = json.dumps(mail)
        assert "6543" not in blob and "6,543" not in blob
        assert "https://wecare.digital/elsewhere/flight/" in blob and "List-Unsubscribe" in blob
        assert re.search(r"/travel/alerts/unsubscribe\?t=[0-9a-f]{32}\.[0-9a-f]{32}\.[0-9a-f]{32}", blob)
    updates = [c[1] for c in run._ddb.calls if c[0] == "update_item" and "nextNotifyAfter" in c[1].get("UpdateExpression", "")]
    assert len(updates) == 2 and not any("6543" in json.dumps(u) for u in updates)
    assert "6543" not in caplog.text and "example.com" not in caplog.text


def test_equal_to_threshold_does_not_alert(run, monkeypatch):
    run._ddb.scan_items = [_alert(run, 1, 8000)]
    _upstream(run, monkeypatch, [(200, _offer(8000), None)])
    assert run.run(sleep=lambda s: None)["notified"] == 0


def test_recently_notified_alerts_are_skipped_without_a_call(run, monkeypatch):
    now = 1_700_000_000
    run._ddb.scan_items = [_alert(run, 1, nextNotifyAfter=now + 1000)]
    calls = _upstream(run, monkeypatch, [(200, _offer(1), None)])
    assert run.run(now=now, sleep=lambda s: None)["searches"] == 0 and calls == []


def test_expired_and_exhausted_alerts_are_retired_and_pending_in_window_is_left(run, monkeypatch):
    now = 1_700_000_000
    run._ddb.scan_items = [_alert(run, 1, alertExpiresAt=now - 1), _alert(run, 2, notifyCount=3),
                           _alert(run, 3, status="PENDING", alertExpiresAt=now + 3600),
                           _alert(run, 4, status="PENDING", alertExpiresAt=now - 5)]
    calls = _upstream(run, monkeypatch, [(200, _offer(1), None)])
    stats = run.run(now=now, sleep=lambda s: None)
    assert stats["retired"] == 3 and calls == []
    retired = [c[1] for c in run._ddb.calls if c[0] == "update_item" and "REMOVE email" in c[1].get("UpdateExpression", "")]
    assert len(retired) == 3 and all(":s" in r["ExpressionAttributeValues"] for r in retired)


def test_budget_stops_at_80_percent_of_the_shared_cap_before_any_call(run, monkeypatch):
    monkeypatch.setenv("TRAVEL_DAILY_GLOBAL_CAP", "100")
    run._ddb.shared_used = 80
    run._ddb.scan_items = [_alert(run, 1)]
    calls = _upstream(run, monkeypatch, [(200, _offer(1), None)])
    stats = run.run(sleep=lambda s: None)
    assert calls == [] and stats["stopped"] == "shared_80" and stats["searches"] == 0


def test_own_usage_counts_toward_the_80_percent_line(run, monkeypatch):
    monkeypatch.setenv("TRAVEL_DAILY_GLOBAL_CAP", "100")
    run._ddb.shared_used = 77
    run._ddb.scan_items = [_alert(run, n, search_hash=f"s{n}") for n in range(1, 6)]
    calls = _upstream(run, monkeypatch, [(200, _offer(99999), None)])
    stats = run.run(sleep=lambda s: None)
    assert len(calls) == 2 and stats["stopped"] == "shared_80"  # 77+1, 77+2 pass; 77+3 reaches 80


def test_own_daily_cap_stops_the_run(run, monkeypatch):
    monkeypatch.setenv("TRAVEL_ALERTS_DAILY_CAP", "2")
    run._ddb.scan_items = [_alert(run, n, search_hash=f"s{n}") for n in range(1, 6)]
    calls = _upstream(run, monkeypatch, [(200, _offer(99999), None)])
    stats = run.run(sleep=lambda s: None)
    assert len(calls) == 2 and stats["stopped"] == "own_cap"


def test_unreadable_budget_counter_fails_closed(run, monkeypatch):
    run._ddb.fail_counter = True
    run._ddb.scan_items = [_alert(run, 1)]
    calls = _upstream(run, monkeypatch, [(200, _offer(1), None)])
    assert run.run(sleep=lambda s: None)["stopped"] == "unavailable" and calls == []


def test_429_backs_off_then_succeeds_and_each_try_spends_budget(run, monkeypatch):
    run._ddb.scan_items = [_alert(run, 1)]
    calls = _upstream(run, monkeypatch, [(429, {}, "1"), (429, {}, None), (200, _offer(100), None)])
    waits = []
    stats = run.run(sleep=waits.append)
    assert len(calls) == 3 and stats["notified"] == 1
    assert waits == [2.0, 5.0]  # Retry-After below the floor never shortens the backoff
    assert run._ddb.counters[f"travel-alerts:run:{__import__('datetime').datetime.now(dt.timezone.utc):%Y%m%d}"] == 3


def test_retry_after_is_capped_at_30_seconds(run, monkeypatch):
    run._ddb.scan_items = [_alert(run, 1)]
    _upstream(run, monkeypatch, [(429, {}, "9999"), (200, _offer(100), None)])
    waits = []
    run.run(sleep=waits.append)
    assert waits == [30.0]


def test_error_126_and_123_without_offers_are_rate_limits_but_partial_123_is_not(run):
    assert run._rate_limited(200, {"results": [], "errors": {"*": "126 - Rate limit reached"}})
    assert run._rate_limited(200, {"results": [], "errors": {"AI": "123 - Rate limit"}})
    assert not run._rate_limited(200, {"results": [{"x": 1}], "errors": {"AI": "123 - Rate limit"}})
    assert not run._rate_limited(200, {"results": [], "errors": {"AI": "120 - No flight"}})
    assert not run._rate_limited(500, {})


def test_three_rate_limited_searches_end_the_run(run, monkeypatch):
    run._ddb.scan_items = [_alert(run, n, search_hash=f"s{n}") for n in range(1, 8)]
    calls = _upstream(run, monkeypatch, [(429, {}, None)])
    stats = run.run(sleep=lambda s: None)
    assert stats["stopped"] == "rate_limited" and stats["notified"] == 0
    assert len(calls) == 3 * (len(run.BACKOFF_SECONDS) + 1)


def test_upstream_error_or_no_offer_sends_nothing(run, monkeypatch):
    run._ddb.scan_items = [_alert(run, 1), _alert(run, 2, search_hash="s2")]
    _upstream(run, monkeypatch, [(502, {}, None), (200, {"results": [], "errors": {}}, None)])
    assert run.run(sleep=lambda s: None)["notified"] == 0 and run._ses.sent == []


def test_a_failed_send_does_not_mark_the_alert_notified(run, monkeypatch):
    run._ddb.scan_items = [_alert(run, 1)]
    _upstream(run, monkeypatch, [(200, _offer(1), None)])
    run._ses.fail = True
    assert run.run(sleep=lambda s: None)["notified"] == 0
    assert not [c for c in run._ddb.calls if "nextNotifyAfter" in c[1].get("UpdateExpression", "")]


def test_run_stops_when_lambda_time_is_nearly_gone(run, monkeypatch):
    run._ddb.scan_items = [_alert(run, 1)]
    calls = _upstream(run, monkeypatch, [(200, _offer(1), None)])
    assert run.run(sleep=lambda s: None, deadline_ok=lambda: False)["stopped"] == "time" and calls == []


# ---- the four copies agree ----
def test_shared_constants_do_not_drift_between_handlers(monkeypatch):
    sub = _load(monkeypatch, "travel-alerts-subscribe", "d1")
    run = _load(monkeypatch, "travel-alerts-run", "d2")
    unsub = _load(monkeypatch, "travel-alerts-unsubscribe", "d3")
    conf = _load(monkeypatch, "travel-alerts-confirm", "d4")
    for module in (sub, run, unsub, conf):
        assert module.ALERTS_TABLE == "stack-wecare-digital-TravelAlerts" and module.SITE == "https://wecare.digital"
    assert sub.PEPPER_SECRET == run.PEPPER_SECRET == unsub.PEPPER_SECRET
    assert sub.TTL_GRACE_SECONDS == run.TTL_GRACE_SECONDS == conf.TTL_GRACE_SECONDS
    assert sub.ALERT_LIFETIME_DAYS == conf.ALERT_LIFETIME_DAYS == 30
    assert sub.route_text(["DEL", "BOM"], ["BOM", "DEL"]) == run.route_text(["DEL", "BOM"], ["BOM", "DEL"])
    sub._pepper_cache["v"] = PEPPER.encode()
    run._cache[run.PEPPER_SECRET] = PEPPER
    assert sub.unsubscribe_token("a" * 32, "b" * 32) == run.unsubscribe_token("a" * 32, "b" * 32)
    for module in (sub, run, conf):
        assert os_flag_default_off(module)
    assert not hasattr(unsub, "_enabled")  # unsubscribe must not depend on the flag


def os_flag_default_off(module):
    import os
    os.environ.pop("TRAVEL_ALERTS_ENABLED", None)
    return module._enabled() is False


def test_handlers_import_only_stdlib_and_boto3():
    stdlib = set(sys.stdlib_module_names) | {"boto3"}
    for directory in ("travel-alerts-subscribe", "travel-alerts-confirm", "travel-alerts-unsubscribe", "travel-alerts-run"):
        source = (CORE / directory / "handler.py").read_text()
        for name in re.findall(r"^(?:import|from) ([A-Za-z_0-9]+)", source, re.M):
            assert name in stdlib, (directory, name)
        assert not re.search(r"razorpay|checkout|payment", source, re.I)


# ---- deploy script plan ----
@pytest.fixture
def deploy(monkeypatch):
    fake = types.ModuleType("boto3")
    fake.client = lambda *a, **k: (_ for _ in ()).throw(AssertionError("dry run must make no AWS client"))
    monkeypatch.setitem(sys.modules, "boto3", fake)
    spec = importlib.util.spec_from_file_location("deploy_alerts_t", ROOT / "scripts/deploy_travel_alerts.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_default_and_dry_run_make_no_aws_call_and_print_the_plan(deploy, capsys):
    assert deploy.main([]) == 0
    assert deploy.main(["--dry-run"]) == 0
    assert deploy.main(["--rollback"]) == 0  # still a plan without --apply
    out = capsys.readouterr().out
    assert "no AWS call made" in out and "TRAVEL_ALERTS_ENABLED=false" in out and "DISABLED" in out


def test_apply_and_dry_run_are_exclusive(deploy):
    with pytest.raises(SystemExit):
        deploy.main(["--apply", "--dry-run"])


def test_flag_is_false_unless_asked_and_the_pepper_is_not_in_confirm(deploy):
    for key in deploy.FUNCTIONS:
        assert deploy.environment(key, False)["TRAVEL_ALERTS_ENABLED"] == "false"
        assert deploy.environment(key, True)["TRAVEL_ALERTS_ENABLED"] == "true"
    assert "TRAVEL_ALERTS_PEPPER_SECRET" not in deploy.environment("confirm", False)
    assert "TRAVEL_TRUSTED_PROXY_CIDRS" in deploy.environment("subscribe", False)


def test_policies_are_scoped(deploy):
    for key in deploy.FUNCTIONS:
        policy = deploy.role_policy(key, {deploy.PEPPER_SM_NAME: "arn:aws:kms:us-east-1:775261844268:key/abc"})
        for st in policy["Statement"]:
            actions = st["Action"] if isinstance(st["Action"], list) else [st["Action"]]
            resources = st["Resource"] if isinstance(st["Resource"], list) else [st["Resource"]]
            assert not any(a.endswith("*") for a in actions), (key, st)
            assert "*" != resources[0] and all("775261844268" in r for r in resources), (key, st)
    actions = lambda k: {a for st in deploy.role_policy(k)["Statement"] for a in ([st["Action"]] if isinstance(st["Action"], str) else st["Action"])}
    assert "ses:SendEmail" not in actions("confirm") | actions("unsubscribe")
    assert not [a for a in actions("confirm") if a.startswith("secretsmanager")]
    assert "dynamodb:Scan" in actions("run") and "dynamodb:Scan" not in actions("subscribe")
    assert "dynamodb:DeleteItem" not in actions("run") | actions("confirm") | actions("unsubscribe")
    ses = [st for st in deploy.role_policy("subscribe")["Statement"] if st["Action"] == "ses:SendEmail"][0]
    assert ses["Condition"] == {"StringEquals": {"ses:FromAddress": "one@wecare.digital"}}
    rate = [st for st in deploy.role_policy("run")["Statement"] if st["Sid"] == "RateCounters"][0]
    assert set(rate["Action"]) == {"dynamodb:GetItem", "dynamodb:UpdateItem"}


def test_table_has_composite_key_sse_and_no_ttl_flag_without_create(deploy):
    spec = deploy.table_spec()
    assert [k["AttributeName"] for k in spec["KeySchema"]] == ["emailKey", "alertId"]
    assert spec["SSESpecification"] == {"Enabled": True}
    assert "GlobalSecondaryIndexes" not in spec


def test_routes_are_new_alert_routes_only(deploy, monkeypatch):
    flights = (ROOT / "scripts/deploy_travel_flights.py").read_text()
    existing = set(re.findall(r'"((?:GET|POST|OPTIONS) /travel/[^"]+)"', flights))
    assert not existing & set(deploy.route_keys())
    assert all(r.split(" ", 1)[1].startswith("/travel/alerts") for r in deploy.route_keys())
    assert deploy.RULE_SCHEDULE == "cron(30 3 * * ? *)"


def test_no_secret_value_or_account_credential_is_in_the_new_files():
    paths = [CORE / d / "handler.py" for d in ("travel-alerts-subscribe", "travel-alerts-confirm",
                                                "travel-alerts-unsubscribe", "travel-alerts-run")]
    paths += [ROOT / "scripts/deploy_travel_alerts.py", ROOT / "docs/design/travel-price-alerts.md"]
    for path in paths:
        text = path.read_text()
        assert not re.search(r"AKIA[0-9A-Z]{16}|aws_secret_access_key|-----BEGIN", text), path


def test_airport_marker_is_accepted_and_kept(sub):
    body = _body(origins=["LCY+"], destinations=["CDG"], dates=[_day()])
    cleaned = sub.validate(body)
    assert cleaned["origins"] == ["LCY+"]
    assert sub.route_text(cleaned["origins"], cleaned["destinations"]) == "LCY to CDG"


def test_airport_marker_reaches_upstream_as_percent_2b(run):
    q = run.search_query({"origins": "LCY+,CDG", "destinations": "CDG,LCY+", "dates": "2027-01-28,2027-02-04",
                          "adults": 1, "children": 0, "infants": 0, "cabin": "ECONOMY", "currency": "INR"})
    assert "origins=LCY%2B,CDG" in q and "destinations=CDG,LCY%2B" in q and "+" not in q.split("?", 1)[1]


def test_alert_mail_links_back_to_the_search(run):
    a = {"origins": "DEL,BOM+", "destinations": "BOM+,DEL", "dates": "2027-01-28,2027-02-04",
         "adults": 2, "children": 1, "infants": 0, "cabin": "BUSINESS", "currency": "INR"}
    link = run.search_link(a)
    assert link == "https://wecare.digital/elsewhere/flight/?s=r~DEL-bom-20270128_bom-DEL-20270204~2.1.0.0~B"
    msg = run.alert_message(a, "https://wecare.digital/u?t=x")["Simple"]
    assert link in msg["Body"]["Text"]["Data"] and link in msg["Body"]["Html"]["Data"]
    assert "DEL to BOM and back" in msg["Body"]["Text"]["Data"]


def test_alert_link_falls_back_to_bare_page(run):
    assert run.search_link({"origins": "DEL", "destinations": "BOM,GOI", "dates": "2027-01-28"}) == run.SEARCH_PAGE
    assert run.search_link({}) == run.SEARCH_PAGE


class _AliasLam:
    class exceptions:
        class ResourceNotFoundException(Exception):
            pass

    def __init__(self, alias="1", served_sha="old", latest_sha="new"):
        self.alias, self.served, self.latest, self.published, self.moved = alias, served_sha, latest_sha, [], []

    def get_alias(self, FunctionName, Name):
        if self.alias is None:
            raise self.exceptions.ResourceNotFoundException()
        return {"FunctionVersion": self.alias}

    def get_function_configuration(self, FunctionName, Qualifier=None):
        sha = self.served if Qualifier else self.latest
        return {"CodeSha256": sha, "Environment": {"Variables": {"A": "1"}}, "Role": "r"}

    def publish_version(self, FunctionName, CodeSha256):
        self.published.append(CodeSha256)
        return {"Version": "2"}

    def update_alias(self, FunctionName, Name, FunctionVersion):
        self.moved.append(FunctionVersion)


def _deploy_module():
    spec = importlib.util.spec_from_file_location("deploy_alerts_alias_t", ROOT / "scripts/deploy_travel_alerts.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_deploy_moves_live_alias_to_new_code():
    lam = _AliasLam()
    _deploy_module().move_live_alias(lam, "wecare-travel-alerts-subscribe")
    assert lam.published == ["new"] and lam.moved == ["2"]


def test_deploy_leaves_alias_when_code_unchanged_or_absent():
    same = _AliasLam(served_sha="x", latest_sha="x")
    _deploy_module().move_live_alias(same, "f")
    assert same.published == [] and same.moved == []
    none = _AliasLam(alias=None)
    _deploy_module().move_live_alias(none, "f")
    assert none.published == [] and none.moved == []


def test_whatsapp_setup_requires_fresh_consent_and_no_address(sub, monkeypatch):
    monkeypatch.setenv("TRAVEL_ALERTS_CHANNEL", "whatsapp_fare")
    assert json.loads(sub.handler(_get("/travel/alerts/status"), None)["body"])["channel"] == "whatsapp_fare"
    assert sub.handler(_post(_body()), None)["statusCode"] == 400
    body = _body(channel="whatsapp_fare", consentVersion=sub.WA_VERSION, infantSeats=1)
    del body["email"]
    for over in ({"consent": False}, {"phone": "123"}, {"infants": 1}, {"email": "test@example.com"}):
        assert sub.handler(_post(dict(body, **over)), None)["statusCode"] == 400
    response = sub.handler(_post(body), None)
    assert response["statusCode"] == 202
    code = json.loads(response["body"])["code"]
    assert len(code) == 32 and code not in str(sub._ddb.items)
    assert not sub._ses.sent
    assert sub.handler(_post({"waSender": "15550101234", "command": code, "receivedAt": 1}), None)["statusCode"] == 400


def test_wa_activation_stop_and_expiry(sub, monkeypatch):
    from unittest.mock import Mock
    monkeypatch.setenv("TRAVEL_ALERTS_CHANNEL", "whatsapp_fare")
    now = int(sub.time.time()) // 86400 * 86400 + 6 * 3600
    monkeypatch.setattr(sub.time, "time", lambda: now)
    body = _body(channel="whatsapp_fare", consentVersion=sub.WA_VERSION, infantSeats=1)
    del body["email"]
    code = json.loads(sub.handler(_post(body), None)["body"])["code"]
    sub._ddb.transact_write_items = Mock()
    event = {"waSender": "15550101234", "command": code, "receivedAt": now}
    assert sub.handler(event, None)["statusCode"] == 400
    monkeypatch.setenv("TRAVEL_ALERTS_WA_AUDIENCE", event["waSender"])
    assert not json.loads(sub.handler(_get("/travel/alerts/status"), None)["body"])["enabled"]
    assert sub.handler(dict(event, waSender="15550101235"), None)["statusCode"] == 400
    sub._ddb.transact_write_items.assert_not_called()
    assert sub.handler(event, None)["statusCode"] == 200
    tx = sub._ddb.transact_write_items.call_args.kwargs["TransactItems"]
    assert "expiresAt >" in tx[0]["Delete"]["ConditionExpression"]
    row = tx[1]["Put"]["Item"]
    assert row["phone"]["S"] == event["waSender"] and row["infantSeats"]["N"] == "1"
    assert now + 8 * 86400 < int(row["alertExpiresAt"]["N"]) < now + 11 * 86400
    assert "email" not in row and row["channel"]["S"] == "whatsapp_fare"
    assert sub.handler(dict(event, command="STOP FARES"), None)["statusCode"] == 200
    assert sub._ddb.calls[-1][1]["Key"]["emailKey"] == row["emailKey"]
    monkeypatch.setattr(sub.time, "time", lambda: now + 601)
    assert sub.handler(dict(event, receivedAt=now+601), None)["statusCode"] == 400


def test_wa_runner_does_not_use_ses_or_send_after_expiry(run, monkeypatch):
    import io
    from unittest.mock import Mock
    monkeypatch.setenv("TRAVEL_ALERTS_CHANNEL", "whatsapp_fare")
    now = int(run.time.time())
    item = _alert(run, channel="whatsapp_fare", phone="15550101234", consentAt=now-29*86400,
                  consentVersion="TRAVEL-ALERT-WA-30D-v1", revision="r", infantSeats=1)
    del item["email"]
    run._ddb.scan_items = [item]
    client = Mock()
    client.invoke.return_value = {"Payload": io.BytesIO(b'{"statusCode":200}')}
    monkeypatch.setattr(run.boto3, "client", lambda *a, **kw: client)
    calls = _upstream(run, monkeypatch, [(200, _offer(6000), None)])
    monkeypatch.setenv("TRAVEL_ALERTS_WA_AUDIENCE", "15550101235")
    assert run.run(now=now)["searches"] == 0
    client.invoke.assert_not_called()
    monkeypatch.setenv("TRAVEL_ALERTS_WA_AUDIENCE", "15550101234")
    assert run.run(now=now)["notified"] == 1
    assert "infants_with_seat=1" in calls[0]
    payload = json.loads(client.invoke.call_args.kwargs["Payload"])
    assert payload["path"].endswith("/send/template") and "6000" not in str(payload)
    assert not run._ses.sent
    assert json.loads(payload["body"]) == {"to": "15550101234", "phoneId": "1016149501586345",
                                           "templateName": "wecare_flight_fare_alert_v1", "language": "en"}
    item["consentAt"] = {"N": str(now-30*86400)}
    assert run.run(now=now)["notified"] == 0
    client.invoke.assert_called_once()
