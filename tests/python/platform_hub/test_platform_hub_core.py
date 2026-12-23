import time
import json

import pytest

import ph_core as core
from ph_core import AuditLog, Gateway, HubError, NonceStore, PolicyDenied, ToolSpec, object_schema

from hub_fakes import FakeKms
import threading
ENV = "prod"
OWNER = "owner@example.com"
KMS = FakeKms()
SIGNER = core.KmsSigner(KMS, "alias/test")
VERIFIER = core.KmsVerifier(KMS, "alias/test")
def mint(tool="write_it", args=None, owner=OWNER, env=ENV, **kw):
    return core.mint_approval(SIGNER, tool, {"x": 1} if args is None else args, kw.pop("approver", "alice"), owner, env, **kw)
def gw(writes=True, verifier=VERIFIER, nonces="mem"):
    g = Gateway(approval_verifier=verifier, env_name=ENV, writes_enabled=writes,
                nonces=NonceStore() if nonces == "mem" else nonces, audit=AuditLog(lambda r: None))
    g.register(ToolSpec("read_it", "t", "r", core.READ, object_schema({}), lambda a: {"ok": 1}))
    g.register(ToolSpec("write_it", "t", "w", core.WRITE, object_schema({"x": {"type": "integer"}}), lambda a: {"wrote": a.get("x")}))
    g.register(ToolSpec("pay_it", "t", "f", core.FINANCIAL, object_schema({}), lambda a: {"paid": True}))
    g.register(ToolSpec("dry_it", "t", "d", core.WRITE, object_schema({"dry_run": {"type": "boolean"}}), lambda a: {"dry": a.get("dry_run", True)}))
    return g
def test_read_needs_no_approval_and_is_audited():
    g = gw(writes=False)
    assert g.call("owner", "read_it", {}) == {"ok": 1}
    assert g.audit.records[-1]["decision"] == "allowed" and g.audit.records[-1]["outcome"] == "ok"


def test_writes_denied_by_default():
    g = gw(writes=False)
    with pytest.raises(PolicyDenied, match="read-only"):
        g.call(OWNER, "write_it", {"x": 1}, mint())
    assert g.audit.records[-1]["decision"] == "denied"
def test_write_requires_valid_approval_bound_to_args():
    g = gw()
    with pytest.raises(PolicyDenied, match="missing"):
        g.call(OWNER, "write_it", {"x": 1})
    with pytest.raises(PolicyDenied, match="does not match"):
        g.call(OWNER, "write_it", {"x": 2}, mint())  # argument substitution
    assert g.call(OWNER, "write_it", {"x": 1}, mint()) == {"wrote": 1}
    assert g.audit.records[-1]["approver"] == "alice"
def test_owner_mismatch_denied_and_audited():
    g = gw()
    with pytest.raises(PolicyDenied, match="different owner"):
        g.call("mallory@example.com", "write_it", {"x": 1}, mint())
    assert g.audit.records[-1]["decision"] == "denied"
def test_owner_match_is_case_insensitive_like_owner_hash():
    assert gw().call("OWNER@Example.com", "write_it", {"x": 1}, mint()) == {"wrote": 1}
def test_env_mismatch_denied():
    with pytest.raises(PolicyDenied, match="different environment"):
        gw().call(OWNER, "write_it", {"x": 1}, mint(env="staging"))
def test_missing_sub_or_env_claim_denied():
    for drop in ("sub", "env", "nonce"):
        payload = {"tool": "write_it", "args": core.args_hash({"x": 1}), "approver": "a", "sub": core.owner_hash(OWNER),
                   "env": ENV, "iat": int(time.time()), "exp": int(time.time()) + 60, "nonce": "n" + drop}
        del payload[drop]
        body = core._b64(core.canonical(payload).encode())
        tok = body + "." + core._b64(KMS.sign("k", body.encode(), "RAW", "ECDSA_SHA_256")["Signature"])
        with pytest.raises(PolicyDenied, match="missing owner"):
            gw().call(OWNER, "write_it", {"x": 1}, tok)
def test_expired_and_overlong_approvals_denied():
    now = int(time.time())
    with pytest.raises(PolicyDenied, match="expired"):
        gw().call(OWNER, "write_it", {"x": 1}, mint(ttl=60, now=now - 120))
    payload = {"tool": "write_it", "args": core.args_hash({"x": 1}), "approver": "a", "sub": core.owner_hash(OWNER),
               "env": ENV, "iat": now, "exp": now + 3600, "nonce": "long"}
    body = core._b64(core.canonical(payload).encode())
    tok = body + "." + core._b64(KMS.sign("k", body.encode(), "RAW", "ECDSA_SHA_256")["Signature"])
    with pytest.raises(PolicyDenied, match="expired"):
        gw().call(OWNER, "write_it", {"x": 1}, tok)
def test_approval_is_single_use_replay_denied():
    g = gw()
    tok = mint()
    g.call(OWNER, "write_it", {"x": 1}, tok)
    with pytest.raises(PolicyDenied, match="already used"):
        g.call(OWNER, "write_it", {"x": 1}, tok)
