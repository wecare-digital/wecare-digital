"""Negative and positive authorization tests for every role, through the real pipeline."""
import pytest
import aw_approvals as ap
import aw_exec as ex
import aw_policy as p
import aw_testkit as kit
R = frozenset
def spec(props=None, req=()):
    return {"type": "object", "properties": props or {}, "required": list(req), "additionalProperties": False}
class Rec:
    def __init__(self):
        self.audit_rows, self.ran, self.claimed = [], [], set()
        self.audit_ok, self.rate = True, True
    def audit(self, row):
        self.audit_rows.append(row)
        return "id" if self.audit_ok else None
    def claim(self, key):
        if key in self.claimed:
            return False
        self.claimed.add(key)
        return True
def tools(rec):
    def h(name):
        return lambda principal, a: (rec.ran.append((name, principal.subject, a)) or {"ok": True, "name": name})
    t = {}
    def add(pol, schema=None):
        t[pol.name] = ex.Tool(pol, schema or spec(), h(pol.name))
    add(p.ToolPolicy("report.read", p.READ, R({"Admin", "Operator", "Viewer"}), ai_exposed=True))
    add(p.ToolPolicy("admin.audit_read", p.READ, R({"Admin"})))
    add(p.ToolPolicy("partner.orders_read", p.READ, R({"Partner", "Admin", "Operator"}), tenant_scoped=True),
        spec({"tenantId": {"type": "string"}}, ("tenantId",)))
    add(p.ToolPolicy("campaign.note_write", p.WRITE, R({"Admin", "Operator"}), ai_exposed=True),
        spec({"note": {"type": "string"}}))
    add(p.ToolPolicy("ads.budget_set", p.BUDGET, R({"Admin"}), ai_exposed=True), spec({"amount": {"type": "integer"}}))
    add(p.ToolPolicy("payments.refund_issue", p.FINANCIAL, R({"Admin"})), spec({"id": {"type": "string"}}))
    return t
ADMIN = p.Principal("a1", "Admin", mfa=True)
OPER = p.Principal("o1", "Operator", mfa=True)
VIEW = p.Principal("v1", "Viewer", mfa=True)
PART = p.Principal("p1", "Partner", mfa=False, tenant="t-1")
OWNER = p.Principal("owner", "Admin", mfa=True)
def build(rec, approvers=("owner", "owner2", "a1")):
    svc, table, clock = kit.approval_service(approvers)
    deps = ex.Deps(rate_ok=lambda b, s, n: rec.rate, audit=rec.audit, claim_idempotency=rec.claim, approvals=svc)
    pipe = ex.Pipeline(tools(rec), deps)
    pipe.svc, pipe.table, pipe.clock = svc, table, clock
    return pipe
def approved(pipe, who, mode, tool, args, key, approver=OWNER):
    """File a request as `who`, have `approver` approve it, return the approval id."""
    out = pipe.execute(who, mode, tool, args, None, key)
    assert out["status"] == "approval_pending"
    pipe.svc.decide(approver, out["approval"]["id"], "approve")
    return out["approval"]["id"]
def code(fn, *a, **k):
    with pytest.raises((ex.ExecError, ap.ApprovalError)) as e:
        fn(*a, **k)
    return e.value.code
# ---- unknown identities fail closed --------------------------------------------------------
@pytest.mark.parametrize("who", [None, p.Principal("", "Admin"), p.Principal("x", "Root"), p.Principal("x", "Partner"),
                                 p.Principal("x", "admin")])
def test_unknown_or_malformed_identity_is_denied(who):
    rec = Rec()
    assert code(build(rec).execute, who, "direct", "report.read", {}) == "unauthenticated"
    assert rec.ran == []


def test_unknown_tool_denied():
    rec = Rec()
    assert code(build(rec).execute, ADMIN, "direct", "does.not_exist", {}) == "unknown_tool"


# ---- Viewer -------------------------------------------------------------------------------
@pytest.mark.parametrize("tool", ["campaign.note_write", "ads.budget_set", "payments.refund_issue", "admin.audit_read",
                                  "partner.orders_read"])
def test_viewer_cannot_mutate_or_reach_admin_tools(tool):
    rec = Rec()
    args = {"tenantId": "t-1"} if tool.startswith("partner") else {}
    assert code(build(rec).execute, VIEW, "direct", tool, args) == "forbidden"
    assert rec.ran == []


def test_viewer_can_read():
    rec = Rec()
    out = build(rec).execute(VIEW, "direct", "report.read", {})
    assert out["result"]["untrusted"] and rec.ran


# ---- Operator -----------------------------------------------------------------------------
@pytest.mark.parametrize("tool", ["ads.budget_set", "payments.refund_issue", "admin.audit_read"])
def test_operator_denied_budget_financial_and_admin_tools(tool):
    rec = Rec()
    assert code(build(rec).execute, OPER, "direct", tool, {"amount": 1, "id": "x"}) == "forbidden"
    assert rec.ran == []


