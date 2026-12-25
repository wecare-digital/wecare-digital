"""Retrieval over the bundled corpus: ranked, cited, bounded, secret-free, and registered under the normal policy."""
import json
import os
import re
import aw_knowledge as kb
import aw_tools
import aw_policy as policy
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
def test_search_returns_cited_ranked_passages():
    r = kb.search("google tag gateway xnsn", 5)
    assert r["results"] and len(r["results"]) <= 5
    assert all(x["source"].startswith("docs/platform-hub/") and x["text"] for x in r["results"])
    assert [x["score"] for x in r["results"]] == sorted((x["score"] for x in r["results"]), reverse=True)
    assert any("gateway" in (x["text"] + x["heading"]).lower() for x in r["results"])
def test_unmatched_query_returns_nothing_not_noise():
    assert kb.search("zzqxjv plugh", 5)["results"] == []
def test_query_and_limit_are_bounded():
    assert len(kb.search("provider " * 500, 8)["query"]) <= kb.MAX_QUERY
    assert all(len(x["text"]) <= 900 for x in kb.search("provider", 8)["results"])
def test_corpus_has_no_credential_shaped_text_and_no_generated_registry():
    blob = open(os.path.join(ROOT, "amplify/functions/integrations/ai-workspace/aw_corpus.json"), encoding="utf-8").read()
    assert not re.search(r"AKIA[0-9A-Z]{16}|-----BEGIN|sk-[A-Za-z0-9]{20,}|Bearer [A-Za-z0-9._-]{20,}|ghp_[A-Za-z0-9]{20,}", blob)
    assert not any(p["source"].endswith("TOOL-REGISTRY.md") for p in json.loads(blob)["passages"])
def test_tool_is_registered_read_only_and_ai_selectable_for_staff():
    tools = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [])
    t = tools["ws.knowledge_search"]
    assert t.policy.risk == policy.READ and t.policy.ai_exposed and t.policy.roles == frozenset({"Admin", "Operator", "Viewer"})
    out = t.handler(None, {"query": "owner actions merchant center"})
    assert out["results"]
def test_deploy_spec_packages_the_module_and_corpus():
    src = open(os.path.join(ROOT, "scripts/deploy_all_lambdas.py"), encoding="utf-8").read()
    assert '"aw_knowledge.py", "aw_corpus.json"' in src
def test_ranking_prefers_the_matching_document_and_ignores_question_words():
    top = kb.search("what is the google tag gateway path", 3)["results"]
    assert any("GOOGLE-TAG-GATEWAY.md" in x["source"] or "Tag Gateway" in x["heading"] for x in top[:2])
    top = kb.search("how to rollback the ai workspace lambda", 3)["results"]
    assert any("ollback" in x["heading"] for x in top[:3])
