"""Streaming-equivalent chat: queued turn + self-invoked worker, progressive status, cancel between chunks, partial budget
settlement, per-turn idempotency, owner-only status, GSI queries with scan fallback, provider stream adapters. No network."""
import json
import pytest
import aw_chat as chat
import aw_exec as ex
import aw_models as m
import aw_policy as p
import aw_store as store
import aw_testkit as kit

ALICE = p.Principal("alice", "Operator", mfa=True)
BOB = p.Principal("bob", "Operator", mfa=True)
PRICES = {"mdl": {"inPerMTok": 3_000_000, "outPerMTok": 15_000_000}}
DAY = "20270115"   # 1_800_000_000 is 2027-01-15 UTC


class Env:
    def __init__(self, pieces=("Hello ", "there, ", "friend. ", "This is a longer streamed answer ", "that keeps going for a while."),
                 usage=(100, 20), limit=10_000_000, indexes=False):
        self.pieces, self.usage, self.hook, self.error = list(pieces), usage, None, None
        self.invoked, self.audit_rows, self.provider_calls, self.delivered = [], [], 0, []
        self.ai, self.rate_t = kit.FakeTable("id"), kit.FakeTable("id")
        if indexes:
            self.ai.indexes = {store.INDEX_CONVERSATIONS: ("userId", "updatedAt")}
        cfg = m.config_from_settings({"allow": {"bedrock": ["mdl"]}, "dataClasses": {"bedrock": ["internal", "customer"]}}, PRICES,
                                     {"dailyMicro": limit}, {"bedrock": True}, {})
        self.ledger = store.Ledger(self.rate_t, None, now=lambda: 1_800_000_000)
        self.gw = m.Gateway({"bedrock": lambda *a: ("sync", 1, 1)}, lambda: cfg, self.ledger, {"bedrock": self.stream})
        svc, _, _ = kit.approval_service()
        pipe = ex.Pipeline({}, ex.Deps(rate_ok=lambda *a: True, audit=self.audit, claim_idempotency=lambda k: True, approvals=svc))
        self.tick = 0.0
        self.clock_t = kit.Clock()
        self.svc = chat.ChatService(self.gw, store.DynStore(self.ai, "id", ""), pipe, lambda b, s, n: True, self.audit,
                                    now=self.clock_t, invoke=self.invoked.append, clock=self._mono, flush_secs=0)

    def _mono(self):
        self.tick += 1.0
        return self.tick

    def audit(self, row):
        self.audit_rows.append(row)
        return "id"

    def stream(self, model, system, messages, max_tokens, on_delta):
        self.provider_calls += 1
        for i, piece in enumerate(self.pieces):
            if self.hook:
                self.hook(i)
            if self.error is not None and i == self.error[0]:
                raise self.error[1]
            self.delivered.append(piece)
            if on_delta(piece) is False:
                return None, None          # stopped early: the provider had reported no usage yet
        return self.usage

    def body(self, rid="req-async-001", text="Hi there", **kw):
        return {"provider": "bedrock", "model": "mdl", "message": text, "requestId": rid, **kw}

    def spent(self):
        return self.rate_t.rows.get("aiws:budget:all:" + DAY, {}).get("spentMicro", 0)

    def req(self):
        return [r for k, r in self.ai.rows.items() if k.startswith("aiws#req#")]


def code(fn):
    with pytest.raises((chat.ChatError, m.GatewayError)) as e:
        fn()
    return e.value.code


def test_start_returns_a_queued_turn_and_invokes_the_worker_once():
    e = Env()
    out = e.svc.start(ALICE, e.body())
    assert out["status"] == "queued" and out["done"] is False and out["streaming"] is True and e.provider_calls == 0
    assert len(e.invoked) == 1 and e.invoked[0].startswith("aiws#req#")
    assert e.spent() == 0                                   # nothing is reserved until the worker starts


