"""The single execution pipeline shared by AI-assisted, direct MCP and workflow runs.

Order, identical for all modes:
  authorize -> validate arguments -> rate limit -> (non-read) audit intent -> approval (request, or atomically
  consume an approved record bound to user, tenant, tool, argument hash and idempotency key) -> idempotency
  -> run -> redact/contain -> audit outcome.
A non-read call with no approval id creates a pending approval and returns status "approval_pending"; nothing runs.
Side effects (rate limit, audit, nonce and idempotency stores, clock) are injected so the pipeline is
unit-testable and the Lambda wires the existing DynamoDB tables.
"""
import os
import sys
import time
import uuid
from dataclasses import dataclass
from typing import Any, Callable, Dict, Optional

_HERE = os.path.dirname(os.path.abspath(__file__))
_HUB = os.path.join(_HERE, "..", "platform-hub")
if os.path.isdir(_HUB) and _HUB not in sys.path:
    sys.path.insert(0, _HUB)
import ph_core as core  # noqa: E402  (signed one-use approvals + canonical hashing, reused, not copied)

import aw_policy as policy  # noqa: E402
import aw_approvals as ap  # noqa: E402
import aw_safety as safety  # noqa: E402
import aw_store as _store  # noqa: E402
import re  # noqa: E402

CORRELATION = re.compile(r"[A-Za-z0-9._-]{8,64}")


GENERIC_OUTPUT = {"type": "object", "description": "Tool result data (no tool-specific schema registered)."}
class ExecError(Exception):
    def __init__(self, code: str, message: str, status: int = 403):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


@dataclass
class Tool:
    policy: policy.ToolPolicy
    schema: Dict[str, Any]
    handler: Callable[[policy.Principal, Dict[str, Any]], Any]
    output_schema: Optional[Dict[str, Any]] = None   # JSON Schema of result.data; None = generic object (safe default for new tools)


@dataclass
class Deps:
    rate_ok: Callable[[str, str, int], bool]           # (bucket, subject, per_minute) -> allowed; must fail closed
    audit: Callable[[Dict[str, Any]], Optional[str]]  # returns an audit id, or None when the write failed
    claim_idempotency: Callable[[str], bool]           # True when this key is new
    approvals: Optional[Any] = None                    # aw_approvals.ApprovalService; None => no write can run
    env: str = "prod"
    # Per-tool health (best effort, never blocks a call): record(tool, ok) after a run; read(tool) -> {"lastSuccessAt","lastErrorAt",...} or None.
    health_record: Optional[Callable[[str, bool], None]] = None
    health_read: Optional[Callable[[str], Optional[Dict[str, Any]]]] = None
    now: Callable[[], int] = lambda: int(time.time())




