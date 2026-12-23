"""Model-provider inventory with honest status.

Status is derived from evidence the caller supplies (secret metadata, last live probe). Nothing here
reports "connected" without a recorded successful live probe, and no secret value is read or returned.
"""
import time
from typing import Any, Callable, Dict, List, Optional

PROBE_MAX_AGE = 24 * 3600

# needs_secret = credential is an API key held in Secrets Manager (id supplied by configuration, checked by
# existence only); False = credentials come from IAM/WIF.
PROVIDERS = (
    {"id": "openai", "name": "OpenAI", "needs_secret": True, "auth": "API key (Secrets Manager)"},
    {"id": "anthropic", "name": "Anthropic Claude", "needs_secret": True, "auth": "API key (Secrets Manager)"},
    {"id": "bedrock", "name": "Amazon Bedrock", "needs_secret": False, "auth": "Lambda execution role (IAM)"},
    {"id": "vertex", "name": "Google Vertex AI", "needs_secret": False, "auth": "Workload Identity Federation -> service account"},
    {"id": "gemini", "name": "Google Gemini (on Vertex AI)", "needs_secret": False, "auth": "Workload Identity Federation (Vertex AI endpoint; not the Gemini Developer API)"},
)


def provider_status(secret_exists: Callable[[str], Optional[bool]],
                    probes: Dict[str, Dict[str, Any]], enabled: Dict[str, bool],
                    now: Optional[int] = None, secret_ids: Optional[Dict[str, str]] = None) -> List[Dict[str, Any]]:
    """probes[id] = {"ok": bool, "at": unix, "detail": str} from a real provider call, or absent.
    secret_exists returns True/False, or None when the check itself could not run."""
    now = int(time.time()) if now is None else now
    rows = []
    for p in PROVIDERS:
        row = {"id": p["id"], "name": p["name"], "method": p["auth"], "enabled": bool(enabled.get(p["id"]))}
        probe = probes.get(p["id"])
        if p["needs_secret"]:
            sid = (secret_ids or {}).get(p["id"])
            have = secret_exists(sid) if sid else False
            row["storage"] = {"locator": sid, "present": have}
            if not sid:
                status, why = "not_configured", "no credential id registered in configuration"
            elif have is None:
                status, why = "unknown", "secret metadata could not be checked"
            elif not have:
                status, why = "not_configured", "credential secret is missing"
            else:
                status, why = "configured", "credential exists; not yet proven by a live call"
        else:
            status, why = "unverified", "relies on IAM/WIF; no live probe recorded"
        if probe:
            fresh = now - int(probe.get("at", 0)) <= PROBE_MAX_AGE
            if probe.get("ok") and fresh and status in ("configured", "unverified"):
                status, why = "connected", "live probe succeeded %ds ago" % (now - int(probe["at"]))
            elif not probe.get("ok"):
                status, why = "failing", str(probe.get("detail", "last probe failed"))[:200]
            elif not fresh:
                why += "; last successful probe is older than 24h"
        if not row["enabled"] and status == "connected":
            why += "; disabled by policy"
        row["status"], row["detail"] = status, why
        rows.append(row)
    return rows
