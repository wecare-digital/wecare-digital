"""DynamoDB adapters over EXISTING tables (no new table, index or key):
  AgentApprovalsTable  (hash key planHash)  approval records, key prefix aiappr#, plus aiidem# claims
  AIInteractionsTable  (hash key id)        conversations aiws#conv#, chat requests/usage aiws#req#
  RateLimitTable       (hash key id)        per-minute counters and the daily spend ledger, key prefix aiws:
Every state change that must be atomic is ONE conditional update. Store failures raise StoreUnavailable and
callers fail closed. These tables are owned by the legacy stack and are not defined in this repo, so the secondary
indexes below are created by the owner (commands in docs/platform-hub/AI-WORKSPACE-DEPLOY.md). Listing uses a Query on
the index when it exists and falls back to a bounded, filtered Scan when it does not (or the Query fails), so the
code works before and after the indexes are created. The Scan is correct for one team's volume only.
"""
import hashlib
from decimal import Decimal
import time
import uuid
from typing import Any, Dict, List, Optional
from botocore.exceptions import ClientError
import aw_budget as budget
class StoreUnavailable(Exception):
    pass
_SAFE_CODE = __import__("re").compile(r"[A-Za-z][A-Za-z0-9]{0,63}")
def error_code(e: Exception) -> str:
    """The AWS error code of a ClientError (AccessDeniedException, ValidationException, ResourceNotFoundException...), else the
    exception type name. Never the message: AWS messages carry role ARNs, account ids and key values."""
    code = getattr(e, "response", {}).get("Error", {}).get("Code") if isinstance(getattr(e, "response", None), dict) else None
    code = code if isinstance(code, str) and _SAFE_CODE.fullmatch(code) else type(e).__name__
    return code[:64]
def unavailable(e: Exception, op: str, table: str = "", index: str = "", log=print) -> StoreUnavailable:
    """Log one structured, sanitised line for a failed DynamoDB call and return the StoreUnavailable to raise."""
    code = error_code(e)
    name = getattr(table, "name", None) or (table if isinstance(table, str) else "")
    log(__import__("json").dumps({"event": "ai_workspace_dynamodb_error", "op": op, "table": str(name).rsplit("-", 1)[-1][:64],
                                  "index": index[:64], "code": code}))
    return StoreUnavailable(code)
