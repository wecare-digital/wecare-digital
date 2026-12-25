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
import re
import threading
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

# Meta Graph version for every adapter in this package. Same default and shape rule as
# lambda_utils.meta_version (this package ships flat and does not import lambda_utils).
# `config/vendor-versions.json` carries the fleet value; a test asserts the two agree.
META_GRAPH_VERSION = os.environ.get("META_API_VERSION", "v27.0").strip()
if not re.match(r"^v\d{1,3}\.\d$", META_GRAPH_VERSION):
    raise ImportError("META_API_VERSION must look like 'v27.0', got %r" % META_GRAPH_VERSION)
META_GRAPH_BASE = "https://graph.facebook.com/%s/" % META_GRAPH_VERSION
MAX_APPROVAL_TTL = 900  # seconds
MAX_RESPONSE_BYTES = 5 * 1024 * 1024
MAX_TOKEN_BYTES = 4096      # KMS RAW messages above 4096 bytes are rejected; nothing legitimate is near this
MAX_PAYLOAD_BYTES = 2048
MAX_JSON_DEPTH = 8
MAX_AUDIT_RECORDS = 200


class HubError(Exception):
    """Message is safe to show to the caller."""


class PolicyDenied(HubError):
    pass


# ---- canonical hashing -----------------------------------------------------

