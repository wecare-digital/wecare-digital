"""Regression tests for the second independent security review of the AI Workspace (findings 1-8).
Each test fails if its fix is reverted."""
import base64
import json
import pathlib
import re
import time
import pytest
import aw_approvals as ap
import aw_chat as chat
import aw_exec as ex
import aw_models as m
import aw_policy as p
import aw_store as store
import aw_testkit as kit
import test_aw_async_chat as ac
import test_aw_authorization as au
import test_aw_chat as tc
from test_aw_handler_routes import BOSS, OPER, OPER2, VIEW, env  # noqa: F401  (env is a pytest fixture)
ROOT = pathlib.Path(__file__).resolve().parents[3]
HDR = {"Idempotency-Key": "idem-r2-0001"}
ARGS = {"note": "mail jo@example.com about the plan", "campaignId": "c1", "apiToken": "tok-super-secret-value"}
def jwt(**claims):
    seg = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b"=").decode()  # noqa: E731
    return "Bearer %s.%s.sig" % (seg({"alg": "none"}), seg(claims))
def file_request(env, args=None):
    s, b, _ = env.call(OPER, "POST", "/ws-ai/tools/call", {"tool": "campaign.note_write", "arguments": args or {"note": "n", "campaignId": "c1"}}, headers=HDR)
    assert s == 202
    return b["approval"]
def decide(env, aid, **kw):
    return env.call(BOSS, "POST", "/ws-ai/approvals/decide", {"approvalId": aid, "decision": "approve"}, **kw)
# ---- 1. the approver can see what is being approved -----------------------------------------------------
def test_approval_records_a_redacted_capped_rendering_of_the_arguments():
    svc, table, _ = kit.approval_service()
    rec = svc.request(au.OPER, p.ToolPolicy("campaign.note_write", p.WRITE, frozenset({"Operator"})), ARGS, "idem-key-1")
    view = rec["argsView"]
    assert "campaignId" in view and "c1" in view
    assert "jo@example.com" not in view and "tok-super-secret-value" not in view      # redacted before storing
    assert table.rows["aiappr#" + rec["id"]]["argsView"] == view
    big = svc.request(au.OPER, p.ToolPolicy("campaign.note_write", p.WRITE, frozenset({"Operator"})), {"note": "x" * 8000, "campaignId": "c2"}, "idem-key-1")
    assert len(big["argsView"]) <= ap.ARGS_VIEW_MAX and big["argsView"].endswith("...[truncated]")
    many = {"f%d" % i: "v" * 100 for i in range(200)}
    assert len(svc.request(au.OPER, p.ToolPolicy("campaign.note_write", p.WRITE, frozenset({"Operator"})), many, "idem-key-3")["argsView"]) <= ap.ARGS_VIEW_MAX
def test_argsview_is_exposed_in_inbox_and_decide_responses(env):
    rec = file_request(env, {"note": "mail jo@example.com Bearer abcdefghijklmnop1234", "campaignId": "c1"})
    assert "jo@example.com" not in rec["argsView"] and "abcdefghijklmnop1234" not in rec["argsView"] and "campaignId" in rec["argsView"]
    assert env.call(OPER, "GET", "/ws-ai/approvals")[1]["approvals"][0]["argsView"] == rec["argsView"]
    assert env.call(BOSS, "GET", "/ws-ai/approvals")[1]["approvals"][0]["argsView"] == rec["argsView"]
    s, b, _ = decide(env, rec["id"])
    assert s == 200 and b["approval"]["argsView"] == rec["argsView"]
def test_ui_renders_arguments_as_text_never_html():
    src = (ROOT / "src/components/ws/ai/AiApprovals.tsx").read_text()
    assert "argsView" in src and "<pre" in src and "dangerouslySetInnerHTML" not in src
    assert "isStepUpRequired" in src and "step_up_required" in (ROOT / "src/lib/wsAiAccess.ts").read_text()
# ---- 2. step-up: a recent sign-in is required to decide ------------------------------------------------
def test_decide_requires_a_recent_sign_in(env):
    aid = file_request(env)["id"]
    stale = int(time.time()) - 2000
    for kw in ({"auth_time": stale}, {"auth_time": None}):                                 # old sign-in, and no token at all
        s, b, _ = decide(env, aid, **kw)
        assert s == 401 and b["error"] == "step_up_required", kw
    assert env.tables.t["appr"].rows["aiappr#" + aid]["status"] == "pending"              # nothing was decided
    assert decide(env, aid)[0] == 200                                                      # fresh sign-in works
