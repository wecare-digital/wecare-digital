"""Human approvals for state-changing tool calls, stored in the existing AgentApprovals table.
An approval is a record, not a bearer token. It is bound at creation to: the requesting user, the tenant,
the tool, the SHA-256 of the canonical arguments, the resources named in the arguments, the risk class, a
hash of the Idempotency-Key and an expiry. Lifecycle (every step is ONE conditional DynamoDB update):
    pending --approve--> approved --consume--> consumed        (or rejected / expired)
 * decide:  only a different, permitted, MFA-enrolled Admin; never the requester; never a service identity.
 * consume: only the requester, only for the exact tool, arguments, tenant and idempotency key, only before
            expiry, and only once. A second use, a changed argument or a different key matches nothing.
The id is deterministic from (requester, tool, args hash, key hash), so a retry of the same request returns
the same record instead of creating a second one.
"""
import hashlib
import json
import time
from typing import Any, Callable, Dict, List, Optional
import ph_core as core
import aw_policy as policy
import aw_safety as safety
PREFIX = "aiappr#"
DEFAULT_TTL = 900
MAX_TTL = 3600
ARGS_VIEW_MAX = 4096   # bytes of the redacted argument rendering shown to the approver
NO_TENANT = "-"
PENDING, APPROVED, REJECTED, CONSUMED = "pending", "approved", "rejected", "consumed"
class ApprovalError(Exception):
    def __init__(self, code: str, message: str, status: int = 403):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status
