"""Platform hub core: risk classes, policy, signed one-use approvals, audit, HTTP transport.

Rules enforced here, once, for every adapter:
  * Tools are READ by default. Anything else needs (a) writes switched on for the process and
    (b) a signed, one-use, short-lived approval bound to the exact tool and arguments.
  * Arguments are never logged. The audit record carries a SHA-256 of the canonical arguments.
  * Secrets never appear in audit records (keys that look like credentials are redacted).
"""
import base64
import hashlib
import hmac
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Tuple

READ = "read"
WRITE = "write"              # reversible configuration change (e.g. a GTM workspace edit)
BUDGET = "budget"            # advertising budget, bid or campaign status
FINANCIAL = "financial"      # refunds, payouts, anything that moves money
DEPLOY = "deploy"            # production deployment or publish
DESTRUCTIVE = "destructive"  # delete / irreversible
RISKS = (READ, WRITE, BUDGET, FINANCIAL, DEPLOY, DESTRUCTIVE)

MAX_APPROVAL_TTL = 900  # seconds
MAX_RESPONSE_BYTES = 5 * 1024 * 1024


class HubError(Exception):
    """Message is safe to show to the caller."""


class PolicyDenied(HubError):
    pass


# ---- canonical hashing -----------------------------------------------------

def canonical(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def args_hash(args: Any) -> str:
    return hashlib.sha256(canonical(args).encode("utf-8")).hexdigest()


_SENSITIVE = ("token", "secret", "key", "password", "authorization", "credential", "bearer", "cookie")


def redact(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: ("[redacted]" if any(s in str(k).lower() for s in _SENSITIVE) else redact(v))
                for k, v in obj.items()}
    if isinstance(obj, list):
        return [redact(v) for v in obj]
    return obj


# ---- tools -----------------------------------------------------------------

@dataclass
class ToolSpec:
    name: str
    adapter: str
    description: str
    risk: str
    input_schema: Dict[str, Any]
    handler: Callable[[Dict[str, Any]], Any]

    def __post_init__(self):
        if self.risk not in RISKS:
            raise ValueError("unknown risk " + self.risk)

    def mcp_definition(self) -> Dict[str, Any]:
        schema = self.input_schema
        if self.risk != READ:  # the token is stripped by the MCP layer before the arguments are hashed
            schema = dict(schema, properties=dict(schema["properties"], approval_token={
                "type": "string", "description": "Signed one-use approval minted by the owner for these exact arguments."}))
        return {
            "name": self.name,
            "description": self.description + ("" if self.risk == READ else
                                               " Requires a signed approval token (risk: %s)." % self.risk),
            "inputSchema": schema,
            "annotations": {"readOnlyHint": self.risk == READ,
                            "destructiveHint": self.risk == DESTRUCTIVE,
                            "idempotentHint": self.risk == READ,
                            "openWorldHint": True},
        }


def object_schema(props: Dict[str, Any], required: Tuple[str, ...] = ()) -> Dict[str, Any]:
    return {"type": "object", "properties": props, "required": list(required),
            "additionalProperties": False}


# ---- approvals -------------------------------------------------------------

class NonceStore:
    """One-use nonce store. Production implementation is DynamoDB (conditional put)."""

    def __init__(self):
        self._seen: Dict[str, int] = {}

    def consume(self, nonce: str, expires_at: int) -> bool:
        now = int(time.time())
        self._seen = {n: e for n, e in self._seen.items() if e > now}
        if nonce in self._seen:
            return False
        self._seen[nonce] = expires_at
        return True


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def mint_approval(key: bytes, tool: str, args: Dict[str, Any], approver: str,
                  ttl: int = 300, now: Optional[int] = None) -> str:
    """Create an approval token for exactly this tool + arguments. Run by a human, out of band."""
    if not key or len(key) < 32:
        raise HubError("approval key must be at least 32 bytes")
    if not 30 <= ttl <= MAX_APPROVAL_TTL:
        raise HubError("ttl must be 30..%d seconds" % MAX_APPROVAL_TTL)
    now = int(time.time()) if now is None else now
    payload = {"tool": tool, "args": args_hash(args), "approver": approver,
               "iat": now, "exp": now + ttl, "nonce": uuid.uuid4().hex}
    body = _b64(canonical(payload).encode())
    sig = _b64(hmac.new(key, body.encode(), hashlib.sha256).digest())
    return body + "." + sig


def verify_approval(key: bytes, token: Any, tool: str, args: Dict[str, Any],
                    nonces: NonceStore, now: Optional[int] = None) -> Dict[str, Any]:
    now = int(time.time()) if now is None else now
    if not isinstance(token, str) or token.count(".") != 1:
        raise PolicyDenied("approval token missing or malformed")
    body, sig = token.split(".")
    want = _b64(hmac.new(key, body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(want, sig):
        raise PolicyDenied("approval signature invalid")
    try:
        payload = json.loads(_unb64(body))
    except ValueError:
        raise PolicyDenied("approval token malformed")
    if payload.get("tool") != tool or payload.get("args") != args_hash(args):
        raise PolicyDenied("approval does not match this tool and these arguments")
    exp = int(payload.get("exp", 0))
    if exp <= now or exp - int(payload.get("iat", 0)) > MAX_APPROVAL_TTL:
        raise PolicyDenied("approval expired")
    if not nonces.consume(str(payload.get("nonce")), exp):
        raise PolicyDenied("approval already used")
    return payload


# ---- audit -----------------------------------------------------------------

class AuditLog:
    """Structured audit sink. `sink` receives one dict per event (stdout JSON by default)."""

    def __init__(self, sink: Optional[Callable[[Dict[str, Any]], None]] = None):
        self.sink = sink or (lambda rec: print(json.dumps(rec, separators=(",", ":"))))
        self.records: List[Dict[str, Any]] = []

    def record(self, *, actor: str, tool: ToolSpec, args: Dict[str, Any], decision: str,
               outcome: str, approver: Optional[str] = None, detail: str = "") -> Dict[str, Any]:
        rec = {"event": "hub_audit", "ts": int(time.time()), "actor": hashlib.sha256(actor.encode()).hexdigest()[:16],
               "adapter": tool.adapter, "tool": tool.name, "risk": tool.risk,
               "argsSha256": args_hash(args), "decision": decision, "outcome": outcome}
        if approver:
            rec["approver"] = approver
        if detail:
            rec["detail"] = detail[:200]
        self.records.append(rec)
        self.sink(rec)
        return rec


# ---- gateway ---------------------------------------------------------------

@dataclass
class Gateway:
    """Single entry point: policy -> audit -> tool. Adapters never run outside this."""
    tools: Dict[str, ToolSpec] = field(default_factory=dict)
    approval_key: Optional[bytes] = None
    writes_enabled: bool = False
    nonces: NonceStore = field(default_factory=NonceStore)
    audit: AuditLog = field(default_factory=AuditLog)

    def register(self, spec: ToolSpec) -> None:
        if spec.name in self.tools:
            raise ValueError("duplicate tool " + spec.name)
        self.tools[spec.name] = spec

    def list_tools(self) -> List[Dict[str, Any]]:
        return [t.mcp_definition() for t in self.tools.values()]

    def call(self, actor: str, name: str, args: Optional[Dict[str, Any]],
             approval: Optional[str] = None) -> Any:
        spec = self.tools.get(name)
        if spec is None:
            raise HubError("unknown tool")
        args = {} if args is None else args
        if not isinstance(args, dict):
            raise HubError("arguments must be an object")
        approver = None
        if spec.risk != READ:
            try:
                if not self.writes_enabled:
                    raise PolicyDenied("write tools are disabled (read-only mode)")
                if not self.approval_key:
                    raise PolicyDenied("approval key not configured")
                approver = verify_approval(self.approval_key, approval, name, args, self.nonces)["approver"]
            except PolicyDenied as e:
                self.audit.record(actor=actor, tool=spec, args=args, decision="denied",
                                  outcome="not_run", detail=str(e))
                raise
        try:
            result = spec.handler(args)
        except HubError as e:
            self.audit.record(actor=actor, tool=spec, args=args, decision="allowed",
                              outcome="error", approver=approver, detail=str(e))
            raise
        except Exception as e:  # noqa: BLE001
            self.audit.record(actor=actor, tool=spec, args=args, decision="allowed",
                              outcome="error", approver=approver, detail=type(e).__name__)
            raise HubError("internal error")
        self.audit.record(actor=actor, tool=spec, args=args, decision="allowed",
                          outcome="ok", approver=approver)
        return result


# ---- HTTP ------------------------------------------------------------------

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse redirects: a 3xx could move a credentialed request off the intended host."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None
_OPENER = urllib.request.build_opener(_NoRedirect)
class Http:
    """Thin urllib transport returning (status, parsed-json-or-None). HTTPS only, no redirects. Replace in tests."""

    def request(self, method: str, url: str, headers: Optional[Dict[str, str]] = None,
                json_body: Any = None, form: Optional[Dict[str, str]] = None,
                timeout: int = 20) -> Tuple[int, Any]:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme != "https":
            raise HubError("https required")
        data = None
        hdrs = dict(headers or {})
        if json_body is not None:
            data = json.dumps(json_body).encode()
            hdrs.setdefault("Content-Type", "application/json")
        elif form is not None:
            data = urllib.parse.urlencode(form).encode()
            hdrs.setdefault("Content-Type", "application/x-www-form-urlencoded")
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with _OPENER.open(req, timeout=timeout) as resp:  # noqa: S310 - https enforced above
                status, raw = resp.status, resp.read(MAX_RESPONSE_BYTES + 1)
        except urllib.error.HTTPError as e:
            status, raw = e.code, e.read(MAX_RESPONSE_BYTES + 1)
        except (urllib.error.URLError, TimeoutError) as e:
            raise HubError("network error contacting %s (%s)" % (parsed.hostname, type(e).__name__))
        if len(raw) > MAX_RESPONSE_BYTES:
            raise HubError("response too large")
        try:
            return status, json.loads(raw) if raw else None
        except ValueError:
            return status, None


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default)


class DynamoNonceStore(NonceStore):
    """Cross-container one-use guarantee: conditional put on pk = approval#<nonce>."""

    def __init__(self, table):
        super().__init__()
        self.table = table

    def consume(self, nonce: str, expires_at: int) -> bool:
        try:
            self.table.put_item(Item={"pk": "approval#" + nonce, "expiresAt": expires_at + 3600},
                                ConditionExpression="attribute_not_exists(pk)")
            return True
        except Exception as e:  # noqa: BLE001
            code = getattr(e, "response", {}).get("Error", {}).get("Code")
            if code == "ConditionalCheckFailedException":
                return False
            raise HubError("approval store unavailable")  # fail closed
