"""Initial tool catalog. Read-only, metadata-level tools over existing AWS resources.

Deliberately small: every tool here is READ, so nothing in this slice can change state. State-changing
tools (campaign edits, budgets, refunds) are added one at a time, each with a policy, an approval
flow and tests, and only after the owner approves the individual capability.
"""
from typing import Any, Callable, Dict

import aw_exec as ex
import aw_policy as p
import aw_providers as providers
import aw_safety as safety

R = frozenset
OBJ = {"type": "object", "properties": {}, "additionalProperties": False}


def build_tools(secret_exists: Callable[[str], Any], secret_ids: Callable[[], Dict[str, str]], probes: Callable[[], Dict[str, Any]],
                enabled: Callable[[], Dict[str, bool]], usage_rows: Callable[[int], list],
                audit_rows: Callable[[int], list]) -> Dict[str, ex.Tool]:
    def providers_status(principal, args):
        return {"providers": providers.provider_status(secret_exists, probes(), enabled(), None, secret_ids())}

    def usage_summary(principal, args):
        rows = [r for r in usage_rows(args.get("limit", 200)) if r.get("kind", "request") == "request"]  # not conversation rows
        if principal.role != "Admin":      # global usage is an administrator view; others see only their own calls
            rows = [r for r in rows if r.get("userId") == principal.subject]
        by_model: Dict[str, Dict[str, int]] = {}
        for r in rows:
            m = by_model.setdefault(str(r.get("model", "unknown")), {"calls": 0, "costMicroUsd": 0})
            m["calls"] += 1
            m["costMicroUsd"] += int(r.get("costMicroUsd", 0) or 0)
        return {"sampled": len(rows), "byModel": by_model,
                "scope": "all" if principal.role == "Admin" else "own",
                "note": "Sampled from the AI interactions table; empty until AI conversations are enabled."}

    def audit_recent(principal, args):
        rows = audit_rows(args.get("limit", 50))
        return {"note": "Unordered sample of up to the requested number of audit rows, not the latest.", "events": [{k: r.get(k) for k in ("timestamp", "action", "userId", "resourceType", "resourceId")}
                           for r in rows]}

    lim = lambda hi: {"type": "object", "properties": {"limit": {"type": "integer", "minimum": 1, "maximum": hi}},  # noqa: E731
                      "additionalProperties": False}
    tools = [
        (p.ToolPolicy("ws.providers_status", p.READ, R({"Admin", "Operator"}), ai_exposed=True, provider="aws-secrets", requires_mfa=True,
                      description="AI provider credential metadata and last live-probe result",
                      permission="Reads secret NAMES and existence only. Never reads secret values."), OBJ, providers_status),
        (p.ToolPolicy("ws.ai_usage_summary", p.READ, R({"Admin", "Operator", "Viewer"}), ai_exposed=True, version="1.2.0",
                      description="AI call counts and cost by model",
                      permission="Reads the AI interactions table (counts and cost only, no prompts). Administrators see all users; everyone else sees only their own calls."), lim(500), usage_summary),
        (p.ToolPolicy("ws.audit_recent", p.READ, R({"Admin"}), requires_mfa=True, sensitivity="customer", rate_per_minute=10,
                      description="Most recent audit events",
                      permission="Administrators only. Reads action, actor, resource; details are not returned."), lim(200), audit_recent),
    ]
    return {pol.name: ex.Tool(pol, schema, fn) for pol, schema, fn in tools}


__all__ = ["build_tools", "safety"]