class Pipeline:
    def __init__(self, tools: Dict[str, Tool], deps: Deps):
        self.tools, self.deps = tools, deps

    def catalog(self, principal: policy.Principal, mode: str = "direct"):
        """Tools this principal may see, with permission text. Tools the role cannot run are not listed.
        Visibility ignores the MFA state so the UI can say "MFA required" instead of hiding the tool."""
        mfa_ok = policy.Principal(principal.subject, principal.role, True, principal.tenant, principal.grants)
        out = []
        for t in self.tools.values():
            if policy.decide(mfa_ok, t.policy, mode, self._probe_args(principal, t)).allow:
                d = policy.explain(t.policy)
                d["inputSchema"] = t.schema
                d["outputSchema"] = t.output_schema or GENERIC_OUTPUT
                d["correlation"] = {"resultField": "correlationId", "requestHeader": "X-Correlation-Id"}
                d.update(self._health(t.policy.name))
                out.append(d)
        return out

    def _health(self, name: str) -> Dict[str, Any]:
        """healthStatus: ok (last run succeeded), degraded (last run failed), unknown (no recorded run or store unreadable)."""
        row = None
        if self.deps.health_read:
            try:
                row = self.deps.health_read(name)
            except Exception:  # noqa: BLE001 - health is advisory; the catalog must still load
                row = None
        ok, bad = (row or {}).get("lastSuccessAt"), (row or {}).get("lastErrorAt")
        ok = ok if isinstance(ok, int) and not isinstance(ok, bool) else None
        bad = bad if isinstance(bad, int) and not isinstance(bad, bool) else None
        status = "unknown" if ok is None and bad is None else ("degraded" if bad is not None and (ok is None or bad > ok) else "ok")
        return {"healthStatus": status, "lastSuccessAt": ok, "lastErrorAt": bad}
    def _record(self, name: str, ok: bool) -> None:
        if self.deps.health_record:
            try:
                self.deps.health_record(name, ok)
            except Exception:  # noqa: BLE001 - never turns a finished call into a failure
                pass
    @staticmethod
    def _probe_args(principal, tool):
        return {"tenantId": principal.tenant} if tool.policy.tenant_scoped and principal.tenant else {}

    def execute(self, principal: Optional[policy.Principal], mode: str, name: str, args: Any,
                approval: Optional[str] = None, idempotency_key: Optional[str] = None,
                correlation_id: Optional[str] = None) -> Dict[str, Any]:
        d = self.deps
        cid = correlation_id if isinstance(correlation_id, str) and CORRELATION.fullmatch(correlation_id) else uuid.uuid4().hex
        if mode not in policy.MODES:
            raise ExecError("invalid_mode", "unknown execution mode", 400)
        if not isinstance(name, str) or not policy.TOOL_NAME.match(name):
            name = "invalid"
        tool = self.tools.get(name)
        subject = principal.subject if principal else "anonymous"
        ahash = core.args_hash(args if isinstance(args, dict) else {})

        def log(decision, outcome, detail="", approver=None):
            return d.audit({"action": "ai_workspace.tool", "correlationId": cid, "mode": mode, "tool": name,
                            "risk": tool.policy.risk if tool else "unknown",
                            "provider": tool.policy.provider if tool else "", "version": tool.policy.version if tool else "",
                            "costClass": tool.policy.cost_class if tool else "", "actor": subject,
                            "role": principal.role if principal else "none", "argsSha256": ahash,
                            "decision": decision, "outcome": outcome, "detail": safety.redact_text(detail)[:200], "approver": approver})

        # Throttle per identity BEFORE anything is audited, so denied calls cannot flood the audit table.
        if principal is not None and principal.valid() and not d.rate_ok("all", principal.subject, 120):
            raise ExecError("rate_limited", "rate limit exceeded", 429)
        decision = policy.decide(principal, tool.policy if tool else None, mode, args if isinstance(args, dict) else {})
        if not decision.allow:
            log("denied", "not_run", decision.reason)
            raise ExecError(decision.code, decision.reason, 401 if decision.code == "unauthenticated" else 403)
        try:
            clean = safety.check_args(tool.schema, args)
        except safety.SchemaError as e:
            log("rejected", "not_run", str(e))
            raise ExecError("invalid_arguments", str(e), 400)
        if not d.rate_ok(name, principal.subject, tool.policy.rate_per_minute):
            log("denied", "not_run", "rate limit")
            raise ExecError("rate_limited", "rate limit exceeded", 429)

        approver = None
        if decision.needs_approval:
            if not log("intent", "pending"):
                raise ExecError("audit_unavailable", "audit log unavailable; refusing a state-changing call", 503)
            if not idempotency_key or not (8 <= len(idempotency_key) <= 128):
                raise ExecError("idempotency_required", "an Idempotency-Key of 8-128 characters is required", 400)
            if d.approvals is None:
                raise ExecError("approvals_unavailable", "approval store not configured", 503)
            try:
                if not approval:
                    rec = d.approvals.request(principal, tool.policy, clean, idempotency_key)
                    log("approval_requested", "not_run", rec.get("id", ""))
                    return {"correlationId": cid, "tool": name, "mode": mode, "status": "approval_pending" if rec.get("status") == ap.PENDING else "approval_ready", "approval": rec}
                d.approvals.check(principal, approval, name, clean, idempotency_key)   # read-only: spends nothing
            except ap.ApprovalError as e:
                log("denied", "not_run", e.message)
                raise ExecError(e.code, e.message, e.status)
            # Claim BEFORE spending: a failed or duplicate claim must not burn the approval. Replay stays impossible:
            # the claim is one-use per (user, tool, key) and consume() is one conditional update on the approval.
            if not d.claim_idempotency("%s|%s|%s" % (principal.subject, name, idempotency_key)):
                log("replayed", "not_run", "duplicate idempotency key")
                raise ExecError("duplicate_request", "this request was already processed", 409)
            try:
                rec = d.approvals.consume(principal, approval, name, clean, idempotency_key)
            except ap.ApprovalError as e:
                log("denied", "not_run", e.message)
                raise ExecError(e.code, e.message, e.status)
            approver = str(rec.get("approver", ""))
        try:
            raw = tool.handler(principal, clean)
        except ExecError:
            raise
        except core.HubError as e:
            log("allowed", "error", str(e), approver)
            self._record(name, False)
            raise ExecError("tool_error", safety.redact_text(str(e))[:200], 502)
        except _store.StoreUnavailable as e:
            # A table the tool reads is unreachable or denied: say so (503, with the sanitised AWS error code) so operators
            # can tell a storage fault from a provider fault. The tool did not run; nothing was changed.
            log("allowed", "error", "store_unavailable:" + (str(e)[:64] or "unknown"), approver)
            raise ExecError("store_unavailable", "Workspace storage could not be read (%s). Nothing was changed; try again." % (str(e)[:64] or "unknown"), 503)
        except Exception as e:  # noqa: BLE001
            log("allowed", "error", type(e).__name__, approver)
            self._record(name, False)
            raise ExecError("tool_error", "tool failed", 502)
        wrapped, signals = safety.envelope(raw)
        self._record(name, True)
        log("allowed", "ok", ("injection signals: " + ",".join(signals)) if signals else "", approver)
        return {"correlationId": cid, "tool": name, "mode": mode, "result": wrapped}

