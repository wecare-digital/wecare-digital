"""The unified registry export must carry every governance field and never invent a control."""
import importlib.util
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
spec = importlib.util.spec_from_file_location("mcp_registry_export", os.path.join(ROOT, "scripts/mcp_registry_export.py"))
reg_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reg_mod)
REGISTRY = reg_mod.build_registry()
REQUIRED = ("id", "provider", "servedBy", "inputSchema", "outputSchema", "credentialLocator", "permissions", "classification", "risk",
            "approval", "rateLimit", "costControl", "health", "lastSuccessfulExecution", "audit", "modes", "deployment")
EXCLUDED = re.compile(r"firecrawl|tinyfish|context7|supabase|openseo|posthog|figma|notion|cloudflare|workspace_mcp", re.I)


def test_every_tool_has_every_governance_field():
    assert REGISTRY["count"] == len(REGISTRY["tools"]) >= 40
    for t in REGISTRY["tools"]:
        for f in REQUIRED:
            assert f in t, (t["id"], f)
        assert t["inputSchema"].get("type") == "object"


def test_ids_are_unique_and_stable_shape():
    ids = [t["id"] for t in REGISTRY["tools"]]
    assert len(ids) == len(set(ids))
    assert all(re.fullmatch(r"[a-z][a-z0-9_.]{2,63}", i) for i in ids)


def test_non_read_tools_require_approval_and_read_tools_are_read():
    for t in REGISTRY["tools"]:
        if t["risk"] == "read":
            assert t["classification"] == "read" and t["approval"]["required"] is False
        else:
            assert t["classification"] == "write" and t["approval"]["required"] is True, t["id"]


def test_no_secret_values_and_no_excluded_integrations():
    blob = json.dumps(REGISTRY)
    assert not EXCLUDED.search(blob)
    assert not re.search(r"AKIA[0-9A-Z]{16}|-----BEGIN|sk-[A-Za-z0-9]{20,}|Bearer [A-Za-z0-9._-]{20,}", blob)


def test_unenforced_controls_are_null_not_invented():
    hub = [t for t in REGISTRY["tools"] if t["servedBy"].startswith("google-mcp (platform hub)")]
    assert hub and all(t["rateLimit"] is None and t["costControl"] is None for t in hub)
    ws = [t for t in REGISTRY["tools"] if t["servedBy"] == "ai-workspace"]
    assert ws and all(t["rateLimit"]["perMinute"] for t in ws)
    assert all(t["lastSuccessfulExecution"]["scope"] for t in REGISTRY["tools"])
def test_live_mount_flag_matches_the_deployed_google_mcp_tool_set():
    """`mounted` must come from the same builder call the Lambda makes, so the registry cannot claim tools the MCP does not serve."""
    import gm_tools
    mounted = {t["id"] for t in REGISTRY["tools"] if t["servedBy"].startswith("google-mcp") and t["deployment"]["mounted"]}
    assert {t["name"] for t in gm_tools.TOOLS} <= mounted
    assert "platform_federation_check" in mounted
    assert not any(i.startswith(("meta_", "bing_", "razorpay_", "openai_ads_", "sinch_", "plivo_", "amadeus_")) for i in mounted)
    assert all(t["deployment"]["mounted"] for t in REGISTRY["tools"] if t["servedBy"] == "ai-workspace")