def canonical(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def args_hash(args: Any) -> str:
    """SHA-256 of the canonical JSON. Lone surrogates (valid in JSON text, not in UTF-8) are encoded with
    surrogatepass so hashing is total and deterministic; it cannot raise UnicodeEncodeError."""
    try:
        return hashlib.sha256(canonical(args).encode("utf-8", errors="surrogatepass")).hexdigest()
    except (TypeError, ValueError, RecursionError):
        raise HubError("arguments are not valid JSON data")


def _json_depth_ok(obj: Any, limit: int = MAX_JSON_DEPTH) -> bool:
    stack = [(obj, 1)]
    while stack:
        cur, d = stack.pop()
        if d > limit:
            return False
        if isinstance(cur, dict):
            stack.extend((v, d + 1) for v in cur.values())
        elif isinstance(cur, list):
            stack.extend((v, d + 1) for v in cur)
    return True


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
# Token = base64url(payload JSON) "." base64url(DER ECDSA-P256 signature over the base64url body).
# Issuance (kms:Sign) is held by the operator's SSO role only. The function can only verify.
class NonceStore:
    """In-memory one-use nonce store. TEST ONLY: it is never created by production code, because a
    per-container store cannot stop cross-container replay. Production uses DynamoNonceStore."""
    def __init__(self):
        self._seen: Dict[str, int] = {}
        self._lock = threading.Lock()
    def consume(self, nonce: str, expires_at: int) -> bool:
        with self._lock:
            now = int(time.time())
            self._seen = {n: e for n, e in self._seen.items() if e > now}
            if nonce in self._seen:
                return False
            self._seen[nonce] = expires_at
            return True
def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
_B64URL = re.compile(r"[A-Za-z0-9_-]+")
def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
def owner_hash(actor: str) -> str:
    """Same function as google-mcp gm_common.owner_hash, so `sub` matches what the MCP layer logs."""
    return hashlib.sha256((actor or "").lower().encode()).hexdigest()[:12]
SIGNING_ALGORITHM = "ECDSA_SHA_256"
class KmsSigner:
    """Operator side. Needs kms:Sign, which only the SSO administrator role has."""
    def __init__(self, client, key_id: str):
        self.client, self.key_id = client, key_id
    def sign(self, message: bytes) -> bytes:
        return self.client.sign(KeyId=self.key_id, Message=message, MessageType="RAW",
                                SigningAlgorithm=SIGNING_ALGORITHM)["Signature"]
class KmsVerifier:
    """Function side. Needs kms:Verify only. Any failure other than a clean invalid-signature is
    reported as HubError so the caller fails closed."""
    def __init__(self, client, key_id: str):
        self.client, self.key_id = client, key_id
    def verify(self, message: bytes, signature: bytes) -> bool:
        try:
            out = self.client.verify(KeyId=self.key_id, Message=message, MessageType="RAW",
                                     Signature=signature, SigningAlgorithm=SIGNING_ALGORITHM)
            if str(self.key_id).startswith("arn:") and out.get("KeyId") not in (None, self.key_id):
                return False  # pinned by ARN: a response from any other key is never accepted
            return bool(out.get("SignatureValid"))
        except Exception as e:  # noqa: BLE001
            code = getattr(e, "response", {}).get("Error", {}).get("Code")
            if type(e).__name__ == "KMSInvalidSignatureException" or code == "KMSInvalidSignatureException":
                return False
            raise HubError("approval verifier unavailable")
def mint_approval(signer, tool: str, args: Dict[str, Any], approver: str, owner: str, env: str,
                  ttl: int = 300, now: Optional[int] = None) -> str:
    """Create an approval for exactly this tool + arguments, owner and environment. Run by a human,
    out of band, with credentials that can kms:Sign. `owner` is the authenticated actor (email)."""
    if not owner or not env:
        raise HubError("owner and env are required")
    if not 30 <= ttl <= MAX_APPROVAL_TTL:
        raise HubError("ttl must be 30..%d seconds" % MAX_APPROVAL_TTL)
    now = int(time.time()) if now is None else now
    payload = {"tool": tool, "args": args_hash(args), "approver": approver, "sub": owner_hash(owner), "env": env,
               "iat": now, "exp": now + ttl, "nonce": uuid.uuid4().hex}
    body = _b64(canonical(payload).encode())
    return body + "." + _b64(signer.sign(body.encode()))
def verify_approval(verifier, token: Any, tool: str, args: Dict[str, Any], nonces: Optional[NonceStore],
                    actor: str, env: str, now: Optional[int] = None) -> Dict[str, Any]:
    """Fail closed: any missing claim, mismatch, expiry, bad signature or store error denies."""
    now = int(time.time()) if now is None else now
    if verifier is None or nonces is None or not env:
        raise PolicyDenied("approval verification not configured")
    if not isinstance(token, str) or token.count(".") != 1:
        raise PolicyDenied("approval token missing or malformed")
    if len(token) > MAX_TOKEN_BYTES or not token.isascii():  # checked before any decode or KMS call
        raise PolicyDenied("approval token too large or malformed")
    body, sig = token.split(".")
    if not body or not sig or not _B64URL.fullmatch(body) or not _B64URL.fullmatch(sig):
        raise PolicyDenied("approval token malformed")
    try:
        raw = _unb64(body)
        sig_bytes = _unb64(sig)
        if len(raw) > MAX_PAYLOAD_BYTES:
            raise ValueError("payload too large")
        payload = json.loads(raw)
    except (ValueError, TypeError, RecursionError):  # includes UnicodeDecodeError, binascii.Error, JSONDecodeError
        raise PolicyDenied("approval token malformed")
    if not isinstance(payload, dict) or not _json_depth_ok(payload):
        raise PolicyDenied("approval token malformed")
    for claim in ("tool", "args"):  # cheap structural filter before spending a KMS call
        if not isinstance(payload.get(claim), str) or not payload[claim]:
            raise PolicyDenied("approval token malformed")
    if payload["tool"] != tool:
        raise PolicyDenied("approval does not match this tool and these arguments")
    if not verifier.verify(body.encode(), sig_bytes):  # HubError from the verifier propagates -> denied by caller
        raise PolicyDenied("approval signature invalid")
    if payload.get("tool") != tool or payload.get("args") != args_hash(args):
        raise PolicyDenied("approval does not match this tool and these arguments")
    if not payload.get("sub") or not payload.get("env") or not payload.get("nonce"):
        raise PolicyDenied("approval is missing owner, environment or nonce")
    if not hmac.compare_digest(str(payload["sub"]), owner_hash(actor)):
        raise PolicyDenied("approval was issued for a different owner")
    if payload["env"] != env:
        raise PolicyDenied("approval was issued for a different environment")
    try:
        exp, iat = int(payload.get("exp", 0)), int(payload.get("iat", 0))
    except (TypeError, ValueError):
        raise PolicyDenied("approval token malformed")
    if exp <= now or exp - iat > MAX_APPROVAL_TTL or iat > now + 60:
        raise PolicyDenied("approval expired")
    if not nonces.consume(str(payload["nonce"]), exp):
        raise PolicyDenied("approval already used")
    return payload
# ---- audit -----------------------------------------------------------------

class AuditLog:
    """Structured audit sink. `sink` receives one dict per event (stdout JSON by default)."""

    def __init__(self, sink: Optional[Callable[[Dict[str, Any]], None]] = None):
        self.sink = sink or (lambda rec: print(json.dumps(rec, separators=(",", ":"))))
        self.records: List[Dict[str, Any]] = []  # bounded to the newest MAX_AUDIT_RECORDS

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
        del self.records[:-MAX_AUDIT_RECORDS]
        self.sink(rec)
        return rec


# ---- gateway ---------------------------------------------------------------

@dataclass
class Gateway:
    """Single entry point: policy -> audit -> tool. Adapters never run outside this."""
    tools: Dict[str, ToolSpec] = field(default_factory=dict)
    approval_verifier: Any = None      # KmsVerifier in production; a fake in tests
    env_name: str = ""                 # PLATFORM_HUB_ENV; approvals must carry the same value
    writes_enabled: bool = False
    nonces: Optional[NonceStore] = None  # None => no approval can be consumed => writes denied
    audit: AuditLog = field(default_factory=AuditLog)
    def register(self, spec: ToolSpec) -> None:
        if spec.name in self.tools:
            raise ValueError("duplicate tool " + spec.name)
        self.tools[spec.name] = spec
    def list_tools(self) -> List[Dict[str, Any]]:
        return [t.mcp_definition() for t in self.tools.values()]
    @staticmethod
    def _is_dry_run(spec: ToolSpec, args: Dict[str, Any]) -> bool:
        """Dry-run only for tools that declare dry_run, and only when it is absent or exactly true."""
        if "dry_run" not in spec.input_schema.get("properties", {}):
            return False
        return args.get("dry_run", True) is True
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
                if not self._is_dry_run(spec, args):  # dry runs change nothing: no approval, no nonce
                    approver = verify_approval(self.approval_verifier, approval, name, args, self.nonces,
                                               actor, self.env_name)["approver"]
            except HubError as e:  # PolicyDenied, store outage and verifier outage all deny and are audited
                self.audit.record(actor=actor, tool=spec, args=args, decision="denied",
                                  outcome="not_run", detail=str(e))
                if isinstance(e, PolicyDenied):
                    raise
                raise PolicyDenied("approval could not be verified")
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
            self.table.put_item(Item={"pk": "approval#" + nonce, "expiresAt": expires_at},
                                ConditionExpression="attribute_not_exists(pk)")
            return True
        except Exception as e:  # noqa: BLE001
            code = getattr(e, "response", {}).get("Error", {}).get("Code")
            if code == "ConditionalCheckFailedException":
                return False
            raise HubError("approval store unavailable")  # fail closed