def _h(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()
def tenant_key(principal: policy.Principal) -> str:
    return principal.tenant or NO_TENANT
def resources_of(args: Dict[str, Any]) -> List[str]:
    """Identifiers the call touches, shown to the approver and bound into the record."""
    out = []
    for k in sorted(args):
        v = args[k]
        if (k == "id" or k.endswith("Id")) and isinstance(v, (str, int)) and not isinstance(v, bool):
            out.append("%s=%s" % (k, str(v)[:80]))
    return out
def args_view(args: Dict[str, Any]) -> str:
    """Redacted canonical rendering of the arguments for the approver (the hash binds the real ones). Plain text, capped."""
    text = json.dumps(safety.redact(args), sort_keys=True, separators=(",", ":"), default=str, ensure_ascii=True)
    if len(text) > ARGS_VIEW_MAX:
        text = text[:ARGS_VIEW_MAX - 14] + "...[truncated]"
    return text
def approval_id(requester: str, tool: str, args_sha: str, key_sha: str) -> str:
    return _h("|".join((requester, tool, args_sha, key_sha)))[:40]
def _public(item: Dict[str, Any]) -> Dict[str, Any]:
    keys = ("id", "status", "requester", "tenant", "tool", "risk", "argsSha256", "resources", "createdAt",
            "expiresAt", "approver", "decidedAt", "consumedAt", "summary", "argsView")
    return {k: item.get(k) for k in keys if k in item}
class ApprovalService:
    def __init__(self, store: Any, approver_ok: Callable[[str], bool], now: Callable[[], int] = lambda: int(time.time())):
        """store: put_new(item)->bool, get(id)->dict|None, transition(id, require, live_at, updates)->bool,
        list_recent(limit)->list. approver_ok(subject) is the configured approver list (ai.approvers)."""
        self.store, self.approver_ok, self.now = store, approver_ok, now
    def request(self, principal: policy.Principal, pol: policy.ToolPolicy, args: Dict[str, Any],
                idempotency_key: str, ttl: int = DEFAULT_TTL) -> Dict[str, Any]:
        ttl = max(60, min(int(ttl), MAX_TTL))
        a_sha, k_sha = core.args_hash(args), _h(idempotency_key)
        aid, now = approval_id(principal.subject, pol.name, a_sha, k_sha), self.now()
        item = {"planHash": PREFIX + aid, "id": aid, "kind": "ai_tool", "status": PENDING,
                "requester": principal.subject, "tenant": tenant_key(principal), "tool": pol.name, "risk": pol.risk,
                "argsSha256": a_sha, "keySha256": k_sha, "resources": resources_of(args), "argsView": args_view(args), "createdAt": now,
                "expiresAt": now + ttl, "summary": "%s (%s)" % (pol.name, pol.risk)}
        if not self.store.put_new(item):
            existing = self.store.get(aid)
            if existing is None:
                raise ApprovalError("store_unavailable", "approval store unavailable", 503)
            st = existing.get("status")
            if st == CONSUMED:
                raise ApprovalError("duplicate_request", "this request was already processed", 409)
            if st == REJECTED:
                raise ApprovalError("approval_rejected", "this request was rejected; make a new request with a new Idempotency-Key", 403)
            if int(existing.get("expiresAt", 0)) <= now:
                raise ApprovalError("approval_expired", "this request expired; make a new request with a new Idempotency-Key", 409)
            return _public(existing)
        return _public(item)
    def decide(self, approver: policy.Principal, aid: str, decision: str) -> Dict[str, Any]:
        if decision not in ("approve", "reject"):
            raise ApprovalError("bad_decision", "decision must be approve or reject", 400)
        if not approver.valid() or approver.role != "Admin" or approver.subject.startswith("svc:") or approver.tenant:
            raise ApprovalError("forbidden", "only a signed-in administrator can decide approvals")
        if not approver.mfa:
            raise ApprovalError("mfa_required", "MFA is required to decide approvals")
        if not self.approver_ok(approver.subject):
            raise ApprovalError("forbidden", "you are not on the approver list")
        item = self.store.get(aid) if isinstance(aid, str) and len(aid) == 40 else None
        if item is None or item.get("kind") != "ai_tool":
            raise ApprovalError("not_found", "approval not found", 404)
        if item.get("tenant") != tenant_key(approver):
            raise ApprovalError("not_found", "approval not found", 404)
        if item.get("requester") == approver.subject:
            raise ApprovalError("self_approval", "the person who made a request cannot approve it")
        new = APPROVED if decision == "approve" else REJECTED
        ok = self.store.transition(aid, {"status": PENDING, "tenant": item.get("tenant")}, self.now(),
                                   {"status": new, "approver": approver.subject, "decidedAt": self.now()},
                                   forbid={"requester": approver.subject})
        if not ok:
            raise ApprovalError("not_pending", "approval is no longer pending (decided, consumed or expired)", 409)
        return _public(self.store.get(aid) or {**item, "status": new})
    def _requirements(self, principal: policy.Principal, tool: str, args: Dict[str, Any], idempotency_key: str) -> Dict[str, Any]:
        return {"status": APPROVED, "requester": principal.subject, "tenant": tenant_key(principal), "tool": tool,
                "argsSha256": core.args_hash(args), "keySha256": _h(idempotency_key)}
    def _refuse(self, principal: policy.Principal, aid: str) -> None:
        """Raise the ApprovalError that explains why an approval cannot be used (the record is not changed)."""
        cur = self.store.get(aid)
        if cur is None or cur.get("requester") != principal.subject:
            raise ApprovalError("approval_invalid", "approval not found for this request", 403)
        why = {CONSUMED: "approval was already used", PENDING: "approval has not been granted yet",
               REJECTED: "approval was rejected"}.get(cur.get("status"))
        if why is None:
            why = ("approval expired" if int(cur.get("expiresAt", 0)) <= self.now()
                   else "approval does not match this tool, arguments or idempotency key")
        else:
            if int(cur.get("expiresAt", 0)) <= self.now() and cur.get("status") != CONSUMED:
                why = "approval expired"
        raise ApprovalError("approval_invalid", why, 403)
    def check(self, principal: policy.Principal, aid: Any, tool: str, args: Dict[str, Any], idempotency_key: str) -> None:
        """Read-only: raise ApprovalError unless consume() would match right now. Spends nothing, so the caller can take
        its idempotency claim between check() and consume() without burning an approval when the claim fails."""
        if not isinstance(aid, str) or len(aid) != 40:
            raise ApprovalError("approval_required", "an approvalId from an approved request is required")
        cur = self.store.get(aid)
        if cur is not None and int(cur.get("expiresAt", 0)) > self.now() and all(
                cur.get(k) == v for k, v in self._requirements(principal, tool, args, idempotency_key).items()):
            return
        self._refuse(principal, aid)
    def consume(self, principal: policy.Principal, aid: Any, tool: str, args: Dict[str, Any], idempotency_key: str) -> Dict[str, Any]:
        """Atomically spend an approved record. Raises ApprovalError unless EVERY binding matches."""
        if not isinstance(aid, str) or len(aid) != 40:
            raise ApprovalError("approval_required", "an approvalId from an approved request is required")
        if self.store.transition(aid, self._requirements(principal, tool, args, idempotency_key), self.now(),
                                 {"status": CONSUMED, "consumedAt": self.now()}):
            return _public(self.store.get(aid) or {"id": aid})
        self._refuse(principal, aid)
    def inbox(self, principal: policy.Principal, limit: int = 100) -> List[Dict[str, Any]]:
        """Own requests for everyone; every other user's PENDING requests for permitted approvers only."""
        can_decide = (principal.role == "Admin" and principal.mfa and not principal.tenant
                      and not principal.subject.startswith("svc:") and self.approver_ok(principal.subject))
        out = []
        now = self.now()
        for it in self.store.list_recent(limit):
            if it.get("kind") != "ai_tool" or it.get("tenant") != tenant_key(principal):
                continue
            mine = it.get("requester") == principal.subject
            if not (mine or (can_decide and it.get("status") == PENDING)):
                continue
            row = _public(it)
            if row.get("status") in (PENDING, APPROVED) and int(row.get("expiresAt") or 0) <= now:
                row["status"] = "expired"
            row["mine"] = mine
            row["canDecide"] = bool(can_decide and not mine and row["status"] == PENDING)
            out.append(row)
        return sorted(out, key=lambda r: -int(r.get("createdAt") or 0))
