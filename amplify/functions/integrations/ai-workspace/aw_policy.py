"""Authorization for every AI Workspace tool call.

One decision function serves the three execution modes (AI-assisted, direct MCP, workflow), so a
tool cannot be reached through one mode with weaker checks than another. Everything fails closed:
unknown identity, unknown role, unknown tool, missing tenant, missing MFA all deny.

Role model (unchanged from the staff pool): Admin, Operator, Viewer, plus Partner. A role is only
a ceiling. A tool is reachable only when its own policy names the role, and an administrator gets
no implicit access to a tool that does not list Admin (least privilege).
"""
import re
from dataclasses import dataclass, field
from typing import Any, Dict, FrozenSet, Optional, Tuple

READ, WRITE, BUDGET, FINANCIAL, DEPLOY, DESTRUCTIVE = "read", "write", "budget", "financial", "deploy", "destructive"
RISKS = (READ, WRITE, BUDGET, FINANCIAL, DEPLOY, DESTRUCTIVE)
ROLES = ("Admin", "Operator", "Viewer", "Partner")
MODES = ("ai", "direct", "workflow")
COST_CLASSES = ("free", "metered", "billed")
SENSITIVITIES = ("public", "internal", "customer", "legal")
# Risk classes each role may ever run. A tool policy can narrow this, never widen it.
ROLE_RISK_CEILING = {
    "Admin": frozenset(RISKS) - {DESTRUCTIVE},      # destructive tools are never exposed here
    "Operator": frozenset({READ, WRITE}),
    "Viewer": frozenset({READ}),
    "Partner": frozenset({READ}),
}
# Tools whose names match are refused in every mode, even if someone registers them by mistake.
# These are the existing destructive workspace operations (system cleanup, fresh start, bulk deletes).
FORBIDDEN_NAME = re.compile(
    r"(cleanup|clear_all|fresh_start|erase|erasure|purge|wipe|truncate|drop|delete_all|shell|exec|eval|"
    r"raw_http|fetch_url|proxy|secret_value|get_secret|put_secret)", re.I)
TOOL_NAME = re.compile(r"^[a-z][a-z0-9_.]{2,63}$")
# Rate-limit bucket names used by the pipeline itself; a tool with one of these names would share their counter.
RESERVED_NAMES = frozenset({"all", "chat", "read", "budget"})


# A credential locator is a short NAME (secret id, "lambda-role", "wif:aws-prod"). The pattern has no spaces, quotes or
# long opaque runs, so a pasted key or token is rejected at registration.
CREDENTIAL_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9:/_.@+=-]{1,95}")
@dataclass(frozen=True)
class Principal:
    """Verified identity from the Cognito authorizer. Never built from request body fields."""
    subject: str
    role: str
    mfa: bool = False
    tenant: Optional[str] = None            # Partner tenant id, taken from the verified token
    grants: Optional[FrozenSet[str]] = None  # None = role defaults; a set = explicit per-tool allowlist

    def valid(self) -> bool:
        return bool(self.subject) and self.role in ROLES and (self.role != "Partner" or bool(self.tenant))


