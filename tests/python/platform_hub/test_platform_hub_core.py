import json

import pytest

import ph_core as core
from ph_core import AuditLog, Gateway, HubError, NonceStore, PolicyDenied, ToolSpec, object_schema

KEY = bytes(range(32))


def gw(writes=True, key=KEY):
    g = Gateway(approval_key=key, writes_enabled=writes, audit=AuditLog(lambda r: None))
    g.register(ToolSpec("read_it", "t", "r", core.READ, object_schema({}), lambda a: {"ok": 1}))
    g.register(ToolSpec("write_it", "t", "w", core.WRITE, object_schema({"x": {"type": "integer"}}), lambda a: {"wrote": a.get("x")}))
    g.register(ToolSpec("pay_it", "t", "f", core.FINANCIAL, object_schema({}), lambda a: {"paid": True}))
    return g


def test_read_needs_no_approval_and_is_audited():
    g = gw(writes=False)
    assert g.call("owner", "read_it", {}) == {"ok": 1}
    assert g.audit.records[-1]["decision"] == "allowed" and g.audit.records[-1]["outcome"] == "ok"


def test_writes_denied_by_default():
    g = gw(writes=False)
    tok = core.mint_approval(KEY, "write_it", {"x": 1}, "owner")
    with pytest.raises(PolicyDenied, match="read-only"):
        g.call("o", "write_it", {"x": 1}, tok)
    assert g.audit.records[-1]["decision"] == "denied"


def test_write_requires_valid_approval_bound_to_args():
    g = gw()
    with pytest.raises(PolicyDenied, match="missing"):
        g.call("o", "write_it", {"x": 1})
    tok = core.mint_approval(KEY, "write_it", {"x": 1}, "alice")
    with pytest.raises(PolicyDenied, match="does not match"):
        g.call("o", "write_it", {"x": 2}, tok)  # different arguments
    tok = core.mint_approval(KEY, "write_it", {"x": 1}, "alice")
    assert g.call("o", "write_it", {"x": 1}, tok) == {"wrote": 1}
    assert g.audit.records[-1]["approver"] == "alice"


def test_approval_is_single_use():
    g = gw()
    tok = core.mint_approval(KEY, "write_it", {"x": 1}, "alice")
    g.call("o", "write_it", {"x": 1}, tok)
    with pytest.raises(PolicyDenied, match="already used"):
        g.call("o", "write_it", {"x": 1}, tok)


def test_approval_not_valid_for_other_tool_or_key_or_after_expiry():
    tok = core.mint_approval(KEY, "write_it", {}, "a", ttl=60, now=1000)
    with pytest.raises(PolicyDenied):
        core.verify_approval(KEY, tok, "pay_it", {}, NonceStore(), now=1010)
    with pytest.raises(PolicyDenied, match="signature"):
        core.verify_approval(bytes(32), tok, "write_it", {}, NonceStore(), now=1010)
    with pytest.raises(PolicyDenied, match="expired"):
        core.verify_approval(KEY, tok, "write_it", {}, NonceStore(), now=1061)


def test_tampered_token_rejected():
    tok = core.mint_approval(KEY, "write_it", {}, "a")
    body, sig = tok.split(".")
    with pytest.raises(PolicyDenied):
        core.verify_approval(KEY, body + "." + sig[:-2] + "AA", "write_it", {}, NonceStore())


def test_weak_key_and_bad_ttl_refused():
    with pytest.raises(HubError):
        core.mint_approval(b"short", "t", {}, "a")
    with pytest.raises(HubError):
        core.mint_approval(KEY, "t", {}, "a", ttl=3600)


def test_financial_risk_is_gated_like_writes():
    g = gw()
    with pytest.raises(PolicyDenied):
        g.call("o", "pay_it", {})


def test_no_key_means_writes_denied_even_if_enabled():
    g = gw(key=None)
    with pytest.raises(PolicyDenied, match="not configured"):
        g.call("o", "write_it", {}, "x.y")


def test_audit_has_no_arguments_or_secrets():
    g = gw()
    g.register(ToolSpec("sec", "t", "s", core.READ, object_schema({}), lambda a: 1))
    g.call("o", "sec", {"api_key": "SUPERSECRET", "q": "hello"})
    blob = json.dumps(g.audit.records)
    assert "SUPERSECRET" not in blob and "hello" not in blob
    assert g.audit.records[-1]["argsSha256"] == core.args_hash({"api_key": "SUPERSECRET", "q": "hello"})


def test_handler_internal_errors_are_masked():
    g = gw()
    g.register(ToolSpec("boom", "t", "b", core.READ, object_schema({}), lambda a: 1 / 0))
    with pytest.raises(HubError, match="internal error"):
        g.call("o", "boom", {})
    assert g.audit.records[-1]["outcome"] == "error"


def test_redact_nested():
    out = core.redact({"a": {"Authorization": "Bearer x", "ok": 1}, "l": [{"client_secret": "s"}]})
    assert out == {"a": {"Authorization": "[redacted]", "ok": 1}, "l": [{"client_secret": "[redacted]"}]}


def test_mcp_definition_adds_approval_token_only_to_non_read():
    g = gw()
    defs = {d["name"]: d for d in g.list_tools()}
    assert "approval_token" not in defs["read_it"]["inputSchema"]["properties"]
    assert "approval_token" in defs["write_it"]["inputSchema"]["properties"]
    assert defs["read_it"]["annotations"]["readOnlyHint"] is True
    assert defs["write_it"]["annotations"]["readOnlyHint"] is False


def test_duplicate_registration_and_unknown_tool():
    g = gw()
    with pytest.raises(ValueError):
        g.register(ToolSpec("read_it", "t", "r", core.READ, object_schema({}), lambda a: 1))
    with pytest.raises(HubError, match="unknown"):
        g.call("o", "nope", {})


def test_dynamo_nonce_store_fails_closed():
    class Cond(Exception):
        response = {"Error": {"Code": "ConditionalCheckFailedException"}}

    class T:
        def __init__(self): self.n = 0
        def put_item(self, **kw):
            self.n += 1
            if self.n > 1:
                raise Cond()
    s = core.DynamoNonceStore(T())
    assert s.consume("a", 10) is True and s.consume("a", 10) is False

    class Broken:
        def put_item(self, **kw): raise RuntimeError("down")
    with pytest.raises(HubError):
        core.DynamoNonceStore(Broken()).consume("b", 10)