def test_step_up_falls_back_to_iat_and_ignores_garbage(env):
    aid = file_request(env)["id"]
    now = int(time.time())
    for auth in ("Bearer not-a-jwt", jwt(sub="x"), jwt(iat=now - 5000), jwt(auth_time="soon"), jwt(auth_time=now + 99999)):
        s, b, _ = decide(env, aid, auth_time=None, headers={"Authorization": auth})
        assert s == 401 and b["error"] == "step_up_required", auth
    assert decide(env, aid, auth_time=None, headers={"Authorization": jwt(iat=now - 5)})[0] == 200   # iat used when auth_time is absent
def test_step_up_window_is_configurable_strictly(env):
    aid = file_request(env)["id"]
    age = int(time.time()) - 600
    env.tables.config("ai.approvals.stepUpSeconds", 300)
    assert decide(env, aid, auth_time=age)[0] == 401
    env.tables.config("ai.approvals.stepUpSeconds", 3000)
    env.tables.t["cfg"].fail = True                                                         # unreadable setting must not fall open
    s, b, _ = decide(env, aid, auth_time=age)
    assert s == 503 and env.tables.t["appr"].rows["aiappr#" + aid]["status"] == "pending"
    env.tables.t["cfg"].fail = False
    env.tables.config("ai.approvals.stepUpSeconds", 5)                                      # out of range -> default 900 s
    assert decide(env, aid, auth_time=age)[0] == 200
def test_non_admins_still_get_403_not_a_step_up_hint(env):
    aid = file_request(env)["id"]
    s, b, _ = env.call(OPER2, "POST", "/ws-ai/approvals/decide", {"approvalId": aid, "decision": "approve"}, auth_time=None)
    assert s == 403 and b["error"] != "step_up_required"
# ---- 3. conversation data-class floor ------------------------------------------------------------------
def _only_internal(gw):
    cfg = m.config_from_settings({"allow": {"bedrock": ["mdl"]}, "dataClasses": {"bedrock": ["internal"]}},
                                 {"mdl": {"inPerMTok": 3_000_000, "outPerMTok": 15_000_000}}, {"dailyMicro": 10_000_000}, {"bedrock": True}, {})
    gw.config = lambda: cfg
def test_conversation_keeps_the_highest_data_class_and_never_lowers_it():
    e = tc.Env()
    first = e.say(dataClass="customer")
    cid = first["conversationId"]
    assert e.ai.rows["aiws#conv#" + cid]["dataClassFloor"] == "customer"
    e.say(rid="req-00000002", conversationId=cid, dataClass="public")                         # a lower request class does not lower it
    assert e.ai.rows["aiws#conv#" + cid]["dataClassFloor"] == "customer"
    _only_internal(e.gw)
    n = len(e.calls)
    assert tc.err(lambda: e.say(rid="req-00000003", conversationId=cid)) == "data_class_blocked" and len(e.calls) == n
def test_tool_sensitivity_sets_the_conversation_floor():
    e = tc.Env()
    out = e.say(who=tc.ADMIN, tools=[{"tool": "ws.read_demo", "arguments": {}}])
    assert e.ai.rows["aiws#conv#" + out["conversationId"]]["dataClassFloor"] == "customer"
def test_unreadable_floor_fails_closed():
    e = tc.Env()
    cid = e.say()["conversationId"]
    e.ai.rows["aiws#conv#" + cid]["dataClassFloor"] = "top-secret"
    assert tc.err(lambda: e.say(rid="req-00000002", conversationId=cid)) == "bad_data_class"
def test_async_turns_apply_and_persist_the_floor():
    e = ac.Env()
    e.svc.start(ac.ALICE, e.body(dataClass="customer"))
    assert e.svc.run_turn(e.invoked[-1])["ok"]
    cid = [k for k in e.ai.rows if k.startswith("aiws#conv#")][0]
    assert e.ai.rows[cid]["dataClassFloor"] == "customer"
    _only_internal(e.gw)
    assert ac.code(lambda: e.svc.start(ac.ALICE, e.body(rid="req-async-002", conversationId=cid[len("aiws#conv#"):]))) == "data_class_blocked"
    assert len(e.invoked) == 1