def plain(obj: Any) -> Any:
    """boto3 returns every DynamoDB number as Decimal. Turn them back into int (when whole) or float, recursively, so
    request validation (`isinstance(x, int)`) and JSON output (`default=str` would render a Decimal as a string) behave."""
    if isinstance(obj, Decimal):
        return int(obj) if obj == obj.to_integral_value() else float(obj)
    if isinstance(obj, dict):
        return {k: plain(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [plain(v) for v in obj]
    return obj
def _failed(e: Exception) -> bool:
    return isinstance(e, ClientError) and e.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException"
def build_transition(key_attr: str, key: str, require: Dict[str, Any], live_at: Optional[int], updates: Dict[str, Any],
                     forbid: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """update_item arguments for 'if the row exists, still has these values, and has not expired, set these'."""
    names, values, conds, sets = {"#k": key_attr}, {}, ["attribute_exists(#k)"], []
    for i, (k, v) in enumerate(sorted(require.items())):
        names["#r%d" % i], values[":r%d" % i] = k, v
        conds.append("#r%d = :r%d" % (i, i))
    for i, (k, v) in enumerate(sorted((forbid or {}).items())):
        names["#f%d" % i], values[":f%d" % i] = k, v
        conds.append("#f%d <> :f%d" % (i, i))
    if live_at is not None:
        names["#exp"], values[":now"] = "expiresAt", int(live_at)
        conds.append("#exp > :now")
    for i, (k, v) in enumerate(sorted(updates.items())):
        names["#u%d" % i], values[":u%d" % i] = k, v
        sets.append("#u%d = :u%d" % (i, i))
    return {"Key": {key_attr: key}, "UpdateExpression": "SET " + ", ".join(sets),
            "ConditionExpression": " AND ".join(conds), "ExpressionAttributeNames": names,
            "ExpressionAttributeValues": values}
class DynStore:
    def __init__(self, table: Any, key_attr: str, prefix: str):
        self.table, self.key_attr, self.prefix = table, key_attr, prefix
    def put_new(self, item: Dict[str, Any]) -> bool:
        try:
            self.table.put_item(Item=item, ConditionExpression="attribute_not_exists(#k)",
                                ExpressionAttributeNames={"#k": self.key_attr})
            return True
        except Exception as e:  # noqa: BLE001
            if _failed(e):
                return False
            raise unavailable(e, "PutItem", self.table)
    def _key(self, ident: str) -> str:
        return self.prefix + ident
    def get(self, ident: str) -> Optional[Dict[str, Any]]:
        try:
            return plain(self.table.get_item(Key={self.key_attr: self._key(ident)}, ConsistentRead=True).get("Item"))
        except Exception as e:  # noqa: BLE001
            raise unavailable(e, "GetItem", self.table)
    def transition(self, ident: str, require: Dict[str, Any], live_at: Optional[int], updates: Dict[str, Any],
                   forbid: Optional[Dict[str, Any]] = None) -> bool:
        try:
            self.table.update_item(**build_transition(self.key_attr, self._key(ident), require, live_at, updates, forbid))
            return True
        except Exception as e:  # noqa: BLE001
            if _failed(e):
                return False
            raise unavailable(e, "UpdateItem", self.table)
    def scan(self, extra_filter: Optional[Dict[str, Any]], fields: tuple, limit: int, max_pages: int = 10, prefix: Optional[str] = None) -> List[Dict[str, Any]]:
        """Bounded filtered Scan: key prefix plus optional equality filters. Only the named attributes are read."""
        names = {"#k": self.key_attr, **{"#p%d" % i: f for i, f in enumerate(fields)}}
        values, conds = {":pre": self.prefix if prefix is None else prefix}, ["begins_with(#k, :pre)"]
        for i, (k, v) in enumerate(sorted((extra_filter or {}).items())):
            names["#e%d" % i], values[":e%d" % i] = k, v
            conds.append("#e%d = :e%d" % (i, i))
        kw = {"FilterExpression": " AND ".join(conds), "ProjectionExpression": ",".join(["#k"] + ["#p%d" % i for i in range(len(fields))]),
              "ExpressionAttributeNames": names, "ExpressionAttributeValues": values}
        out: List[Dict[str, Any]] = []
        try:
            for _ in range(max_pages):
                page = self.table.scan(**kw)
                out.extend(page.get("Items", []))
                if len(out) >= limit or "LastEvaluatedKey" not in page:
                    break
                kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        except Exception as e:  # noqa: BLE001
            raise unavailable(e, "Scan", self.table)
        return plain(out[:limit])
    def query_index(self, index: str, hash_attr: str, hash_value: Any, fields: tuple, limit: int, prefix: Optional[str] = None,
                    max_pages: int = 10) -> List[Dict[str, Any]]:
        """Newest-first Query on a GSI (hash_attr = value), optionally narrowed to keys starting with prefix. Raises
        StoreUnavailable on any failure (including a missing index) so the caller can fall back to scan()."""
        names = {"#k": self.key_attr, "#h": hash_attr, **{"#p%d" % i: f for i, f in enumerate(fields)}}
        values = {":h": hash_value}
        kw: Dict[str, Any] = {"IndexName": index, "KeyConditionExpression": "#h = :h", "ScanIndexForward": False,
                              "ProjectionExpression": ",".join(["#k"] + ["#p%d" % i for i in range(len(fields))]),
                              "ExpressionAttributeNames": names, "ExpressionAttributeValues": values}
        if prefix is not None:
            kw["FilterExpression"] = "begins_with(#k, :pre)"
            values[":pre"] = prefix
        out: List[Dict[str, Any]] = []
        try:
            for _ in range(max_pages):
                page = self.table.query(**kw)
                out.extend(page.get("Items", []))
                if len(out) >= limit or "LastEvaluatedKey" not in page:
                    break
                kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        except Exception as e:  # noqa: BLE001
            raise unavailable(e, "Query", self.table, index)
        return plain(out[:limit])
    def indexed_or_scan(self, index: str, hash_attr: str, hash_value: Any, fields: tuple, limit: int, prefix: Optional[str] = None,
                        scan_filter: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        try:
            return self.query_index(index, hash_attr, hash_value, fields, limit, prefix)
        except StoreUnavailable:
            return self.scan(scan_filter, fields, limit, prefix=prefix)
INDEX_CONVERSATIONS = "userId-updatedAt-index"   # AIInteractions: hash userId, range updatedAt, projection ALL
INDEX_AUDIT_USER = "userId-timestamp-index"      # AuditLogs: hash userId, range timestamp, projection INCLUDE resourceType,resourceId,action,details
INDEX_APPROVALS = "kind-createdAt-index"         # AgentApprovals: hash kind, range createdAt, projection ALL
APPROVAL_FIELDS = ("id", "kind", "status", "requester", "tenant", "tool", "risk", "argsSha256", "resources", "createdAt",
                   "expiresAt", "approver", "decidedAt", "consumedAt", "summary", "argsView")
class ApprovalStore(DynStore):
    """AgentApprovals: ids are passed without the aiappr# prefix by ApprovalService."""
    def __init__(self, table: Any):
        super().__init__(table, "planHash", "aiappr#")
    def put_new(self, item: Dict[str, Any]) -> bool:  # ApprovalService supplies the full planHash already
        return super().put_new(item)
    def list_recent(self, limit: int) -> List[Dict[str, Any]]:
        """Newest approvals first from the kind-createdAt index; bounded Scan when the index is not there."""
        return self.indexed_or_scan(INDEX_APPROVALS, "kind", "ai_tool", APPROVAL_FIELDS, limit, prefix=self.prefix,
                                    scan_filter=None)
class Ledger:
    """Daily spend counters on RateLimit (keys aiws:budget:*). reserve() is two conditional ADDs (global, then
    per user) and rolls the first back if the second fails. settle() corrects the reservation to the actual
    cost; a failed provider call keeps the whole estimate because the provider may have billed it."""
    def __init__(self, table: Any, per_user_limit_micro: Optional[int], now=time.time, monthly_limit_micro: Optional[int] = None):
        self.table, self.per_user, self.now, self.monthly = table, per_user_limit_micro, now, monthly_limit_micro
    def _key(self, scope: str, day: str) -> str:
        return "aiws:budget:%s:%s" % (scope, day)
    def _add(self, key: str, delta: int, ceiling: Optional[int], ttl_days: int = 3) -> bool:
        if ceiling is not None and delta > ceiling:
            return False  # a first write to an empty counter must not slip past the limit via attribute_not_exists
        ttl = int(self.now()) + ttl_days * 86400
        kw = {"Key": {"id": key}, "UpdateExpression": "ADD spentMicro :d SET lastUpdatedAt = :ttl",
              "ExpressionAttributeValues": {":d": int(delta), ":ttl": ttl}}
        if ceiling is not None:
            kw["ConditionExpression"] = "attribute_not_exists(spentMicro) OR spentMicro <= :room"
            kw["ExpressionAttributeValues"][":room"] = int(ceiling) - int(delta)
        try:
            self.table.update_item(**kw)
            return True
        except Exception as e:  # noqa: BLE001
            if _failed(e):
                return False
            raise unavailable(e, "UpdateItem", self.table)
    def reserve(self, actor: str, estimate: int, limit: Optional[int]) -> str:
        if limit is None:
            raise budget.BudgetError("no daily AI spending limit configured; set one before enabling AI calls")
        day = time.strftime("%Y%m%d", time.gmtime(self.now()))
        who = hashlib.sha256(actor.encode()).hexdigest()[:24]
        done = []   # (key, ttl_days) counters already incremented, undone in reverse if a later cap refuses
        def take(key, cap, message, ttl_days=3):
            if not self._add(key, estimate, cap, ttl_days):
                for k, d in reversed(done):
                    self._add(k, -estimate, None, d)
                raise budget.BudgetError(message)
            done.append((key, ttl_days))
        try:
            take(self._key("all", day), limit, "daily AI spending limit would be exceeded")
            if self.monthly is not None:   # calendar month (UTC); the counter outlives the 3-day daily TTL
                take("aiws:budget:month:" + day[:6], self.monthly, "monthly AI spending limit would be exceeded", 40)
            if self.per_user is not None:
                take(self._key("u:" + who, day), self.per_user, "your daily AI spending limit would be exceeded")
        except StoreUnavailable:
            raise budget.BudgetError("spend ledger unavailable; refusing an uncounted call")
        return "%s|%s|%d|%s" % (day, who, estimate, uuid.uuid4().hex[:8])
    def settle(self, rid: str, row: Dict[str, Any]) -> None:
        day, who, est, _ = rid.split("|")
        delta = 0 if row.get("failed") else int(row.get("costMicroUsd", 0)) - int(est)
        if delta:
            self._add(self._key("all", day), delta, None)
            if self.monthly is not None:
                self._add("aiws:budget:month:" + day[:6], delta, None, 40)
            if self.per_user is not None:
                self._add(self._key("u:" + who, day), delta, None)
