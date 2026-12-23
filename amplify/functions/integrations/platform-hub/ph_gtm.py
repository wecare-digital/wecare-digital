"""Google Tag Manager adapter (API v2): web and server containers.

READ module (`GtmReader`): used by the owner-OAuth MCP tools with the `tagmanager.readonly` scope.
WRITE module (`GtmWriter`): separately authorized. It never uses the owner OAuth token. It takes a
token provider for a dedicated service account (Workload Identity Federation) and each tool asks for
only the one scope it needs. Every write is risk-classified, dry-run by default, and runs only through
the Gateway (writes switched on + signed one-use approval). Publishing is DEPLOY, deleting DESTRUCTIVE.

Both modules are restricted to an allowlist of accounts/containers (default: WECARE account 6372080304,
web container 261596462, server container 266564216) and redact credential-looking parameter values
(server-side tags such as Meta CAPI carry access tokens).
"""
import re
import urllib.parse
from typing import Any, Dict, Iterable, Optional

import ph_core as core
import ph_google_auth as ga
import ph_tracking_audit as audit
from ph_core import HubError, ToolSpec, object_schema

BASE = "https://tagmanager.googleapis.com/tagmanager/v2/"
DEFAULT_ACCOUNT = "6372080304"
DEFAULT_CONTAINERS = ("accounts/6372080304/containers/261596462",   # web    GTM-TXZ8JT78
                      "accounts/6372080304/containers/266564216")   # server GTM-NPR6TB98
_ACCOUNT = re.compile(r"^\d{1,15}$", re.ASCII)
_CONTAINER = re.compile(r"^accounts/\d{1,15}/containers/\d{1,15}$", re.ASCII)
_WORKSPACE = re.compile(r"^accounts/\d{1,15}/containers/\d{1,15}/workspaces/\d{1,10}$", re.ASCII)
_TAG = re.compile(r"^accounts/\d{1,15}/containers/\d{1,15}/workspaces/\d{1,10}/tags/\d{1,10}$", re.ASCII)
_ENTITY_ID = re.compile(r"^\d{1,10}$", re.ASCII)
_VERSION = re.compile(r"^accounts/\d{1,15}/containers/\d{1,15}/versions/\d{1,10}$", re.ASCII)
_VERSION_SEL = re.compile(r"^(live|latest|\d{1,10})$", re.ASCII)
_SITE = re.compile(r"^https://[A-Za-z0-9.-]{1,253}(/[^\s]{0,200})?$", re.ASCII)
SITE_HOSTS = ("wecare.digital", "www.wecare.digital")  # fetch allowlist: stops the tool being an SSRF proxy
ENTITY_KINDS = ("tags", "triggers", "variables", "folders", "templates", "built_in_variables",
                "clients", "transformations", "zones")  # clients/transformations/zones: server containers
WRITE_KINDS = ("tags", "triggers", "variables")
_JSON_KEY = {"built_in_variables": "builtInVariable", "tags": "tag", "triggers": "trigger", "variables": "variable",
             "folders": "folder", "templates": "template", "clients": "client",
             "transformations": "transformation", "zones": "zone"}
REDACTED = "[redacted]"
# Key/name patterns that mark a value as a credential. "pat" and "sas" are matched as whole words only
# (plain substring matching would hide "path", "pattern", "message", ...).
_SENSITIVE_PARAM = re.compile(
    r"token|secret|password|passwd|api[ _.-]?key|access[ _.-]?key|auth|bearer|signature|jwt|private|credential"
    r"|client[ _.-]?secret", re.I)
# case-sensitive whole-word forms: pat, sas, PAT, SAS, and camel-case tails (accessPat, sasUrl, storageSas)
_SENSITIVE_CAMEL = re.compile(r"(?<![A-Za-z])(?:pat|sas)(?![a-z])|(?<=[a-z0-9])(?:Pat|Sas)(?![a-z])|(?<![A-Za-z])(?:PAT|SAS)(?![A-Z])")
# Variable types whose `value` is the payload: constant, lookup table, custom JS, regex table.
_SECRET_VARIABLE_TYPES = ("c", "smm", "jsm", "remm")
# Strings that look like credentials, wherever they appear (also inside html tag bodies).
_CREDENTIAL_VALUE = re.compile(
    r"EAA[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}"
    r"|gh[ousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{30,}|ya29\.[A-Za-z0-9_.-]{20,}"
    r"|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"
    r"|(?<![A-Za-z0-9_-])(?=[A-Za-z0-9+_-]*[A-Za-z])(?=[A-Za-z0-9+_-]*\d)[A-Za-z0-9+_-]{40,}={0,2}"
    r"|(?<![A-Fa-f0-9])[A-Fa-f0-9]{32,}(?![A-Fa-f0-9])")