# ---- 4. AIInteractions reads are attribute-limited --------------------------------------------------------
def _allowed_ai_attributes():
    text = (ROOT / "infra/ai-workspace.yml").read_text().split("      Policies:")[1]
    out = {}
    for sid in ("AiUsageAndHistoryScan", "AiConversationIndexQuery"):
        start = text.index("- Sid: " + sid)
        block = text[start: text.find("              - Sid:", start + 10)]
        assert "SPECIFIC_ATTRIBUTES" in block, sid
        out[sid] = set(re.search(r"dynamodb:Attributes: \[(.*?)\]", block).group(1).replace(" ", "").split(","))
    return out
def _record(table):
    seen = []
    for op in ("scan", "query"):
        real = getattr(table, op)
        def wrapped(*a, _real=real, _op=op, **kw):
            seen.append((_op, kw))
            return _real(*a, **kw)
        setattr(table, op, wrapped)
    return seen
def test_iam_scan_and_query_on_ai_interactions_are_attribute_limited_to_what_the_code_reads():
    allowed = _allowed_ai_attributes()
    assert allowed["AiUsageAndHistoryScan"] == allowed["AiConversationIndexQuery"]
    attrs = allowed["AiUsageAndHistoryScan"]
    assert not {"params", "partial", "correlationId", "errorMessage"} & attrs                    # never the prompt or reply text of a turn
    e = tc.Env()
    seen = _record(e.ai)
    e.ai.indexes = {store.INDEX_CONVERSATIONS: ("userId", "updatedAt")}
    e.say()
    e.svc.list_conversations(tc.ALICE, "hi")
    e.ai.indexes = {}
    e.svc.list_conversations(tc.ALICE)
    e.svc._admit(tc.ALICE, "aiws#req#" + "0" * 40, 1_800_000_000)  # noqa: SLF001
    assert {op for op, _ in seen} == {"scan", "query"}
    for op, kw in seen:
        assert kw.get("ProjectionExpression"), (op, kw)
        used = set(kw["ExpressionAttributeNames"].values())                                 # projection, filter and key attributes
        assert used <= attrs, (op, used - attrs)
def test_usage_scan_projection_is_covered_by_the_policy(env):
    seen = _record(env.tables.t["ai"])
    assert env.call(BOSS, "POST", "/ws-ai/tools/call", {"tool": "ws.ai_usage_summary", "arguments": {}})[0] == 200
    assert seen and set(seen[0][1]["ExpressionAttributeNames"].values()) <= _allowed_ai_attributes()["AiUsageAndHistoryScan"]
def test_approval_view_attribute_is_allowed_by_both_approval_policies():
    text = (ROOT / "infra/ai-workspace.yml").read_text()
    assert text.count("summary, argsView]") == 2 and "argsView" in store.APPROVAL_FIELDS
# ---- 5. a failed idempotency claim does not spend the approval ------------------------------------------
def _approved(rec):
    pipe = au.build(rec)
    args = {"amount": 3}
    aid = au.approved(pipe, au.ADMIN, "direct", "ads.budget_set", args, "idem-5555")
    return pipe, args, aid
def test_claim_store_failure_does_not_spend_the_approval_and_a_retry_succeeds():
    rec = au.Rec()
    pipe, args, aid = _approved(rec)
    real, calls = rec.claim, []
    def broken(key):
        calls.append(key)
        raise ex.ExecError("store_unavailable", "approval store unavailable", 503)
    pipe.deps.claim_idempotency = broken
    assert au.code(pipe.execute, au.ADMIN, "direct", "ads.budget_set", args, aid, "idem-5555") == "store_unavailable"
    assert pipe.table.rows["aiappr#" + aid]["status"] == "approved" and rec.ran == []
    pipe.deps.claim_idempotency = real
    assert pipe.execute(au.ADMIN, "direct", "ads.budget_set", args, aid, "idem-5555")["tool"] == "ads.budget_set"
    assert pipe.table.rows["aiappr#" + aid]["status"] == "consumed" and len(rec.ran) == 1