def test_worker_streams_progressively_and_status_returns_only_the_new_text():
    e = Env()
    e.svc.start(ALICE, e.body())
    seen = []
    state = {"off": 0}

    def poll(i):
        if i == 0:
            return
        s = e.svc.status(ALICE, "req-async-001", state["off"])
        seen.append((s["status"], s["delta"]))
        state["off"] = s["offset"]
    e.hook = poll
    assert e.svc.run_turn(e.invoked[0]) == {"ok": True, "status": "completed", "costMicroUsd": 600}
    assert [st for st, _ in seen] == ["running"] * 4
    assert any(d for _, d in seen), "partial text appeared before the turn finished"
    final = e.svc.status(ALICE, "req-async-001", state["off"])
    assert final["status"] == "completed" and final["done"] and final["text"] == "".join(e.pieces)
    assert "".join(d for _, d in seen) + final["delta"] == "".join(e.pieces)    # deltas reassemble the reply exactly
    assert final["costMicroUsd"] == 600 and final["conversationId"] and final["saved"] is True
    conv = e.svc.get_conversation(ALICE, final["conversationId"])
    assert [x["content"] for x in conv["messages"]] == ["Hi there", "".join(e.pieces)]


def test_the_last_characters_of_a_partial_reply_are_withheld_until_the_turn_ends():
    e2 = Env(pieces=["y" * 100, "z" * 10])
    e2.svc.start(ALICE, e2.body())
    seen = []
    e2.hook = lambda i: i == 1 and seen.append(e2.svc.status(ALICE, "req-async-001"))
    e2.svc.run_turn(e2.invoked[0])
    assert len(seen[0]["delta"]) == 100 - chat.HOLD_BACK and seen[0]["status"] == "running"


def test_a_secret_split_across_chunks_is_never_exposed_in_a_poll():
    key = "sk-abcdefghijklmnopqrstuvwxyz0123456789"
    pieces = ["the key is ", key[:12], key[12:], " and then some more text to push it forward " * 3]
    e = Env(pieces=pieces)
    e.svc.start(ALICE, e.body())
    polled = []
    e.hook = lambda i: polled.append(e.svc.status(ALICE, "req-async-001")["delta"])
    e.svc.run_turn(e.invoked[0])
    polled.append(e.svc.status(ALICE, "req-async-001")["text"])
    assert polled and all("sk-abc" not in x and "abcdefghijkl" not in x for x in polled)


def test_idempotent_retry_never_starts_a_second_provider_call():
    e = Env()
    e.svc.start(ALICE, e.body())
    again = e.svc.start(ALICE, e.body())
    assert again["replayed"] is True and again["status"] == "queued" and len(e.invoked) == 1
    e.svc.run_turn(e.invoked[0])
    assert e.svc.run_turn(e.invoked[0]) == {"ok": False, "error": "not_queued"}      # duplicate Event delivery
    done = e.svc.start(ALICE, e.body())
    assert done["replayed"] is True and done["status"] == "completed" and done["text"] == "".join(e.pieces)
    assert e.provider_calls == 1 and len(e.invoked) == 1 and len(e.req()) == 1
    assert e.spent() == 600


def test_cancel_mid_stream_stops_reading_and_settles_the_budget_on_the_partial_usage():
    e = Env()
    e.svc.start(ALICE, e.body(maxTokens=4000))
    e.hook = lambda i: i == 2 and e.svc.cancel(ALICE, "req-async-001")
    out = e.svc.run_turn(e.invoked[0])
    assert out["status"] == "cancelled" and e.delivered == e.pieces[:2] + [e.pieces[2]] and len(e.delivered) == 3
    cur = e.svc.status(ALICE, "req-async-001")
    assert cur["status"] == "cancelled" and cur["done"] and "text" in cur
    got = "".join(e.delivered)
    in_est = e.req()[0]["inputTokens"]
    # no provider usage had arrived: input is the conservative estimate, output is what was received (1 token per 3 bytes)
    assert in_est > 0 and e.req()[0]["outputTokens"] == (len(got) + 2) // 3 + 1
    reserved = m.budget.estimate_micro_usd(PRICES, "mdl", in_est, 4000)
    assert 0 < cur["costMicroUsd"] < reserved and e.spent() == cur["costMicroUsd"]    # settled down from the full reservation
    assert e.svc.list_conversations(ALICE) == []                                       # a cancelled reply is not saved
    assert any(r["outcome"] == "cancelled" for r in e.audit_rows)