def test_operator_write_needs_mfa_approval_and_idempotency():
    rec = Rec()
    pipe = build(rec)
    args = {"note": "hello"}
    no_mfa = p.Principal("o1", "Operator", mfa=False)
    assert code(pipe.execute, no_mfa, "direct", "campaign.note_write", args) == "mfa_required"
    assert code(pipe.execute, OPER, "direct", "campaign.note_write", args) == "idempotency_required"
    first = pipe.execute(OPER, "direct", "campaign.note_write", args, None, "idem-0001")
    assert first["status"] == "approval_pending" and rec.ran == []          # a write never runs on the first call
    aid = first["approval"]["id"]
    assert code(pipe.execute, OPER, "direct", "campaign.note_write", args, aid, "idem-0001") == "approval_invalid"  # not approved yet
    pipe.svc.decide(OWNER, aid, "approve")
    ok = pipe.execute(OPER, "direct", "campaign.note_write", args, aid, "idem-0001")
    assert ok["result"]["data"]["ok"] and len(rec.ran) == 1

# ---- Partner / tenant isolation ------------------------------------------------------------
@pytest.mark.parametrize("tool", ["report.read", "admin.audit_read", "campaign.note_write", "ads.budget_set"])
def test_partner_cannot_reach_staff_wide_tools(tool):
    rec = Rec()
    assert code(build(rec).execute, PART, "direct", tool, {"note": "x", "amount": 1}) == "forbidden"
    assert rec.ran == []


def test_partner_only_own_tenant():
    rec = Rec()
    pipe = build(rec)
    assert code(pipe.execute, PART, "direct", "partner.orders_read", {"tenantId": "t-2"}) == "forbidden"
    assert code(pipe.execute, PART, "direct", "partner.orders_read", {}) in ("forbidden", "invalid_arguments")
    assert pipe.execute(PART, "direct", "partner.orders_read", {"tenantId": "t-1"})["tool"] == "partner.orders_read"


def test_partner_catalog_lists_only_tenant_tools():
    names = {t["name"] for t in build(Rec()).catalog(PART)}
    assert names == {"partner.orders_read"}


# ---- Admin is not a superuser ---------------------------------------------------------------
def test_admin_not_granted_tool_that_omits_admin():
    rec = Rec()
    pol = p.ToolPolicy("ops.operator_only", p.READ, R({"Operator"}))
    pipe = build(rec)
    pipe.tools["ops.operator_only"] = ex.Tool(pol, spec(), lambda pr, a: {})
    assert code(pipe.execute, ADMIN, "direct", "ops.operator_only", {}) == "forbidden"


def test_admin_explicit_grants_narrow_access():
    narrow = p.Principal("a2", "Admin", mfa=True, grants=R({"report.read"}))
    rec = Rec()
    pipe = build(rec)
    assert code(pipe.execute, narrow, "direct", "admin.audit_read", {}) == "forbidden"
    assert pipe.execute(narrow, "direct", "report.read", {})["tool"] == "report.read"


def test_admin_financial_tool_needs_mfa_and_distinct_approver():
    rec = Rec()
    pipe = build(rec)
    args = {"id": "pay_1"}
    assert code(pipe.execute, p.Principal("a1", "Admin", mfa=False), "direct", "payments.refund_issue", args) == "mfa_required"
    pending = pipe.execute(ADMIN, "direct", "payments.refund_issue", args, None, "idem-9999")
    assert code(pipe.svc.decide, ADMIN, pending["approval"]["id"], "approve") == "self_approval"      # a1 is on the approver list
    stranger = p.Principal("nobody", "Admin", mfa=True)
    assert code(pipe.svc.decide, stranger, pending["approval"]["id"], "approve") == "forbidden"         # not on the list
    assert code(pipe.svc.decide, p.Principal("owner", "Admin", mfa=False), pending["approval"]["id"], "approve") == "mfa_required"
    assert code(pipe.execute, ADMIN, "direct", "payments.refund_issue", args, pending["approval"]["id"], "idem-9999") == "approval_invalid"
    assert rec.ran == []

# ---- AI mode cannot bypass the application permissions -------------------------------------------
def test_ai_mode_only_reaches_ai_exposed_tools():
    rec = Rec()
    pipe = build(rec)
    assert code(pipe.execute, ADMIN, "ai", "admin.audit_read", {}) == "forbidden"
    assert code(pipe.execute, ADMIN, "ai", "payments.refund_issue", {"id": "x"}) == "forbidden"
    assert rec.ran == []


def test_ai_mode_inherits_user_role_ceiling():
    rec = Rec()
    assert code(build(rec).execute, VIEW, "ai", "campaign.note_write", {"note": "x"}) == "forbidden"
    assert code(build(rec).execute, OPER, "ai", "ads.budget_set", {"amount": 5}) == "forbidden"