def test_concurrent_reuse_exactly_one_wins_with_dynamo_store():
    class Cond(Exception):
        response = {"Error": {"Code": "ConditionalCheckFailedException"}}
    class Table:
        def __init__(self): self.items, self.lock = {}, threading.Lock()
        def put_item(self, Item, ConditionExpression):
            with self.lock:
                if Item["pk"] in self.items:
                    raise Cond()
                self.items[Item["pk"]] = Item
    table = Table()
    g = gw(nonces=core.DynamoNonceStore(table))
    tok = mint()
    results, barrier = [], threading.Barrier(8)
    def go():
        barrier.wait()
        try:
            g.call(OWNER, "write_it", {"x": 1}, tok)
            results.append("ok")
        except PolicyDenied:
            results.append("denied")
    ts = [threading.Thread(target=go) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert results.count("ok") == 1 and results.count("denied") == 7
    (item,) = table.items.values()
    assert item["expiresAt"] <= int(time.time()) + core.MAX_APPROVAL_TTL  # TTL attribute = exp, not exp + slack
def test_concurrent_reuse_exactly_one_wins_with_memory_store():
    g = gw()
    tok = mint()
    results = []
    def go():
        try:
            g.call(OWNER, "write_it", {"x": 1}, tok); results.append("ok")
        except PolicyDenied:
            results.append("denied")
    ts = [threading.Thread(target=go) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert results.count("ok") == 1
def test_dry_run_needs_no_approval_and_consumes_no_nonce():
    g = gw()
    assert g.call(OWNER, "dry_it", {}) == {"dry": True}
    assert g.call(OWNER, "dry_it", {"dry_run": True}) == {"dry": True}
    assert g.nonces._seen == {}
    with pytest.raises(PolicyDenied, match="missing"):
        g.call(OWNER, "dry_it", {"dry_run": False})
    for bad in ("false", 0, None):  # anything that is not exactly True needs approval
        with pytest.raises(PolicyDenied):
            g.call(OWNER, "dry_it", {"dry_run": bad})
    assert g.call(OWNER, "dry_it", {"dry_run": False}, mint("dry_it", {"dry_run": False})) == {"dry": False}
def test_dry_run_still_requires_writes_enabled():
    with pytest.raises(PolicyDenied, match="read-only"):
        gw(writes=False).call(OWNER, "dry_it", {})
def test_tool_without_dry_run_parameter_always_needs_approval():
    with pytest.raises(PolicyDenied, match="missing"):
        gw().call(OWNER, "write_it", {"x": 1, "dry_run": True})
def test_no_nonce_store_means_writes_denied():
    g = gw(nonces=None)
    with pytest.raises(PolicyDenied, match="not configured"):
        g.call(OWNER, "write_it", {"x": 1}, mint())
def test_kms_invalid_signature_denied():
    tok = mint()
    other = core.KmsVerifier(FakeKms(secret=b"another-key"), "alias/test")
    with pytest.raises(PolicyDenied, match="signature invalid"):
        gw(verifier=other).call(OWNER, "write_it", {"x": 1}, tok)
def test_kms_outage_fails_closed_and_is_audited():
    g = gw(verifier=core.KmsVerifier(FakeKms(fail_with=RuntimeError("kms down")), "k"))
    with pytest.raises(PolicyDenied):
        g.call(OWNER, "write_it", {"x": 1}, mint())
    assert g.audit.records[-1]["decision"] == "denied" and "unavailable" in g.audit.records[-1]["detail"]
def test_nonce_store_outage_is_denied_audited_and_does_not_run_the_tool():
    class Broken:
        def put_item(self, **kw): raise RuntimeError("down")
    ran = []
    g = gw(nonces=core.DynamoNonceStore(Broken()))
    g.tools["write_it"].handler = lambda a: ran.append(1)
    with pytest.raises(PolicyDenied):
        g.call(OWNER, "write_it", {"x": 1}, mint())
    assert ran == [] and g.audit.records[-1]["decision"] == "denied" and "unavailable" in g.audit.records[-1]["detail"]
def test_tampered_token_and_wrong_tool_rejected():
    tok = mint()
    body, sig = tok.split(".")
    with pytest.raises(PolicyDenied):
        gw().call(OWNER, "write_it", {"x": 1}, body + "." + sig[:-2] + "AA")
    with pytest.raises(PolicyDenied):
        gw().call(OWNER, "pay_it", {}, tok)
    with pytest.raises(PolicyDenied):
        gw().call(OWNER, "write_it", {"x": 1}, "not-a-token")
def test_mint_requires_owner_env_and_bounded_ttl():
    with pytest.raises(HubError):
        mint(owner="")
    with pytest.raises(HubError):
        mint(env="")
    with pytest.raises(HubError):
        mint(ttl=3600)
def test_token_carries_all_bound_claims():
    body = mint(now=1000).split(".")[0]
    p = json.loads(core._unb64(body))
    assert {"tool", "args", "sub", "env", "iat", "exp", "nonce"} <= set(p) and p["exp"] - p["iat"] <= 900
    assert p["sub"] == core.owner_hash(OWNER) and p["env"] == ENV
def test_lambda_side_code_has_no_signing_path():
    import inspect, ph_hub
    src = inspect.getsource(ph_hub)
    assert "approval-key" not in src and ".sign(" not in src and "hmac" not in src.lower()
def test_financial_risk_is_gated_like_writes():
    g = gw()
    with pytest.raises(PolicyDenied):
        g.call(OWNER, "pay_it", {})


def test_no_verifier_means_writes_denied_even_if_enabled():
    g = gw(verifier=None)
    with pytest.raises(PolicyDenied, match="not configured"):
        g.call(OWNER, "write_it", {"x": 1}, mint())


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
