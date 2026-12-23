"""Approval lifecycle against the real store code, run on an in-memory table that evaluates the generated expressions."""
import threading
import pytest
import aw_approvals as ap
import aw_policy as p
import aw_store as store
import aw_testkit as kit
from aw_testkit import BOSS, BOSS2
R = frozenset
POL = p.ToolPolicy("campaign.note_write", p.WRITE, R({"Admin", "Operator"}))
OPER = p.Principal("o1", "Operator", mfa=True)
ARGS = {"note": "hello", "campaignId": "c-9"}
def err(fn, *a, **k):
    with pytest.raises(ap.ApprovalError) as e:
        fn(*a, **k)
    return e.value.code
def filed(svc, who=OPER, args=ARGS, key="idem-key-1"):
    return svc.request(who, POL, args, key)
def test_request_binds_user_tenant_tool_args_resources_risk_and_expiry():
    svc, table, clock = kit.approval_service()
    rec = filed(svc)
    row = table.rows["aiappr#" + rec["id"]]
    assert row["requester"] == "o1" and row["tenant"] == "-" and row["tool"] == "campaign.note_write" and row["risk"] == "write"
    assert row["argsSha256"] == ap.core.args_hash(ARGS) and row["resources"] == ["campaignId=c-9"]
    assert row["expiresAt"] == clock() + ap.DEFAULT_TTL and row["status"] == "pending"
    assert "idem-key-1" not in str(row)                      # only a hash of the key is stored
def test_same_request_is_idempotent_and_different_args_or_key_are_new_requests():
    svc, table, _ = kit.approval_service()
    a, b = filed(svc), filed(svc)
    assert a["id"] == b["id"] and len(table.rows) == 1
    assert filed(svc, args={"note": "other"})["id"] != a["id"] and filed(svc, key="idem-key-2")["id"] != a["id"]
def test_happy_path_approve_then_consume_once():
    svc, table, _ = kit.approval_service()
    rec = filed(svc)
    assert svc.decide(BOSS, rec["id"], "approve")["status"] == "approved"
    out = svc.consume(OPER, rec["id"], POL.name, ARGS, "idem-key-1")
    assert out["status"] == "consumed" and out["approver"] == "boss"
    assert err(svc.consume, OPER, rec["id"], POL.name, ARGS, "idem-key-1") == "approval_invalid"        # replay
def test_consume_before_approval_or_after_rejection_fails():
    svc, _, _ = kit.approval_service()
    rec = filed(svc)
    assert err(svc.consume, OPER, rec["id"], POL.name, ARGS, "idem-key-1") == "approval_invalid"
    svc.decide(BOSS, rec["id"], "reject")
    assert err(svc.consume, OPER, rec["id"], POL.name, ARGS, "idem-key-1") == "approval_invalid"
    assert err(svc.decide, BOSS2, rec["id"], "approve") == "not_pending"                              # decided already
    assert err(filed, svc) == "approval_rejected"                                                         # same request cannot be re-filed
@pytest.mark.parametrize("change", ["args", "key", "tool", "user", "tenant"])
def test_any_changed_binding_invalidates_the_approval(change):
    svc, _, _ = kit.approval_service()
    rec = filed(svc)
    svc.decide(BOSS, rec["id"], "approve")
    who, tool, args, key = OPER, POL.name, dict(ARGS), "idem-key-1"
    if change == "args":
        args["note"] = "tampered"
    elif change == "key":
        key = "idem-key-9"
    elif change == "tool":
        tool = "campaign.other"
    elif change == "user":
        who = p.Principal("o2", "Operator", mfa=True)
    elif change == "tenant":
        who = p.Principal("o1", "Operator", mfa=True, tenant="t-7")
    assert err(svc.consume, who, rec["id"], tool, args, key) == "approval_invalid"
    assert svc.consume(OPER, rec["id"], POL.name, ARGS, "idem-key-1")["status"] == "consumed"          # the genuine call still works
def test_expiry_blocks_decide_and_consume():
    svc, _, clock = kit.approval_service()
    rec = filed(svc)
    clock.t += ap.DEFAULT_TTL + 1
    assert err(svc.decide, BOSS, rec["id"], "approve") == "not_pending"
    svc2, _, clock2 = kit.approval_service()
    rec2 = filed(svc2)
    svc2.decide(BOSS, rec2["id"], "approve")
    clock2.t += ap.DEFAULT_TTL + 1
    assert err(svc2.consume, OPER, rec2["id"], POL.name, ARGS, "idem-key-1") == "approval_invalid"
    assert err(filed, svc2) == "approval_expired"
@pytest.mark.parametrize("who,code", [
    (OPER, "forbidden"),                                                       # not an Admin
    (p.Principal("boss", "Admin", mfa=False), "mfa_required"),
    (p.Principal("nobody", "Admin", mfa=True), "forbidden"),                     # not on ai.approvers
    (p.Principal("svc:nightly", "Admin", mfa=True), "forbidden"),                # a service identity can never approve
    (p.Principal("boss", "Admin", mfa=True, tenant="t-1"), "forbidden"),
    (p.Principal("", "Admin", mfa=True), "forbidden")])