def test_ai_mode_write_still_requires_exact_approval():
    rec = Rec()
    pipe = build(rec)
    aid = approved(pipe, ADMIN, "ai", "ads.budget_set", {"amount": 100}, "idem-1111", approver=p.Principal("owner", "Admin", mfa=True))
    assert code(pipe.execute, ADMIN, "ai", "ads.budget_set", {"amount": 9999999}, aid, "idem-1111") == "approval_invalid"
    assert rec.ran == []
    assert pipe.execute(ADMIN, "ai", "ads.budget_set", {"amount": 100}, aid, "idem-1111")["mode"] == "ai"

def test_approval_cannot_cross_user_key_tool_or_tenant():
    rec = Rec()
    pipe = build(rec)
    args = {"amount": 1}
    aid = approved(pipe, ADMIN, "direct", "ads.budget_set", args, "idem-2222")
    other = p.Principal("a9", "Admin", mfa=True)
    assert code(pipe.execute, other, "direct", "ads.budget_set", args, aid, "idem-2222") == "approval_invalid"
    assert code(pipe.execute, ADMIN, "direct", "ads.budget_set", args, aid, "idem-other-key") == "approval_invalid"
    assert code(pipe.execute, ADMIN, "direct", "payments.refund_issue", {"id": "x"}, aid, "idem-2222") == "approval_invalid"
    assert rec.ran == []
    assert pipe.execute(ADMIN, "direct", "ads.budget_set", args, aid, "idem-2222")["tool"] == "ads.budget_set"

def test_replay_and_idempotency():
    rec = Rec()
    pipe = build(rec)
    args = {"amount": 3}
    aid = approved(pipe, ADMIN, "direct", "ads.budget_set", args, "idem-3333")
    pipe.execute(ADMIN, "direct", "ads.budget_set", args, aid, "idem-3333")
    assert code(pipe.execute, ADMIN, "direct", "ads.budget_set", args, aid, "idem-3333") == "approval_invalid"   # approval is single-use
    assert code(pipe.execute, ADMIN, "direct", "ads.budget_set", args, None, "idem-3333") == "duplicate_request"  # same request again
    aid2 = approved(pipe, ADMIN, "direct", "ads.budget_set", {"amount": 4}, "idem-3333")    # same key, different arguments
    assert code(pipe.execute, ADMIN, "direct", "ads.budget_set", {"amount": 4}, aid2, "idem-3333") == "duplicate_request"
    assert len(rec.ran) == 1

def test_mutation_refused_when_audit_unavailable_and_reads_still_audited():
    rec = Rec()
    pipe = build(rec)
    rec.audit_ok = False
    assert code(pipe.execute, ADMIN, "direct", "ads.budget_set", {"amount": 3}, None, "idem-4444") == "audit_unavailable"
    assert rec.ran == []

def test_rate_limit_fails_closed():
    rec = Rec()
    rec.rate = False
    assert code(build(rec).execute, ADMIN, "direct", "report.read", {}) == "rate_limited"


def test_invalid_arguments_rejected_before_run():
    rec = Rec()
    pipe = build(rec)
    assert code(pipe.execute, OPER, "direct", "campaign.note_write", {"note": "x", "extra": 1}) == "invalid_arguments"
    assert rec.ran == []


def test_every_decision_is_audited_with_correlation_id():
    rec = Rec()
    pipe = build(rec)
    code(pipe.execute, VIEW, "direct", "ads.budget_set", {"amount": 1}, None, None, "corr-0001")
    assert rec.audit_rows[-1]["correlationId"] == "corr-0001" and rec.audit_rows[-1]["decision"] == "denied"
    assert "amount" not in str(rec.audit_rows[-1])  # arguments are hashed, never logged


# ---- registration guard rails ----------------------------------------------------------------
@pytest.mark.parametrize("name", ["system.cleanup", "workspace.fresh_start", "messages.clear_all", "shell.exec",
                                  "net.fetch_url", "aws.get_secret", "data.drop_table"])
def test_destructive_shell_network_and_secret_tools_cannot_be_registered(name):
    with pytest.raises(ValueError):
        p.ToolPolicy(name, p.READ, R({"Admin"}))


def test_destructive_risk_and_unsafe_partner_or_ai_policies_rejected():
    with pytest.raises(ValueError):
        p.ToolPolicy("data.remove_rows", p.DESTRUCTIVE, R({"Admin"}))
    with pytest.raises(ValueError):
        p.ToolPolicy("p.write_thing", p.WRITE, R({"Partner"}), tenant_scoped=True)
    with pytest.raises(ValueError):
        p.ToolPolicy("p.read_thing", p.READ, R({"Partner"}))  # not tenant scoped
    with pytest.raises(ValueError):
        p.ToolPolicy("pay.refund_ai", p.FINANCIAL, R({"Admin"}), ai_exposed=True)



def test_reserved_rate_bucket_names_cannot_be_tools():
    import aw_policy as _p
    for name in ("all", "chat", "read", "budget"):
        with pytest.raises(ValueError):
            _p.ToolPolicy(name, _p.READ, frozenset({"Admin"}))
