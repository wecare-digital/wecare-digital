"""Owner scope correction: excluded integrations must not appear in the registry, matrix, infra or env."""
import json
import re
from pathlib import Path
import ph_registry as reg

ROOT = Path(__file__).resolve().parents[3]
PATTERN = re.compile(r"firecrawl|tinyfish|context7|supabase|openseo|posthog|figma|bits\s*&\s*bolts|airp\b|"
                     r"coding[- ]agent|chatgpt[- ]space|\bnotion\b", re.I)
HUB_DIRS = [ROOT / "amplify/functions/integrations/platform-hub", ROOT / "amplify/functions/integrations/google-mcp"]
HUB_FILES = [ROOT / "infra/platform-hub.yml", ROOT / "infra/google-mcp.yml", ROOT / "scripts/platform_hub.py",
             ROOT / "docs/platform-hub/capability-matrix.json", ROOT / "docs/platform-hub/CAPABILITY_MATRIX.md"]


def test_registry_has_no_excluded_service():
    for d in reg.DESCRIPTORS:
        assert not PATTERN.search(" ".join([d.id, d.name, d.reuse, d.next_step, d.auth_mode])), d.id
        for secret, _ in d.secrets:
            assert not PATTERN.search(secret), secret


def test_no_excluded_name_in_hub_code_infra_or_docs():
    files = list(HUB_FILES) + [p for d in HUB_DIRS for p in d.rglob("*.py") if p.name != "ph_registry.py"]  # registry holds the deny-list itself
    files += [p for p in (ROOT / "docs/platform-hub").glob("*") if p.name not in ("OWNER-ACTIONS.md", "STATUS-REPORT.md") and p.is_file()]  # the two reports name the exclusions
    hits = []
    for p in files:
        if p.exists() and PATTERN.search(p.read_text(errors="ignore")):
            hits.append(str(p.relative_to(ROOT)))
    assert not hits, hits


def test_exclusion_list_is_complete():
    assert len(reg.EXCLUDED_INTEGRATIONS) == 12


def test_every_retained_provider_is_registered():
    wanted = {"aws-core", "aws-data-analytics", "aws-context", "google-cloud", "google-ads", "google-tag-manager",
              "google-ga4", "google-search-console", "google-merchant", "google-business-profile", "google-bigquery",
              "google-maps", "openai-platform", "openai-ads", "anthropic-claude", "google-gemini", "google-vertex",
              "amazon-bedrock", "meta-ads", "meta-devtools", "whatsapp-business", "github", "gitlab", "razorpay",
              "microsoft-advertising", "bing-webmaster", "indexnow", "schema-seo", "sinch", "plivo", "amadeus",
              "ecourts", "kiro-claude-code", "google-productivity"}
    assert wanted <= set(reg.BY_ID), sorted(wanted - set(reg.BY_ID))


def test_no_duplicate_ids():
    assert len(reg.BY_ID) == len(reg.DESCRIPTORS)


def test_monitoring_template_reuses_existing_notification_and_creates_no_infrastructure():
    text = (ROOT / "infra/platform-hub-monitoring.yml").read_text()
    types = set(re.findall(r"Type: (AWS::[A-Za-z0-9:]+)", text))
    assert types == {"AWS::CloudWatch::Alarm", "AWS::Logs::MetricFilter"}
    assert "wecare-alarm-notifications" in text