def test_duplicate_claim_leaves_the_approval_unspent_and_replay_stays_impossible():
    rec = au.Rec()
    pipe, args, aid = _approved(rec)
    rec.claimed.add("%s|ads.budget_set|idem-5555" % au.ADMIN.subject)
    assert au.code(pipe.execute, au.ADMIN, "direct", "ads.budget_set", args, aid, "idem-5555") == "duplicate_request"
    assert pipe.table.rows["aiappr#" + aid]["status"] == "approved" and rec.ran == []
    rec.claimed.clear()
    pipe.execute(au.ADMIN, "direct", "ads.budget_set", args, aid, "idem-5555")
    for _ in range(2):                                                                      # replay: approval consumed AND claim exists
        assert au.code(pipe.execute, au.ADMIN, "direct", "ads.budget_set", args, aid, "idem-5555") in ("approval_invalid", "duplicate_request")
    assert len(rec.ran) == 1
def test_unusable_approval_does_not_burn_the_idempotency_key():
    rec = au.Rec()
    pipe = au.build(rec)
    args = {"amount": 3}
    out = pipe.execute(au.ADMIN, "direct", "ads.budget_set", args, None, "idem-6666")
    aid = out["approval"]["id"]
    assert au.code(pipe.execute, au.ADMIN, "direct", "ads.budget_set", args, aid, "idem-6666") == "approval_invalid"   # still pending
    assert rec.claimed == set()
# ---- 6. request rows: validated before storing, and expire --------------------------------------------------
def test_request_rows_carry_a_ttl_attribute():
    e = tc.Env()
    e.say()
    req = [r for k, r in e.ai.rows.items() if k.startswith("aiws#req#")][0]
    assert req["expiresAt"] == req["createdAt"] + chat.REQUEST_TTL_SECS
    assert not any("expiresAt" in r for k, r in e.ai.rows.items() if k.startswith("aiws#conv#"))   # history is not auto-deleted
    a = ac.Env()
    a.svc.start(ac.ALICE, a.body())
    row = a.req()[0]
    assert row["expiresAt"] == row["createdAt"] + chat.REQUEST_TTL_SECS
def test_garbage_provider_or_model_is_refused_before_any_row_is_stored():
    e = tc.Env()
    for kw in ({"model": "x" * 5000}, {"provider": "../../p"}, {"model": "nope"}):
        assert tc.err(lambda: e.say(**kw)) in ("model_not_allowed", "provider_unsupported")
    assert e.ai.rows == {}
    a = ac.Env()
    assert ac.code(lambda: a.svc.start(ac.ALICE, a.body(model="x" * 5000))) == "model_not_allowed" and a.ai.rows == {}
# ---- 7. usage summary scope --------------------------------------------------------------------------------
def test_usage_summary_is_global_for_admins_and_own_rows_for_everyone_else(env):
    for i, (u, cost) in enumerate((("oli", 10), ("omar", 200), ("vi", 3000))):
        env.tables.t["ai"].rows["aiws#req#%040d" % i] = {"id": "aiws#req#%040d" % i, "kind": "request", "userId": u, "model": "mdl", "costMicroUsd": cost}
    summary = lambda who: env.call(who, "POST", "/ws-ai/tools/call", {"tool": "ws.ai_usage_summary", "arguments": {}})[1]["result"]["data"]  # noqa: E731
    admin, oper, viewer = summary(BOSS), summary(OPER), summary(VIEW)
    assert admin["sampled"] == 3 and admin["scope"] == "all"
    assert oper["sampled"] == 1 and oper["byModel"]["mdl"]["costMicroUsd"] == 10 and oper["scope"] == "own"
    assert viewer["sampled"] == 1 and viewer["byModel"]["mdl"]["costMicroUsd"] == 3000
    assert "omar" not in json.dumps(viewer)
# ---- 8. failed ledger settle is logged -----------------------------------------------------------------------
def test_failed_ledger_settle_emits_a_structured_content_free_event(capsys):
    e = tc.Env()
    e.gw.ledger.settle = lambda *a: (_ for _ in ()).throw(RuntimeError("ddb down: secret prompt text"))
    out = e.say(text="very private prompt")
    assert out["reply"] == "Hello back"                                                       # the paid completion is still delivered
    lines = [json.loads(x) for x in capsys.readouterr().out.splitlines() if x.startswith("{")]
    ev = [x for x in lines if x.get("event") == "ai_ledger_settle_failed"]
    assert len(ev) == 1 and ev[0]["errorType"] == "RuntimeError" and ev[0]["model"] == "mdl" and ev[0]["provider"] == "bedrock"
    assert "private prompt" not in json.dumps(ev) and "secret" not in json.dumps(ev)