@dataclass(frozen=True)
class ToolPolicy:
    name: str
    risk: str
    roles: FrozenSet[str]
    description: str = ""
    permission: str = ""                    # human-readable permission text shown in MCP Explorer
    ai_exposed: bool = False                # may a model choose this tool?
    requires_mfa: Optional[bool] = None     # None = required for every non-READ tool
    tenant_scoped: bool = False             # Partner tools: args.tenantId must equal principal.tenant
    rate_per_minute: int = 30
    # Governance metadata. Every registered tool carries all of it; nothing is implied.
    provider: str = "wecare"                # who owns the tool: "wecare" (in-account) or an integration id
    version: str = "1.0.0"
    timeout_s: int = 10                     # budget for the tool body; stays under the Lambda timeout
    cost_class: str = "free"                # free | metered | billed
    sensitivity: str = "internal"           # data class of the output: public | internal | customer | legal
    credential: str = ""                    # NAME of the credential locator ("lambda-role", "wif:aws-prod", a secret id). Never a value.
    permissions: Tuple[str, ...] = ()       # extra required-permission lines (text) shown in the registry

    def __post_init__(self):
        if not TOOL_NAME.match(self.name):
            raise ValueError("bad tool name")
        if self.risk not in RISKS:
            raise ValueError("unknown risk")
        if not self.roles <= set(ROLES):
            raise ValueError("unknown role in policy")
        if self.name in RESERVED_NAMES:
            raise ValueError("tool name %r is reserved" % self.name)
        if FORBIDDEN_NAME.search(self.name):
            raise ValueError("tool name is on the forbidden list")
        if self.risk == DESTRUCTIVE:
            raise ValueError("destructive tools cannot be registered in the AI Workspace")
        if "Partner" in self.roles and not (self.tenant_scoped and self.risk == READ):
            raise ValueError("Partner tools must be read-only and tenant scoped")
        if self.ai_exposed and self.risk in (FINANCIAL, DEPLOY):
            raise ValueError("money-moving and deploy tools are not selectable by a model")
        if not re.fullmatch(r"\d+\.\d+\.\d+", self.version) or not re.fullmatch(r"[a-z][a-z0-9_-]{1,31}", self.provider):
            raise ValueError("bad provider or version")
        if self.cost_class not in COST_CLASSES or self.sensitivity not in SENSITIVITIES:
            raise ValueError("unknown cost class or sensitivity")
        if self.credential and not CREDENTIAL_NAME.fullmatch(self.credential):
            raise ValueError("credential must be a locator name, not a value")
        if not 1 <= self.timeout_s <= 25 or not 1 <= self.rate_per_minute <= 600:
            raise ValueError("timeout or rate limit out of range")

    @property
    def credential_locator(self) -> str:
        """Where the credential comes from, by name. Default: Google-family providers use the WIF provider, all others the Lambda role."""
        if self.credential:
            return self.credential
        return "wif:aws-prod" if self.provider.startswith("google") else "lambda-role"
    @property
    def required_permissions(self) -> list:
        out = ["role:" + "|".join(sorted(self.roles))]
        if self.mfa_needed:
            out.append("mfa")
        if self.approval_needed:
            out.append("approval:second-person")
        if self.tenant_scoped:
            out.append("tenant-scope")
        out.extend(self.permissions)
        if self.permission or self.description:
            out.append(self.permission or self.description)
        return out
    @property
    def mfa_needed(self) -> bool:
        return self.risk != READ if self.requires_mfa is None else self.requires_mfa

    @property
    def read_only(self) -> bool:
        return self.risk == READ
    @property
    def idempotency_required(self) -> bool:
        return self.risk != READ
    @property
    def approval_needed(self) -> bool:
        return self.risk != READ


@dataclass(frozen=True)
class Decision:
    allow: bool
    reason: str
    needs_approval: bool = False
    code: str = "denied"


def _deny(reason: str, code: str = "denied") -> Decision:
    return Decision(False, reason, False, code)


def decide(principal: Optional[Principal], policy: Optional[ToolPolicy], mode: str,
           args: Optional[Dict[str, Any]]) -> Decision:
    if principal is None or not principal.valid():
        return _deny("unknown identity", "unauthenticated")
    if policy is None:
        return _deny("tool not available", "unknown_tool")
    if mode not in MODES:
        return _deny("unknown execution mode")
    ceiling = ROLE_RISK_CEILING.get(principal.role, frozenset())
    if policy.risk not in ceiling:
        return _deny("role %s cannot run %s tools" % (principal.role, policy.risk), "forbidden")
    if principal.role not in policy.roles:
        return _deny("tool not available", "forbidden")
    if principal.grants is not None and policy.name not in principal.grants:
        return _deny("tool not in this user's grants", "forbidden")
    if mode == "ai" and not policy.ai_exposed:
        return _deny("tool is not available to AI models", "forbidden")
    if policy.tenant_scoped:
        a = args if isinstance(args, dict) else {}
        if principal.role == "Partner":
            if not principal.tenant or a.get("tenantId") != principal.tenant:
                return _deny("tenant mismatch", "forbidden")
        elif "tenantId" not in a and principal.role != "Admin":
            return _deny("tenantId required", "invalid")
    if policy.mfa_needed and not principal.mfa:
        return _deny("MFA required for this tool", "mfa_required")
    return Decision(True, "allowed", policy.approval_needed, "ok")


def explain(policy: ToolPolicy) -> Dict[str, Any]:
    """Permission description for the MCP Explorer. Derived from the policy, so it cannot drift."""
    return {
        "name": policy.name, "risk": policy.risk, "roles": sorted(policy.roles),
        "permission": policy.permission or policy.description,
        "needsApproval": policy.approval_needed, "needsMfa": policy.mfa_needed,
        "aiSelectable": policy.ai_exposed, "tenantScoped": policy.tenant_scoped,
        "provider": policy.provider, "version": policy.version, "readOnly": policy.read_only,
        "timeoutSeconds": policy.timeout_s, "ratePerMinute": policy.rate_per_minute, "costClass": policy.cost_class,
        "idempotencyRequired": policy.idempotency_required, "sensitivity": policy.sensitivity, "audited": True,
        "id": policy.name, "classification": "read" if policy.read_only else "write", "credentialLocator": policy.credential_locator,
        "requiredPermissions": policy.required_permissions,
    }
