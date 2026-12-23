"""Google access tokens for Vertex AI / Gemini, from the Lambda execution role, with no stored Google key.
Path (ph_google_auth.WifTokenProvider does the work):
  Lambda role credentials -> signed AWS STS GetCallerIdentity request -> sts.googleapis.com (federated token)
  -> IAM Credentials generateAccessToken for the configured service account -> short-lived access token.
Only the exact Google project, pool and service-account project below are accepted, whatever `ai.google` says, so a
bad configuration value cannot point the role at a different identity pool or project. Tokens are cached in memory
and replaced two minutes before they expire. A failure raises LookupError with a fixed message; the stage, HTTP
status and Google's machine error code are kept in `last_error` and in one structured log line (never a token, a
subject token, a role ARN or a response body).
"""
import json
import re
import threading
import time
from typing import Any, Callable, Dict, Optional
import ph_google_auth as gauth
from ph_core import HubError
PROJECT_ID = "wecaredigitalbw"
PROJECT_NUMBER = "756034744787"
POOL = "wecare-platform-pool"
DEFAULT_WIF_PROVIDER_ID = "aws-prod"
DEFAULT_SERVICE_ACCOUNT = "wecare-ai-workspace@%s.iam.gserviceaccount.com" % PROJECT_ID
AUDIENCE_PREFIX = "//iam.googleapis.com/projects/%s/locations/global/workloadIdentityPools/%s/providers/" % (PROJECT_NUMBER, POOL)
SCOPE = "https://www.googleapis.com/auth/cloud-platform"
_PROVIDER = re.compile(r"[a-z][a-z0-9-]{3,31}")
_SA = re.compile(r"[a-z][a-z0-9-]{4,28}[a-z0-9]@%s\.iam\.gserviceaccount\.com" % re.escape(PROJECT_ID))
_HTTP = re.compile(r"HTTP (\d{3})(?:, ([a-z_]+))?")
STAGES = (("Google STS rejected", "sts_exchange"), ("service account impersonation", "impersonation"),
          ("no AWS credentials", "aws_credentials"), ("network error", "network"))
def resolve(google_cfg: Any) -> Dict[str, str]:
    """Validated {project, location, audience, serviceAccount} from `ai.google`; defaults fill the audience and service
    account. Raises ValueError (fixed message) when anything falls outside the pinned project, pool or account."""
    cfg = google_cfg if isinstance(google_cfg, dict) else {}
    project = cfg.get("project", PROJECT_ID)
    if project != PROJECT_ID:
        raise ValueError("ai.google.project is not the approved Google project")
    audience = cfg.get("audience") or AUDIENCE_PREFIX + DEFAULT_WIF_PROVIDER_ID
    if not (isinstance(audience, str) and audience.startswith(AUDIENCE_PREFIX) and _PROVIDER.fullmatch(audience[len(AUDIENCE_PREFIX):])):
        raise ValueError("ai.google.audience is not a provider in the approved workload identity pool")
    sa = cfg.get("serviceAccount") or DEFAULT_SERVICE_ACCOUNT
    if not (isinstance(sa, str) and _SA.fullmatch(sa)):
        raise ValueError("ai.google.serviceAccount is not a service account in the approved project")
    return {"project": project, "location": str(cfg.get("location", "")), "audience": audience, "serviceAccount": sa}
AWS_ACCOUNT = "775261844268"
EXPECTED_ROLE = "wecare-ai-workspace-role"
EXPECTED_SESSION = "wecare-ai-workspace"   # Lambda names the session after the function
EXPECTED_SUBJECT = "arn:aws:sts::%s:assumed-role/%s/%s" % (AWS_ACCOUNT, EXPECTED_ROLE, EXPECTED_SESSION)
def runtime_identity(sts: Any) -> Dict[str, Any]:
    """Compare the caller identity the Lambda really runs as with the exact federated subject Google trusts. Returns booleans and
    the role/session names only (no keys, no account-scoped ARN is needed by the caller)."""
    arn = sts.get_caller_identity().get("Arn", "")
    parts = arn.split(":assumed-role/")[-1].split("/") if ":assumed-role/" in arn else []
    return {"matchesGoogleSubject": arn == EXPECTED_SUBJECT, "role": parts[0] if parts else "", "session": parts[1] if len(parts) > 1 else ""}
def classify(message: str) -> Dict[str, Any]:
    """{stage, http, code} from a ph_google_auth error message. Nothing else from the message is kept."""
    stage = next((s for prefix, s in STAGES if message.startswith(prefix)), "unknown")
    m = _HTTP.search(message)
    return {"stage": stage, "http": int(m.group(1)) if m else None, "code": (m.group(2) or "") if m else ""}
class GoogleTokenSource:
    """Callable returning a current Google access token. Thread-safe. `last_error` is the sanitised reason of the latest
    failure (None after a success)."""
    def __init__(self, config: Callable[[], Any], provider_factory: Optional[Callable[..., Any]] = None,
                 log: Callable[[str], None] = print, clock: Callable[[], float] = time.time, region: str = "us-east-1"):
        self._config, self._log, self._clock, self._region = config, log, clock, region
        self._factory = provider_factory or gauth.WifTokenProvider
        self._provider = None
        self._identity = None
        self._lock = threading.Lock()
        self.last_error: Optional[Dict[str, Any]] = None
    def _fail(self, stage: str, **extra: Any) -> LookupError:
        self.last_error = {"stage": stage, "http": extra.get("http"), "code": extra.get("code", "")}
        self._log(json.dumps({"event": "ai_workspace_google_token", "ok": False, **self.last_error}))
        return LookupError("google federation failed at %s" % stage)
    def _provider_for(self, resolved: Dict[str, str]):
        ident = (resolved["audience"], resolved["serviceAccount"])
        with self._lock:
            if self._identity != ident:
                self._provider = self._factory(resolved["audience"], resolved["serviceAccount"], self._region)
                self._identity = ident
            return self._provider
    def __call__(self) -> str:
        try:
            cfg = self._config()
        except Exception:  # noqa: BLE001
            raise self._fail("config_unreadable")
        if not cfg:
            raise self._fail("not_configured")   # no `ai.google` row: Google stays off
        try:
            resolved = resolve(cfg)
        except ValueError:
            raise self._fail("config_invalid")
        try:
            token = self._provider_for(resolved).token([SCOPE])
        except HubError as e:
            raise self._fail(**{("stage" if k == "stage" else k): v for k, v in classify(str(e)).items()})
        except Exception as e:  # noqa: BLE001 - type name only
            raise self._fail("unexpected_" + type(e).__name__[:30].lower())
        if not isinstance(token, str) or not token:
            raise self._fail("empty_token")
        self.last_error = None
        return token