def test_only_a_permitted_mfa_admin_can_decide(who, code):
    svc, _, _ = kit.approval_service(approvers=("boss", "svc:nightly", ""))
    rec = filed(svc)
    assert err(svc.decide, who, rec["id"], "approve") == code
def test_requester_cannot_approve_their_own_request_even_as_listed_admin():
    svc, _, _ = kit.approval_service(approvers=("boss",))
    rec = filed(svc, who=BOSS)
    assert err(svc.decide, BOSS, rec["id"], "approve") == "self_approval"
def test_bad_ids_and_decisions_and_cross_tenant_decisions():
    svc, _, _ = kit.approval_service()
    rec = filed(svc, who=p.Principal("pp", "Operator", mfa=True, tenant="t-9"))
    assert err(svc.decide, BOSS, rec["id"], "approve") == "not_found"            # different tenant is invisible
    assert err(svc.decide, BOSS, "x" * 40, "approve") == "not_found" and err(svc.decide, BOSS, None, "approve") == "not_found"
    assert err(svc.decide, BOSS, rec["id"], "maybe") == "bad_decision"
def test_atomic_single_use_under_concurrency():
    svc, table, _ = kit.approval_service()
    rec = filed(svc)
    svc.decide(BOSS, rec["id"], "approve")
    wins, barrier = [], threading.Barrier(12)
    def go():
        barrier.wait()
        try:
            svc.consume(OPER, rec["id"], POL.name, ARGS, "idem-key-1")
            wins.append(1)
        except ap.ApprovalError:
            pass
    ts = [threading.Thread(target=go) for _ in range(12)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(wins) == 1 and table.rows["aiappr#" + rec["id"]]["status"] == "consumed"
def test_concurrent_decisions_have_one_winner():
    svc, _, _ = kit.approval_service()
    rec = filed(svc)
    res, barrier = [], threading.Barrier(2)
    def go(who, d):
        barrier.wait()
        try:
            res.append(svc.decide(who, rec["id"], d)["status"])
        except ap.ApprovalError:
            res.append("lost")
    ts = [threading.Thread(target=go, args=(BOSS, "approve")), threading.Thread(target=go, args=(BOSS2, "reject"))]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert res.count("lost") == 1 and [r for r in res if r != "lost"][0] in ("approved", "rejected")
def test_inbox_visibility_requesters_see_own_approvers_see_pending_others_tenants_isolated():
    svc, _, clock = kit.approval_service()
    mine = filed(svc)
    other = filed(svc, who=p.Principal("o2", "Operator", mfa=True), key="idem-key-2")
    svc.request(p.Principal("pp", "Operator", mfa=True, tenant="t-9"), POL, ARGS, "idem-key-3")
    ids = lambda rows: {r["id"] for r in rows}  # noqa: E731
    assert ids(svc.inbox(OPER)) == {mine["id"]}
    assert ids(svc.inbox(BOSS)) == {mine["id"], other["id"]} and all(r["canDecide"] for r in svc.inbox(BOSS))
    assert ids(svc.inbox(p.Principal("v", "Viewer"))) == set()
    assert ids(svc.inbox(p.Principal("boss", "Admin", mfa=False))) == set()            # no MFA: no pending list of others
    svc.decide(BOSS, other["id"], "approve")
    assert ids(svc.inbox(BOSS)) == {mine["id"]}                                      # decided items leave the pending list
    clock.t += ap.DEFAULT_TTL + 1
    assert [r["status"] for r in svc.inbox(OPER)] == ["expired"]
# ---- store layer ----------------------------------------------------------------------------------------
def test_transition_expression_is_a_single_guarded_update():
    kw = store.build_transition("planHash", "aiappr#x", {"status": "approved", "tool": "t"}, 100, {"status": "consumed"}, {"requester": "u"})
    assert kw["ConditionExpression"] == "attribute_exists(#k) AND #r0 = :r0 AND #r1 = :r1 AND #f0 <> :f0 AND #exp > :now"
    assert kw["UpdateExpression"] == "SET #u0 = :u0" and kw["ExpressionAttributeValues"][":now"] == 100
    assert "ReturnValues" not in kw and kw["Key"] == {"planHash": "aiappr#x"}
def test_store_failures_raise_not_pretend_success():
    table = kit.FakeTable("planHash")
    s = store.ApprovalStore(table)
    table.fail = True
    for fn in (lambda: s.get("a"), lambda: s.put_new({"planHash": "aiappr#a"}), lambda: s.transition("a", {"status": "x"}, 1, {"status": "y"}), lambda: s.list_recent(5)):
        with pytest.raises(store.StoreUnavailable):
            fn()
def test_scan_reads_only_prefixed_rows_and_named_attributes():
    table = kit.FakeTable("planHash")
    table.rows = {"aiappr#a": {"planHash": "aiappr#a", "id": "a", "kind": "ai_tool", "secretish": "x"}, "aiidem#b": {"planHash": "aiidem#b"}, "other": {"planHash": "other"}}
    rows = store.ApprovalStore(table).list_recent(10)
    assert rows == [{"planHash": "aiappr#a", "id": "a", "kind": "ai_tool"}]
# ---- spend ledger ---------------------------------------------------------------------------------------
def test_ledger_reserve_is_conditional_per_day_and_per_user_and_settle_corrects():
    t = kit.FakeTable("id")
    led = store.Ledger(t, per_user_limit_micro=500, now=lambda: 1_800_000_000)
    r1 = led.reserve("alice", 300, 1000)
    with pytest.raises(store.budget.BudgetError):
        led.reserve("alice", 300, 1000)                      # alice would pass 500
    assert sum(r["spentMicro"] for k, r in t.rows.items() if ":all:" in k) == 300   # the failed per-user reserve was rolled back from the global counter
    led.reserve("bob", 600 - 300 + 100, 1000)                # bob ok: global 300+400=700
    with pytest.raises(store.budget.BudgetError):
        led.reserve("carol", 400, 1000)                      # global would be 1100
    led.settle(r1, {"costMicroUsd": 120, "failed": False})  # actual cost lower than the estimate
    assert next(r["spentMicro"] for k, r in t.rows.items() if ":all:" in k) == 120 + 400
    r3 = led.reserve("dave", 100, 1000)
    led.settle(r3, {"costMicroUsd": 0, "failed": True})      # failure keeps the estimate: the provider may have billed
    assert next(r["spentMicro"] for k, r in t.rows.items() if ":all:" in k) == 120 + 400 + 100
    assert all(k.startswith("aiws:") for k in t.rows)        # stays inside the IAM-guarded key prefix
def test_ledger_without_limit_or_with_store_down_refuses():
    t = kit.FakeTable("id")
    led = store.Ledger(t, None)
    with pytest.raises(store.budget.BudgetError):
        led.reserve("a", 1, None)
    t.fail = True
    with pytest.raises(store.budget.BudgetError):
        led.reserve("a", 1, 100)
def test_ledger_concurrent_reservations_never_exceed_the_limit():
    t = kit.FakeTable("id")
    led = store.Ledger(t, None, now=lambda: 1_800_000_000)
    ok, barrier = [], threading.Barrier(20)
    def go(i):
        barrier.wait()
        try:
            led.reserve("u%d" % i, 100, 1000)
            ok.append(1)
        except store.budget.BudgetError:
            pass
    ts = [threading.Thread(target=go, args=(i,)) for i in range(20)]
    [x.start() for x in ts]
    [x.join() for x in ts]
    assert len(ok) == 10
# ---- monthly cap ------------------------------------------------------------------------------------------
def _month_rows(t):
    return {k: r for k, r in t.rows.items() if k.startswith("aiws:budget:month:")}
def test_ledger_monthly_cap_stops_a_call_that_would_pass_it_and_rolls_back_the_other_counters():
    t = kit.FakeTable("id")
    led = store.Ledger(t, 500, now=lambda: 1_800_000_000, monthly_limit_micro=700)
    led.reserve("alice", 400, 1000)
    with pytest.raises(store.budget.BudgetError) as e:
        led.reserve("bob", 400, 1000)                        # month would be 800 > 700
    assert "monthly" in str(e.value)
    assert next(r["spentMicro"] for k, r in t.rows.items() if ":all:" in k) == 400      # the day counter was rolled back
    assert not any(k.startswith("aiws:budget:u:") and "bob" in k for k in t.rows) and len(_month_rows(t)) == 1
    assert next(iter(_month_rows(t).values()))["spentMicro"] == 400
def test_ledger_monthly_counter_spans_days_settles_and_outlives_the_daily_ttl():
    clock = {"t": 1_800_000_000}
    t = kit.FakeTable("id")
    led = store.Ledger(t, None, now=lambda: clock["t"], monthly_limit_micro=1000)
    r1 = led.reserve("a", 300, 10_000)
    clock["t"] += 86400                                      # next day, same month (1_800_000_000 is 2027-01-15)
    r2 = led.reserve("a", 300, 10_000)
    led.settle(r1, {"costMicroUsd": 100, "failed": False})
    led.settle(r2, {"costMicroUsd": 0, "failed": True})
    row = next(iter(_month_rows(t).values()))
    assert len(_month_rows(t)) == 1 and row["spentMicro"] == 100 + 300
    assert row["lastUpdatedAt"] - clock["t"] >= 31 * 86400   # a month counter must not expire after the 3-day daily TTL
def test_ledger_per_user_failure_also_rolls_back_the_monthly_counter():
    t = kit.FakeTable("id")
    led = store.Ledger(t, 100, now=lambda: 1_800_000_000, monthly_limit_micro=10_000)
    with pytest.raises(store.budget.BudgetError):
        led.reserve("a", 300, 10_000)                        # over the per-user cap
    assert next(iter(_month_rows(t).values()))["spentMicro"] == 0
def test_ledger_without_a_monthly_limit_writes_no_monthly_counter():
    t = kit.FakeTable("id")
    store.Ledger(t, None, now=lambda: 1_800_000_000).reserve("a", 10, 100)
    assert not _month_rows(t)