MAX_BODY_BYTES = 50_000
MAX_ITEMS = 200
def _sensitive_name(name: Any) -> bool:
    return isinstance(name, str) and bool(_SENSITIVE_PARAM.search(name) or _SENSITIVE_CAMEL.search(name))
def _blank(obj: Any) -> Any:
    """Keep the structure (keys, types) and drop every `value` below obj."""
    if isinstance(obj, dict):
        return {k: (REDACTED if k == "value" and not isinstance(v, (dict, list)) else _blank(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_blank(v) for v in obj]
    return obj
def _mask_strings(obj: Any) -> Any:
    if isinstance(obj, str):
        return _CREDENTIAL_VALUE.sub(REDACTED, obj)
    if isinstance(obj, dict):
        return {k: _mask_strings(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_mask_strings(v) for v in obj]
    return obj
def _redact_all_values(entity: Dict[str, Any]) -> bool:
    """True when every parameter value of this entity must be hidden (not just credential-looking ones)."""
    etype = str(entity.get("type", ""))
    if "clientId" in entity or "transformationId" in entity:  # server container clients and transformations
        return True
    if etype.startswith("cvt_"):  # custom template tag or variable
        return True
    if "variableId" in entity and etype in _SECRET_VARIABLE_TYPES:
        return True
    if etype != "html" and _sensitive_name(entity.get("name")):
        return True
    return False
def redact_gtm(obj: Any) -> Any:
    """Redact GTM output by default. Hides: parameter values of Constant/Lookup/Custom JS/Regex-table variables,
    of custom-template tags and variables, of server clients and transformations, of any entity whose name looks
    like a credential, and of any parameter whose key looks like one. Html tag bodies stay readable but credential-
    looking strings are masked."""
    return _mask_strings(_redact(obj))
def _redact(obj: Any) -> Any:
    if isinstance(obj, list):
        return [_redact(v) for v in obj]
    if not isinstance(obj, dict):
        return obj
    if isinstance(obj.get("parameter"), list) and "type" in obj and _redact_all_values(obj):
        out = {k: _redact(v) for k, v in obj.items() if k != "parameter"}
        out["parameter"] = _blank(obj["parameter"])
        return out
    if _sensitive_name(obj.get("key")) and isinstance(obj.get("key"), str):
        return _blank({k: v for k, v in obj.items()}) if any(k in obj for k in ("value", "list", "map")) else {k: _redact(v) for k, v in obj.items()}
    return {k: _redact(v) for k, v in obj.items()}
def _need(args, allowed, required=()):
    if not isinstance(args, dict):
        raise HubError("arguments must be an object")
    extra = set(args) - set(allowed)
    if extra:
        raise HubError("unexpected argument: " + sorted(extra)[0])
    for r in required:
        if r not in args:
            raise HubError("missing argument: " + r)


def _insufficient_scope(data: Any) -> bool:
    """True for Google's 403 caused by a token that lacks the Tag Manager scope (consent predates tagmanager.readonly)."""
    err = data.get("error") if isinstance(data, dict) else None
    if not isinstance(err, dict):
        return False
    text = str(err.get("message", "")).lower()
    reasons = [str(d.get("reason", "")) for d in err.get("details", []) if isinstance(d, dict)]
    reasons += [str(e.get("reason", "")) for e in err.get("errors", []) if isinstance(e, dict)]
    return "ACCESS_TOKEN_SCOPE_INSUFFICIENT" in reasons or "insufficient authentication scopes" in text or "insufficientpermissions" in text.replace(" ", "")


class _Base:
    OWNER_TOKEN = False  # True when the token is the owner's OAuth token (re-consent can fix a scope error)
    def __init__(self, tokens: ga.TokenProvider, http: Optional[core.Http] = None,
                 containers: Iterable[str] = DEFAULT_CONTAINERS, accounts: Iterable[str] = (DEFAULT_ACCOUNT,)):
        self.tokens, self.http = tokens, http or core.Http()
        self.containers, self.accounts = tuple(containers), tuple(accounts)

    # -- validation against the allowlist
    def _account(self, args) -> str:
        acct = args.get("account_id", self.accounts[0])
        if not isinstance(acct, str) or not _ACCOUNT.fullmatch(acct) or acct not in self.accounts:
            raise HubError("account_id is not allowed")
        return acct

    def _path(self, args, key, rx) -> str:
        v = args.get(key)
        if not isinstance(v, str) or not rx.fullmatch(v):
            raise HubError("invalid %s" % key)
        if "/".join(v.split("/")[:4]) not in self.containers:
            raise HubError("container is not in the allowlist")
        return v

    # -- transport
    def _call(self, method: str, path: str, scopes, body: Any = None, query: str = "") -> Any:
        status, data = self.http.request(
            method, BASE + path + query,
            headers={"Authorization": "Bearer " + self.tokens.token(scopes)}, json_body=body)
        if status == 403 and self.OWNER_TOKEN and _insufficient_scope(data):
            raise HubError("Reconnect the connector to grant Tag Manager access")
        if status == 403:
            raise HubError("Tag Manager denied access (HTTP 403). The identity lacks permission on this container.")
        if status == 404:
            raise HubError("Tag Manager resource not found or not visible to this identity (HTTP 404).")
        if status != 200 or data is None:
            raise HubError("Tag Manager request failed (HTTP %s)." % status)
        return data


class GtmReader(_Base):
    """Read-only. Scope: tagmanager.readonly."""
    OWNER_TOKEN = True

    def __init__(self, *a, site_fetch=None, **k):
        super().__init__(*a, **k)
        self._site_fetch = site_fetch or self._fetch_site

    def _read(self, path: str, query: str = "") -> Any:
        return self._call("GET", path, [ga.SCOPE_GTM_READ], query=query)

    @staticmethod
    def _fetch_site(url: str) -> str:
        import urllib.request

        class _NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):  # a redirect could leave the host allowlist
                return None
        req = urllib.request.Request(url, headers={"User-Agent": "wecare-platform-hub/1.0"})
        with urllib.request.build_opener(_NoRedirect).open(req, timeout=15) as r:
            return r.read(2_000_000).decode("utf-8", "replace")

    def list_accounts(self, args):
        _need(args, ())
        data = self._read("accounts")
        return [{"path": a["path"], "accountId": a.get("accountId"), "name": a.get("name")}
                for a in data.get("account", []) if a.get("accountId") in self.accounts]

    def list_containers(self, args):
        _need(args, ("account_id",))
        data = self._read("accounts/%s/containers" % self._account(args))
        return [{"path": c["path"], "publicId": c.get("publicId"), "name": c.get("name"),
                 "usageContext": c.get("usageContext"), "domainName": c.get("domainName")}
                for c in data.get("container", []) if c.get("path") in self.containers]

    def get_container(self, args):
        _need(args, ("container_path",), ("container_path",))
        c = self._read(self._path(args, "container_path", _CONTAINER))
        return {k: c.get(k) for k in ("path", "publicId", "name", "usageContext", "domainName", "tagManagerUrl", "fingerprint")}

    def list_workspaces(self, args):
        _need(args, ("container_path",), ("container_path",))
        path = self._path(args, "container_path", _CONTAINER)
        return [{"path": w["path"], "workspaceId": w.get("workspaceId"), "name": w.get("name"), "description": w.get("description")}
                for w in self._read(path + "/workspaces").get("workspace", [])]

    def workspace_status(self, args):
        _need(args, ("workspace_path",), ("workspace_path",))
        s = self._read(self._path(args, "workspace_path", _WORKSPACE) + "/status")
        return {"changes": len(s.get("workspaceChange", [])), "mergeConflicts": len(s.get("mergeConflict", [])),
                "changed": [{"type": c.get("changeStatus"), "entity": next((k for k in c if k not in ("changeStatus",)), None)}
                            for c in s.get("workspaceChange", [])[:50]]}

    def list_entities(self, args):
        _need(args, ("workspace_path", "kind"), ("workspace_path", "kind"))
        ws = self._path(args, "workspace_path", _WORKSPACE)
        kind = args["kind"]
        if kind not in ENTITY_KINDS:
            raise HubError("kind must be one of " + ", ".join(ENTITY_KINDS))
        items = self._read("%s/%s" % (ws, kind)).get(_JSON_KEY[kind], [])
        return {"count": len(items), "items": redact_gtm(items[:MAX_ITEMS]), "truncated": len(items) > MAX_ITEMS}

    def get_entity(self, args):
        _need(args, ("workspace_path", "kind", "id"), ("workspace_path", "kind", "id"))
        ws = self._path(args, "workspace_path", _WORKSPACE)
        kind, eid = args["kind"], args["id"]
        if kind not in ENTITY_KINDS or kind == "built_in_variables":
            raise HubError("kind must be one of " + ", ".join(k for k in ENTITY_KINDS if k != "built_in_variables"))
        if not isinstance(eid, str) or not _ENTITY_ID.fullmatch(eid):
            raise HubError("invalid id")
        return redact_gtm(self._read("%s/%s/%s" % (ws, kind, eid)))

    def list_versions(self, args):
        _need(args, ("container_path",), ("container_path",))
        data = self._read(self._path(args, "container_path", _CONTAINER) + "/version_headers")
        return [{k: h.get(k) for k in ("path", "containerVersionId", "name", "numTags", "numTriggers", "numVariables", "deleted")}
                for h in data.get("containerVersionHeader", [])[:MAX_ITEMS]]

    def get_version(self, args):
        _need(args, ("container_path", "version"), ("container_path", "version"))
        cp = self._path(args, "container_path", _CONTAINER)
        sel = args["version"]
        if not isinstance(sel, str) or not _VERSION_SEL.fullmatch(sel):
            raise HubError("version must be 'live', 'latest' or a number")
        path = {"live": cp + "/versions:live", "latest": cp + "/version_headers:latest"}.get(sel, "%s/versions/%s" % (cp, sel))
        v = self._read(path)
        if sel == "latest":  # header only; fetch the body for the id it names
            v = self._read("%s/versions/%s" % (cp, v["containerVersionId"]))
        out = {k: v.get(k) for k in ("path", "containerVersionId", "name", "description", "fingerprint")}
        out["counts"] = {k: len(v.get(k, [])) for k in ("tag", "trigger", "variable", "client", "transformation", "zone", "folder")}
        out["tags"] = redact_gtm(v.get("tag", [])[:MAX_ITEMS])
        out["triggers"] = redact_gtm(v.get("trigger", [])[:MAX_ITEMS])
        out["variables"] = redact_gtm(v.get("variable", [])[:MAX_ITEMS])
        return out

    def live_version(self, args):
        _need(args, ("container_path",), ("container_path",))
        v = self._read(self._path(args, "container_path", _CONTAINER) + "/versions:live")
        return {"containerVersionId": v.get("containerVersionId"), "name": v.get("name"),
                "fingerprint": v.get("fingerprint"), "tags": len(v.get("tag", [])),
                "triggers": len(v.get("trigger", [])), "variables": len(v.get("variable", [])),
                "clients": len(v.get("client", [])), "container": v.get("container", {}).get("publicId")}

    def audit_tracking(self, args):
        _need(args, ("container_path", "site_url"), ("container_path",))
        version = self._read(self._path(args, "container_path", _CONTAINER) + "/versions:live")
        site = None
        if args.get("site_url"):
            url = args["site_url"]
            if not isinstance(url, str) or not _SITE.fullmatch(url):
                raise HubError("site_url must be an https URL")
            if urllib.parse.urlparse(url).hostname not in SITE_HOSTS:
                raise HubError("site_url host must be one of: " + ", ".join(SITE_HOSTS))
            site = audit.extract_site_signals(self._site_fetch(url))
        findings = audit.analyze_version(version, site)
        return {"container": version.get("container", {}).get("publicId"),
                "liveVersion": version.get("containerVersionId"), "siteSignals": site, "findings": findings,
                "summary": {s: sum(1 for f in findings if f["severity"] == s) for s in ("error", "warning", "info")}}

    # -- consent, conversion and Google tag gateway diagnostics (read-only)
    def _site_url(self, args) -> Optional[str]:
        url = args.get("site_url")
        if not url:
            return None
        if not isinstance(url, str) or not _SITE.match(url):
            raise HubError("site_url must be an https URL")
        if urllib.parse.urlparse(url).hostname not in SITE_HOSTS:
            raise HubError("site_url host must be one of: " + ", ".join(SITE_HOSTS))
        return url

    def audit_consent(self, args):
        _need(args, ("container_path", "site_url"), ("container_path",))
        version = self._read(self._path(args, "container_path", _CONTAINER) + "/versions:live")
        url = self._site_url(args)
        site = audit.extract_consent_signals(self._site_fetch(url)) if url else None
        findings = audit.analyze_consent(version, site)
        tags = [t for t in version.get("tag", []) if not t.get("paused")]
        return {"container": version.get("container", {}).get("publicId"), "liveVersion": version.get("containerVersionId"),
                "siteConsent": site,
                "tags": [{"tagId": t.get("tagId"), "name": t.get("name"), "type": t.get("type"),
                          "consentStatus": (t.get("consentSettings") or {}).get("consentStatus", "notSet")} for t in tags[:MAX_ITEMS]],
                "findings": findings,
                "summary": {s: sum(1 for f in findings if f["severity"] == s) for s in ("error", "warning", "info")}}

    def diagnose_conversions(self, args):
        _need(args, ("container_path", "site_url"), ("container_path",))
        version = self._read(self._path(args, "container_path", _CONTAINER) + "/versions:live")
        url = self._site_url(args)
        site = audit.extract_site_signals(self._site_fetch(url)) if url else None
        findings = audit.analyze_conversions(version, site)
        kinds = {}
        for t in version.get("tag", []):
            if not t.get("paused") and t.get("type") in ("awct", "gaawe", "gclidw", "googtag", "html", "sp"):
                kinds[t["type"]] = kinds.get(t["type"], 0) + 1
        return {"container": version.get("container", {}).get("publicId"), "liveVersion": version.get("containerVersionId"),
                "activeTagsByType": kinds, "siteSignals": site, "findings": findings,
                "summary": {s: sum(1 for f in findings if f["severity"] == s) for s in ("error", "warning", "info")},
                "note": "Reads the published container and served HTML only. Server-side events (Meta CAPI, OpenAI CAPI) are "
                        "not visible here; their event_id (purchase:<paymentAttemptId>) must match the browser event_id."}

    def gateway_status(self, args):
        _need(args, ("container_path", "site_url"), ("container_path",))
        container = self._read(self._path(args, "container_path", _CONTAINER))
        public_id = container.get("publicId", "")
        url = self._site_url(args) or "https://wecare.digital/"
        analysis = audit.analyze_gateway_html(self._site_fetch(url), public_id)
        return {"container": public_id, "usageContext": container.get("usageContext"), "measurementPath": audit.GATEWAY_PATH,
                "origin": "%s.fps.goog" % public_id, "page": analysis,
                "edge": "CloudFront E3S985W8REDBY8 behaviours for %s and %s/* are managed by stack wecare-gen3-front-door-prod "
                        "(tools/gen3-front-door/generate.py). This tool cannot read CloudFront; use gtm_gateway_health for the live result."
                        % (audit.GATEWAY_PATH, audit.GATEWAY_PATH)}

    def gateway_health(self, args):
        _need(args, ("container_path", "host"), ("container_path",))
        host = args.get("host", SITE_HOSTS[0])
        if host not in SITE_HOSTS:
            raise HubError("host must be one of: " + ", ".join(SITE_HOSTS))
        container = self._read(self._path(args, "container_path", _CONTAINER))
        public_id = container.get("publicId", "")
        if not re.match(r"^GTM-[A-Z0-9]{4,10}$", public_id) or "web" not in (container.get("usageContext") or []):
            raise HubError("the gateway serves web containers only")
        base = "https://%s%s" % (host, audit.GATEWAY_PATH)
        probes = (("geo_health", base + "/?validate_geo=healthy"), ("loader_slash", base + "/?id=" + public_id),
                  ("loader_exact", base + "?id=" + public_id))
        checks = []
        for name, url in probes:
            try:
                status, ctype, body = self._probe(url)
            except Exception as exc:  # network failure is a finding, not a crash
                checks.append({"check": name, "ok": False, "status": 0, "error": type(exc).__name__})
                continue
            checks.append(audit.evaluate_probe(name, status, ctype, body))
        return {"container": public_id, "host": host, "checks": checks, "healthy": all(c["ok"] for c in checks)}

    @staticmethod
    def _probe(url: str):
        import urllib.error
        import urllib.request
        class _NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        req = urllib.request.Request(url, headers={"User-Agent": "wecare-platform-hub/1.0"})
        try:
            with urllib.request.build_opener(_NoRedirect).open(req, timeout=15) as r:
                return r.status, r.headers.get("content-type", ""), r.read(1_000_000).decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("content-type", "") if e.headers else "", ""

    def tools(self):
        cont = {"type": "string", "description": "accounts/<a>/containers/<c>"}
        ws = {"type": "string", "description": "accounts/<a>/containers/<c>/workspaces/<w>"}
        R = core.READ
        S = "google-tag-manager"
        return [
            ToolSpec("gtm_list_accounts", S, "List the Tag Manager accounts this server may read.", R, object_schema({}), self.list_accounts),
            ToolSpec("gtm_list_containers", S, "List web and server containers in the WECARE account.", R,
                     object_schema({"account_id": {"type": "string"}}), self.list_containers),
            ToolSpec("gtm_get_container", S, "Inspect one container.", R, object_schema({"container_path": cont}, ("container_path",)), self.get_container),
            ToolSpec("gtm_list_workspaces", S, "List workspaces of a container.", R, object_schema({"container_path": cont}, ("container_path",)), self.list_workspaces),
            ToolSpec("gtm_workspace_status", S, "Pending changes and merge conflicts in a workspace.", R, object_schema({"workspace_path": ws}, ("workspace_path",)), self.workspace_status),
            ToolSpec("gtm_list_entities", S, "List tags, triggers, variables, folders, templates, built-in variables, or (server) clients/transformations/zones. Credential-looking parameter values are redacted.",
                     R, object_schema({"workspace_path": ws, "kind": {"type": "string", "enum": list(ENTITY_KINDS)}}, ("workspace_path", "kind")), self.list_entities),
            ToolSpec("gtm_get_entity", S, "Inspect one tag, trigger, variable, folder, template, client, transformation or zone (redacted).", R,
                     object_schema({"workspace_path": ws, "kind": {"type": "string", "enum": [k for k in ENTITY_KINDS if k != "built_in_variables"]}, "id": {"type": "string"}},
                                   ("workspace_path", "kind", "id")), self.get_entity),
            ToolSpec("gtm_list_versions", S, "List container version headers (history for rollback).", R, object_schema({"container_path": cont}, ("container_path",)), self.list_versions),
            ToolSpec("gtm_get_version", S, "Inspect a container version: 'live', 'latest' or a version number.", R,
                     object_schema({"container_path": cont, "version": {"type": "string"}}, ("container_path", "version")), self.get_version),
            ToolSpec("gtm_live_version", S, "Summarise the published container version.", R, object_schema({"container_path": cont}, ("container_path",)), self.live_version),
            ToolSpec("gtm_audit_tracking", S, "Audit the published container (and optionally the live site HTML) for duplicate or debug pixels and dead tags.",
                     R, object_schema({"container_path": cont, "site_url": {"type": "string"}}, ("container_path",)), self.audit_tracking),
            ToolSpec("gtm_audit_consent", S, "Audit Consent Mode v2: per-tag consent settings in the published container, custom pixels without a consent check, and (optionally) the served page's consent defaults.",
                     R, object_schema({"container_path": cont, "site_url": {"type": "string"}}, ("container_path",)), self.audit_consent),
            ToolSpec("gtm_diagnose_conversions", S, "Diagnose conversion tracking in the published container: duplicate Google Ads, GA4, Meta and UET tags, missing Conversion Linker, browser purchases without an event id for server-side de-duplication.",
                     R, object_schema({"container_path": cont, "site_url": {"type": "string"}}, ("container_path",)), self.diagnose_conversions),
            ToolSpec("gtm_gateway_status", S, "Google tag gateway configuration as the served page shows it: loader path, single loader, fallback, container reference, consent order.",
                     R, object_schema({"container_path": cont, "site_url": {"type": "string"}}, ("container_path",)), self.gateway_status),
            ToolSpec("gtm_gateway_health", S, "Probe the first-party measurement path (/xnsn) on wecare.digital or www: geo health, /xnsn/ loader, and the exact /xnsn loader.",
                     R, object_schema({"container_path": cont, "host": {"type": "string", "enum": list(SITE_HOSTS)}}, ("container_path",)), self.gateway_health),
        ]


class GtmWriter(_Base):
    """Separately authorized writes. Never constructed with an owner OAuth token provider."""

    @staticmethod
    def _dry(args) -> bool:
        d = args.get("dry_run", True)
        if not isinstance(d, bool):
            raise HubError("dry_run must be a boolean")
        return d

    @staticmethod
    def _body(args, key="body") -> Dict[str, Any]:
        b = args.get(key)
        if (not isinstance(b, dict) or not isinstance(b.get("name"), str) or not 1 <= len(b["name"]) <= 200
                or not isinstance(b.get("type"), str) or len(core.canonical(b)) > MAX_BODY_BYTES):
            raise HubError("body must be an object with name (1..200 chars) and type, under 50 KB")
        return b

    def create_entity(self, args):
        _need(args, ("workspace_path", "kind", "body", "dry_run"), ("workspace_path", "kind", "body"))
        ws = self._path(args, "workspace_path", _WORKSPACE)
        kind = args["kind"]
        if kind not in WRITE_KINDS:
            raise HubError("kind must be one of " + ", ".join(WRITE_KINDS))
        body = self._body(args)
        if kind == "tags" and body.get("paused") is not True:
            body = dict(body, paused=True)  # new tags start paused; enabling is a separate approved step
        if self._dry(args):
            return {"dryRun": True, "wouldCall": "POST %s/%s" % (ws, kind), "createdPaused": kind == "tags"}
        return redact_gtm(self._call("POST", "%s/%s" % (ws, kind), [ga.SCOPE_GTM_EDIT], body))

    def update_entity(self, args):
        """Replace named top-level fields of an existing entity (read-modify-write with the fingerprint)."""
        _need(args, ("workspace_path", "kind", "id", "patch", "dry_run"), ("workspace_path", "kind", "id", "patch"))
        ws = self._path(args, "workspace_path", _WORKSPACE)
        kind, eid, patch = args["kind"], args["id"], args["patch"]
        if kind not in WRITE_KINDS or not isinstance(eid, str) or not _ENTITY_ID.fullmatch(eid):
            raise HubError("invalid kind or id")
        if not isinstance(patch, dict) or not patch or len(core.canonical(patch)) > MAX_BODY_BYTES:
            raise HubError("patch must be a non-empty object under 50 KB")
        if set(patch) & {"path", "accountId", "containerId", "workspaceId", "tagId", "triggerId", "variableId", "fingerprint"}:
            raise HubError("patch may not change identifiers or the fingerprint")
        path = "%s/%s/%s" % (ws, kind, eid)
        if self._dry(args):
            return {"dryRun": True, "wouldCall": "PUT " + path, "fields": sorted(patch)}
        cur = self._call("GET", path, [ga.SCOPE_GTM_EDIT])
        cur.update(patch)
        return redact_gtm(self._call("PUT", path, [ga.SCOPE_GTM_EDIT], cur, query="?fingerprint=" + urllib.parse.quote(str(cur.get("fingerprint", "")))))

    def set_tag_paused(self, args):
        _need(args, ("tag_path", "paused", "dry_run"), ("tag_path", "paused"))
        path = self._path(args, "tag_path", _TAG)
        if not isinstance(args["paused"], bool):
            raise HubError("paused must be a boolean")
        if self._dry(args):
            return {"dryRun": True, "wouldCall": "PUT " + path, "paused": args["paused"]}
        tag = self._call("GET", path, [ga.SCOPE_GTM_EDIT])
        tag["paused"] = args["paused"]
        return redact_gtm(self._call("PUT", path, [ga.SCOPE_GTM_EDIT], tag, query="?fingerprint=" + urllib.parse.quote(str(tag.get("fingerprint", "")))))

    def create_version(self, args):
        _need(args, ("workspace_path", "name", "notes", "dry_run"), ("workspace_path", "name"))
        ws = self._path(args, "workspace_path", _WORKSPACE)
        name, notes = args["name"], args.get("notes", "")
        if not isinstance(name, str) or not 1 <= len(name) <= 200 or not isinstance(notes, str) or len(notes) > 1000:
            raise HubError("name must be 1..200 characters and notes under 1000")
        if self._dry(args):
            return {"dryRun": True, "wouldCall": "POST %s:create_version" % ws}
        out = self._call("POST", ws + ":create_version", [ga.SCOPE_GTM_VERSIONS], {"name": name, "notes": notes})
        return {"versionPath": (out.get("containerVersion") or {}).get("path"), "compilerError": out.get("compilerError", False),
                "syncStatus": out.get("syncStatus")}

    def _live_id(self, container: str) -> Optional[str]:
        try:
            return str(self._call("GET", container + "/versions:live", [ga.SCOPE_GTM_READ]).get("containerVersionId"))
        except HubError:
            return None

    def publish_version(self, args):
        """Publish a version. The response names the previous live version: that is the rollback target."""
        _need(args, ("version_path", "dry_run"), ("version_path",))
        path = self._path(args, "version_path", _VERSION)
        container = "/".join(path.split("/")[:4])
        previous = self._live_id(container)
        if self._dry(args):
            return {"dryRun": True, "wouldCall": "POST %s:publish" % path, "previousLiveVersionId": previous}
        self._call("POST", path + ":publish", [ga.SCOPE_GTM_PUBLISH])
        return {"published": path, "previousLiveVersionId": previous,
                "rollback": "gtm_rollback with version_id=%s" % previous if previous else "no previous live version"}

    def rollback(self, args):
        """Re-publish an earlier version. It must exist and must not already be live."""
        _need(args, ("container_path", "version_id", "dry_run"), ("container_path", "version_id"))
        cp = self._path(args, "container_path", _CONTAINER)
        vid = args["version_id"]
        if not isinstance(vid, str) or not _ENTITY_ID.fullmatch(vid):
            raise HubError("invalid version_id")
        path = "%s/versions/%s" % (cp, vid)
        self._call("GET", path, [ga.SCOPE_GTM_READ])
        live = self._live_id(cp)
        if live == vid:
            raise HubError("that version is already live")
        if self._dry(args):
            return {"dryRun": True, "wouldCall": "POST %s:publish" % path, "currentLiveVersionId": live}
        self._call("POST", path + ":publish", [ga.SCOPE_GTM_PUBLISH])
        return {"rolledBackTo": vid, "replacedLiveVersionId": live}

    def delete_entity(self, args):
        _need(args, ("workspace_path", "kind", "id", "dry_run"), ("workspace_path", "kind", "id"))
        ws = self._path(args, "workspace_path", _WORKSPACE)
        if args["kind"] not in WRITE_KINDS or not isinstance(args["id"], str) or not _ENTITY_ID.fullmatch(args["id"]):
            raise HubError("invalid kind or id")
        path = "%s/%s/%s" % (ws, args["kind"], args["id"])
        if self._dry(args):
            return {"dryRun": True, "wouldCall": "DELETE " + path}
        status, _ = self.http.request("DELETE", BASE + path,
                                      headers={"Authorization": "Bearer " + self.tokens.token([ga.SCOPE_GTM_EDIT])})
        if status not in (200, 204):
            raise HubError("Tag Manager delete failed (HTTP %s)." % status)
        return {"deleted": path}

    def tools(self):
        dry = {"type": "boolean", "description": "Default true. Set false only with an approval token."}
        ws = {"type": "string", "description": "accounts/<a>/containers/<c>/workspaces/<w>"}
        cont = {"type": "string", "description": "accounts/<a>/containers/<c>"}
        kind = {"type": "string", "enum": list(WRITE_KINDS)}
        eid = {"type": "string"}
        S = "google-tag-manager"
        return [
            ToolSpec("gtm_create_entity", S, "Create a tag (created paused), trigger or variable in a workspace.", core.WRITE,
                     object_schema({"workspace_path": ws, "kind": kind, "body": {"type": "object"}, "dry_run": dry}, ("workspace_path", "kind", "body")), self.create_entity),
            ToolSpec("gtm_update_entity", S, "Edit fields of a tag, trigger or variable (fingerprint-checked).", core.WRITE,
                     object_schema({"workspace_path": ws, "kind": kind, "id": eid, "patch": {"type": "object"}, "dry_run": dry}, ("workspace_path", "kind", "id", "patch")), self.update_entity),
            ToolSpec("gtm_set_tag_paused", S, "Pause or unpause a workspace tag.", core.WRITE,
                     object_schema({"tag_path": {"type": "string"}, "paused": {"type": "boolean"}, "dry_run": dry}, ("tag_path", "paused")), self.set_tag_paused),
            ToolSpec("gtm_create_version", S, "Create (not publish) a container version from a workspace.", core.WRITE,
                     object_schema({"workspace_path": ws, "name": {"type": "string"}, "notes": {"type": "string"}, "dry_run": dry}, ("workspace_path", "name")), self.create_version),
            ToolSpec("gtm_publish_version", S, "Publish a container version to production. Returns the previous live version for rollback.", core.DEPLOY,
                     object_schema({"version_path": {"type": "string"}, "dry_run": dry}, ("version_path",)), self.publish_version),
            ToolSpec("gtm_rollback", S, "Roll production back by re-publishing an earlier version.", core.DEPLOY,
                     object_schema({"container_path": cont, "version_id": {"type": "string"}, "dry_run": dry}, ("container_path", "version_id")), self.rollback),
            ToolSpec("gtm_delete_entity", S, "Delete a workspace tag, trigger or variable.", core.DESTRUCTIVE,
                     object_schema({"workspace_path": ws, "kind": kind, "id": eid, "dry_run": dry}, ("workspace_path", "kind", "id")), self.delete_entity),
        ]


# Back-compat name used by probes and the operator CLI: a reader with the full legacy surface.
GtmAdapter = GtmReader