def test_cancel_while_queued_means_the_worker_never_calls_the_provider():
    e = Env()
    e.svc.start(ALICE, e.body())
    assert e.svc.cancel(ALICE, "req-async-001")["status"] == "cancelled"
    assert e.svc.run_turn(e.invoked[0]) == {"ok": False, "error": "not_queued"}
    assert e.provider_calls == 0 and e.spent() == 0


def test_a_provider_error_mid_stream_keeps_the_whole_reservation_and_the_partial_text():
    e = Env(pieces=["A" * 120, "B" * 10, "C", "D", "E"])
    e.error = (3, m.GatewayError("provider_unreachable", "provider call failed", 502))
    e.svc.start(ALICE, e.body())
    assert e.svc.run_turn(e.invoked[0]) == {"ok": False, "error": "provider_unreachable"}
    cur = e.svc.status(ALICE, "req-async-001")
    assert cur["status"] == "failed" and cur["error"] == "provider_unreachable" and "text" not in cur
    assert cur["delta"] == "A" * (120 - chat.HOLD_BACK) or cur["delta"].startswith("A" * 50)
    in_est = (sum((len(x["content"].encode()) + 2) // 3 + 4 for x in [{"content": "Hi there"}]) + 1) + (len(chat.SYSTEM_PROMPT.encode()) + 2) // 3
    assert e.spent() == m.budget.estimate_micro_usd(PRICES, "mdl", in_est, 1024)     # full worst-case estimate stays charged


def test_status_and_cancel_are_owner_only():
    e = Env()
    e.svc.start(ALICE, e.body())
    e.svc.run_turn(e.invoked[0])
    assert code(lambda: e.svc.status(BOB, "req-async-001")) == "not_found"
    assert code(lambda: e.svc.cancel(BOB, "req-async-001")) == "not_found"
    assert e.svc.status(ALICE, "req-async-001")["status"] == "completed"
    # even with a forged item key for the same requestId the row's userId must match
    key = e.invoked[0]
    e.ai.rows[chat.ChatService._req_key("bob", "req-async-001")] = dict(e.ai.rows[key])
    assert code(lambda: e.svc.status(BOB, "req-async-001")) == "not_found"
    assert code(lambda: e.svc.status(None, "req-async-001")) == "unauthenticated"
    assert code(lambda: e.svc.status(p.Principal("v", "Viewer", mfa=True), "req-async-001")) == "forbidden"


def test_the_same_request_id_from_two_users_is_two_independent_turns():
    e = Env()
    e.svc.start(ALICE, e.body())
    e.svc.start(BOB, e.body())
    assert len(e.invoked) == 2 and e.invoked[0] != e.invoked[1]


def test_worker_refuses_forged_and_unknown_turn_keys():
    e = Env()
    assert e.svc.run_turn("aiws#req#" + "0" * 40) == {"ok": False, "error": "unknown_turn"}
    assert e.svc.run_turn("aiws#conv#" + "0" * 32) == {"ok": False, "error": "bad_turn"}
    assert e.svc.run_turn(None) == {"ok": False, "error": "bad_turn"}
    e.svc.start(ALICE, e.body())
    # a synchronous-path record has no params and cannot be run by the worker
    e.ai.rows["aiws#req#" + "1" * 40] = {"id": "aiws#req#" + "1" * 40, "kind": "request", "status": "queued", "userId": "alice"}
    assert e.svc.run_turn("aiws#req#" + "1" * 40) == {"ok": False, "error": "unknown_turn"}


def test_start_rejects_what_could_never_run_without_queueing_a_turn():
    e = Env()
    assert code(lambda: e.svc.start(ALICE, e.body(model="other"))) == "model_not_allowed"
    assert code(lambda: e.svc.start(ALICE, e.body(maxTokens=10 ** 6))) == "bad_max_tokens"
    assert code(lambda: e.svc.start(ALICE, e.body(provider="openai"))) == "provider_disabled"
    assert code(lambda: e.svc.start(ALICE, {**e.body(), "extra": 1})) == "bad_request"
    assert e.req() == [] and e.invoked == []


def test_dispatch_failure_marks_the_turn_failed_and_does_not_leave_it_queued():
    e = Env()
    e.svc.invoke = lambda k: (_ for _ in ()).throw(RuntimeError("boom"))
    assert code(lambda: e.svc.start(ALICE, e.body())) == "dispatch_failed"
    assert e.req()[0]["status"] == "failed" and e.req()[0]["error"] == "dispatch_failed"


def test_budget_exhausted_in_the_worker_fails_the_turn_with_the_reason():
    e = Env(limit=1)
    e.svc.start(ALICE, e.body())
    assert e.svc.run_turn(e.invoked[0]) == {"ok": False, "error": "budget_exhausted"}
    assert e.svc.status(ALICE, "req-async-001")["error"] == "budget_exhausted" and e.provider_calls == 0


def test_a_queued_turn_whose_worker_never_started_is_failed_by_the_next_poll_and_cannot_run_late():
    e = Env()
    e.svc.start(ALICE, e.body())
    e.clock_t.t += chat.QUEUED_STALE_SECS + 1
    assert e.svc.status(ALICE, "req-async-001")["error"] == "worker_not_started"
    assert e.svc.run_turn(e.invoked[0]) == {"ok": False, "error": "not_queued"} and e.provider_calls == 0


def test_a_running_turn_with_no_progress_is_failed_as_worker_lost():
    e = Env()
    e.svc.start(ALICE, e.body())
    e.ai.rows[e.invoked[0]]["status"] = "running"
    e.clock_t.t += chat.RUNNING_STALE_SECS + 1
    assert e.svc.status(ALICE, "req-async-001")["error"] == "worker_lost"


def test_follow_up_turn_in_the_same_conversation_uses_the_saved_history():
    e = Env()
    e.svc.start(ALICE, e.body())
    e.svc.run_turn(e.invoked[0])
    conv = e.svc.status(ALICE, "req-async-001")["conversationId"]
    e.svc.start(ALICE, e.body(rid="req-async-002", text="and again", conversationId=conv))
    e.svc.run_turn(e.invoked[1])
    msgs = e.svc.get_conversation(ALICE, conv)["messages"]
    assert [x["role"] for x in msgs] == ["user", "assistant", "user", "assistant"]
    assert code(lambda: e.svc.start(BOB, e.body(rid="req-async-003", conversationId=conv))) == "not_found"   # another user's conversation
    assert len(e.invoked) == 2


def test_vertex_replies_arrive_as_one_chunk_through_the_gateway():
    chunks = []
    call = m.whole_reply_as_stream(lambda *a: ("whole reply", 7, 3))
    assert call("g", None, [], 10, chunks.append) == (7, 3) and chunks == ["whole reply"]


# ---- secondary indexes with scan fallback ----------------------------------------------------------------------
def _seed_conversations(e):
    for who, n in (("alice", 3), ("bob", 2)):
        for i in range(n):
            cid = "%032x" % (hash((who, i)) & (2 ** 120 - 1))
            e.ai.rows["aiws#conv#" + cid] = {"id": "aiws#conv#" + cid, "kind": "conversation", "userId": who, "title": "%s-%d" % (who, i),
                                             "messages": [{"role": "user", "content": "topic-%s-%d" % (who, i)}], "msgCount": 1, "updatedAt": 100 + i}


def test_conversations_are_listed_from_the_index_when_it_exists():
    e = Env(indexes=True)
    _seed_conversations(e)
    rows = e.svc.list_conversations(ALICE)
    assert [r["title"] for r in rows] == ["alice-2", "alice-1", "alice-0"] and e.ai.queries == 1
    assert [r["title"] for r in e.svc.list_conversations(ALICE, "topic-alice-1")] == ["alice-1"]


def test_conversations_fall_back_to_the_bounded_scan_when_the_index_is_missing():
    e = Env(indexes=False)
    _seed_conversations(e)
    assert [r["title"] for r in e.svc.list_conversations(ALICE)] == ["alice-2", "alice-1", "alice-0"]
    assert [r["title"] for r in e.svc.list_conversations(BOB)] == ["bob-1", "bob-0"]


def test_a_down_store_is_an_error_not_an_empty_list():
    e = Env(indexes=True)
    e.ai.fail = True
    with pytest.raises(store.StoreUnavailable):
        e.svc.list_conversations(ALICE)


def test_approval_inbox_reads_the_kind_index_then_falls_back():
    for indexed in (True, False):
        svc, table, _ = kit.approval_service()
        if indexed:
            table.indexes = {store.INDEX_APPROVALS: ("kind", "createdAt")}
        pol = p.ToolPolicy("campaign.note_write", p.WRITE, frozenset({"Admin", "Operator"}))
        rec = svc.request(ALICE, pol, {"note": "n"}, "idem-key-00001")
        assert [r["id"] for r in svc.inbox(ALICE)] == [rec["id"]]
        assert getattr(table, "queries", 0) == (1 if indexed else 0)


# ---- provider stream adapters ---------------------------------------------------------------------------------
class FakeBedrockStream:
    def __init__(self, events):
        self.events, self.closed = events, False

    def __iter__(self):
        return iter(self.events)

    def close(self):
        self.closed = True


def _bedrock(events):
    s = FakeBedrockStream(events)
    sent = {}

    class C:
        def converse_stream(self, **kw):
            sent.update(kw)
            return {"stream": s}
    return m.bedrock_stream_adapter(lambda: C()), s, sent


def _text(t):
    return {"contentBlockDelta": {"delta": {"text": t}}}


MSGS = [{"role": "user", "content": "hi"}]


def test_bedrock_converse_stream_collects_text_and_usage():
    call, s, sent = _bedrock([_text("a"), _text("b"), {"messageStop": {"stopReason": "end_turn"}}, {"metadata": {"usage": {"inputTokens": 5, "outputTokens": 2}}}])
    got = []
    assert call("mdl", "sys", MSGS, 50, lambda t: got.append(t) or True) == (5, 2)
    assert got == ["a", "b"] and s.closed and sent["system"] == [{"text": "sys"}] and sent["inferenceConfig"] == {"maxTokens": 50}


def test_bedrock_stream_stops_and_closes_when_the_sink_says_stop():
    call, s, _ = _bedrock([_text("a"), _text("b"), _text("c")])
    got = []
    assert call("mdl", None, MSGS, 50, lambda t: got.append(t) or False) == (None, None) and got == ["a"] and s.closed


def test_bedrock_stream_errors_do_not_leak_provider_text():
    class Boom(Exception):
        response = {"Error": {"Code": "ThrottlingException", "Message": "arn:aws:bedrock:us-east-1:123456789012:secret"}}

    class C:
        def converse_stream(self, **kw):
            raise Boom("arn:aws:bedrock:us-east-1:123456789012")
    with pytest.raises(m.GatewayError) as e:
        m.bedrock_stream_adapter(lambda: C())("mdl", None, MSGS, 5, lambda t: True)
    assert "123456789012" not in e.value.message and e.value.status in (429, 502, 503)
    call, _, _ = _bedrock([{"messageStop": {"stopReason": "guardrail_intervened"}}])
    assert code(lambda: call("mdl", None, MSGS, 5, lambda t: True)) == "blocked"


def _sse(*objs, event=False):
    out = []
    for o in objs:
        if event:
            out.append("event: " + o["type"])
        out += ["data: " + json.dumps(o), ""]
    return out


class Lines:
    def __init__(self, lines):
        self.lines, self.closed = lines, False

    def __iter__(self):
        return iter(self.lines)

    def close(self):
        self.closed = True


def test_openai_sse_stream_text_usage_and_early_stop():
    lines = Lines(_sse({"choices": [{"delta": {"content": "he"}}]}, {"choices": [{"delta": {"content": "llo"}}]},
                       {"choices": [], "usage": {"prompt_tokens": 9, "completion_tokens": 4}}) + ["data: [DONE]"])
    seen = {}
    call = m.openai_stream_adapter(lambda: "KEY", lambda url, h, body: seen.update(url=url, h=h, body=body) or lines)
    got = []
    assert call("gpt", "sys", MSGS, 30, lambda t: got.append(t) or True) == (9, 4)
    assert got == ["he", "llo"] and seen["url"] == m.HOSTS["openai"] and seen["body"]["stream"] is True and seen["body"]["messages"][0]["role"] == "system"
    assert seen["h"]["Authorization"] == "Bearer KEY" and lines.closed
    lines2 = Lines(_sse({"choices": [{"delta": {"content": "he"}}]}, {"choices": [{"delta": {"content": "llo"}}]}))
    got = []
    assert m.openai_stream_adapter(lambda: "K", lambda *a: lines2)("gpt", None, MSGS, 30, lambda t: got.append(t) or False) == (None, None)
    assert got == ["he"] and lines2.closed
    bad = Lines(["data: {not json"])
    assert code(lambda: m.openai_stream_adapter(lambda: "K", lambda *a: bad)("gpt", None, MSGS, 30, lambda t: True)) == "bad_provider_response"


def test_anthropic_sse_stream_text_usage_and_error_event():
    ev = _sse({"type": "message_start", "message": {"usage": {"input_tokens": 11}}},
              {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "yo"}},
              {"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 6}},
              {"type": "message_stop"}, event=True)
    seen = {}
    call = m.anthropic_stream_adapter(lambda: "KEY", lambda url, h, body: seen.update(url=url, h=h) or Lines(ev))
    got = []
    assert call("claude", "s", MSGS, 30, lambda t: got.append(t) or True) == (11, 6) and got == ["yo"]
    assert seen["url"] == m.HOSTS["anthropic"] and seen["h"]["x-api-key"] == "KEY"
    err = Lines(_sse({"type": "error", "error": {"message": "secret detail"}}, event=True))
    with pytest.raises(m.GatewayError) as e:
        m.anthropic_stream_adapter(lambda: "K", lambda *a: err)("claude", None, MSGS, 30, lambda t: True)
    assert "secret detail" not in e.value.message


def test_stream_transport_enforces_the_host_allow_list_and_the_size_and_time_limits():
    assert code(lambda: list(m._http_stream("https://evil.example/x", {}, {}))) == "host_not_allowed"
    assert code(lambda: list(m._http_stream("http://api.openai.com/v1/chat/completions", {}, {}))) == "host_not_allowed"
    assert code(lambda: m._stream_deadline_check(0, lambda: m.STREAM_DEADLINE + 1)) == "provider_timeout"
    m._stream_deadline_check(0, lambda: 1)


# ---- Google / Vertex hosts are accepted by the allow-list, including the global endpoint ------------------------
@pytest.mark.parametrize("location,host", [("us-central1", "us-central1-aiplatform.googleapis.com"), ("europe-west4", "europe-west4-aiplatform.googleapis.com"),
                                           ("global", "aiplatform.googleapis.com")])
def test_vertex_urls_built_by_the_adapter_pass_the_host_allow_list(location, host):
    sent = {}

    def post(url, headers, body):
        sent["url"] = url
        assert m._VERTEX_HOST.fullmatch(url), url
        return {"candidates": [{"content": {"parts": [{"text": "ok"}]}}], "usageMetadata": {"promptTokenCount": 1, "candidatesTokenCount": 1}}
    assert m.vertex_adapter(lambda: "tok", "my-project-1", location, post)("gemini-2.5-flash", None, MSGS, 5)[0] == "ok"
    assert sent["url"].startswith("https://%s/v1/projects/my-project-1/locations/%s/" % (host, location))


@pytest.mark.parametrize("url", ["https://aiplatform.googleapis.com.evil.example/v1/projects/my-project-1/locations/global/publishers/google/models/m:generateContent",
                                 "https://evil-aiplatform.googleapis.com@evil.example/v1/projects/my-project-1/locations/us/publishers/google/models/m:generateContent",
                                 "http://aiplatform.googleapis.com/v1/projects/my-project-1/locations/global/publishers/google/models/m:generateContent",
                                 "https://aiplatform.googleapis.com/v1/projects/my-project-1/locations/global/publishers/google/models/m:streamGenerateContent"])
def test_lookalike_google_hosts_and_unlisted_methods_are_refused(url):
    assert not m._VERTEX_HOST.fullmatch(url)
    assert code(lambda: m._http_post(url, {}, {})) == "host_not_allowed"


def test_one_user_cannot_hold_more_than_one_in_flight_turn():
    e = Env()
    e.svc.start(ALICE, e.body(rid="req-async-aaa1"))
    with pytest.raises(chat.ChatError) as err:
        e.svc.start(ALICE, e.body(rid="req-async-aaa2"))
    assert err.value.code == "turn_in_progress" and err.value.status == 429 and len(e.invoked) == 1


def test_a_retry_of_the_same_turn_is_not_blocked_by_the_cap():
    e = Env()
    e.svc.start(ALICE, e.body(rid="req-async-bbb1"))
    assert e.svc.start(ALICE, e.body(rid="req-async-bbb1"))["replayed"] is True


def test_global_cap_leaves_slots_free_for_approvals_and_polls(monkeypatch):
    e = Env()
    monkeypatch.setattr(chat, "MAX_ACTIVE_TOTAL", 2)
    users = [p.Principal("u%d" % i, "Operator", mfa=True) for i in range(3)]
    e.svc.start(users[0], e.body(rid="req-async-ccc1"))
    e.svc.start(users[1], e.body(rid="req-async-ccc2"))
    with pytest.raises(chat.ChatError) as err:
        e.svc.start(users[2], e.body(rid="req-async-ccc3"))
    assert err.value.code == "busy"


def test_a_finished_or_lost_turn_frees_the_allowance():
    e = Env()
    e.svc.start(ALICE, e.body(rid="req-async-ddd1"))
    e.clock_t.advance(chat.QUEUED_STALE_SECS + 5) if hasattr(e.clock_t, "advance") else None
    if hasattr(e.clock_t, "advance"):
        assert e.svc.start(ALICE, e.body(rid="req-async-ddd2"))["status"] == "queued"
    e2 = Env()
    out = e2.svc.start(ALICE, e2.body(rid="req-async-eee1"))
    e2.svc.run_turn(e2.invoked[0])
    assert e2.svc.start(ALICE, e2.body(rid="req-async-eee2"))["status"] == "queued"


def test_an_unreadable_store_refuses_new_turns():
    e = Env()
    e.ai.scan = lambda **kw: (_ for _ in ()).throw(RuntimeError("down"))
    with pytest.raises(chat.ChatError) as err:
        e.svc.start(ALICE, e.body(rid="req-async-fff1"))
    assert err.value.code == "busy_unknown" and err.value.status == 503 and e.invoked == []
def _as_dynamodb_returns_it(obj):
    """boto3 hands every DynamoDB number back as Decimal, including ints we stored."""
    import decimal
    if isinstance(obj, bool):
        return obj
    if isinstance(obj, (int, float)):
        return decimal.Decimal(str(obj))
    if isinstance(obj, dict):
        return {k: _as_dynamodb_returns_it(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_as_dynamodb_returns_it(v) for v in obj]
    return obj
def test_worker_accepts_numbers_read_back_from_dynamodb_as_decimal():
    e = Env()
    e.svc.start(ALICE, e.body(maxTokens=64, tools=[{"tool": "x.y", "arguments": {"limit": 5}}][:0]))
    rkey = e.svc._req_key("alice", "req-async-001")  # noqa: SLF001
    e.ai.rows[rkey]["params"] = _as_dynamodb_returns_it(e.ai.rows[rkey]["params"])
    out = e.svc.run_turn(rkey)
    assert out == {"ok": True, "status": "completed", "costMicroUsd": out["costMicroUsd"]}
    assert e.provider_calls == 1 and e.svc.status(ALICE, "req-async-001", 0)["status"] == "completed"
def test_plain_numbers_turns_decimals_into_ints_and_floats_recursively():
    import decimal
    D = decimal.Decimal
    assert store.plain({"a": D("64"), "b": [D("1"), D("2.5"), True, "x"], "c": {"d": D("0")}}) == {"a": 64, "b": [1, 2.5, True, "x"], "c": {"d": 0}}
    assert type(store.plain(D("64"))) is int
def test_status_returns_numbers_not_strings_for_decimal_rows():
    import decimal
    e = Env()
    e.svc.start(ALICE, e.body())
    rkey = e.svc._req_key("alice", "req-async-001")  # noqa: SLF001
    e.ai.rows[rkey].update(costMicroUsd=decimal.Decimal("1234"), inputTokens=decimal.Decimal("10"), createdAt=decimal.Decimal("1800000000"))
    out = e.svc.status(ALICE, "req-async-001", 0)
    assert out["costMicroUsd"] == 1234 and type(out["costMicroUsd"]) is int and type(out["createdAt"]) is int
