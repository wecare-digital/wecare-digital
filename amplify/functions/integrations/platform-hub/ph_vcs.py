"""GitHub and GitLab for the hub. One interface (`TokenSource`, `allowed` scope), two providers.
Credentials never live in code. Each adapter takes a TokenSource: a zero-argument callable returning the token (or "").
In the hub mount the token comes from an owner-created Secrets Manager entry, named by config, and is read on first use only:
  GitHub  secret named by GITHUB_TOKEN_SECRET, suggested `wecare/github-mcp-token` {token}   (fine-grained, read-only repository permissions; add issues:write only if
                                                       the write tools are wanted)
  GitLab  secret named by GITLAB_TOKEN_SECRET {token} (no default; GitLab has no approved secret prefix)   (read_api; add api only if the write tools are wanted)
Neither secret exists today. With no token, or (GitLab) no configured project allow-list, every tool fails closed with
"... is not configured" and makes no network call.
Scope: GitHub is limited to owners in `GITHUB_ALLOWED_OWNERS` (default wecare-digital). GitLab is limited to the exact project
paths in `GITLAB_ALLOWED_PROJECTS` (comma separated, no default). Scope comes from configuration, never from a tool argument.
READ tools list repositories/projects, pull or merge requests, Actions runs or pipelines, and workflow/CI files (size capped).
WRITE tools (create issue, comment) are registered only when hub writes are enabled and need the gateway's signed one-use approval.
Redirects are never followed, so the token cannot be sent to another host.
"""
import base64
import re
import urllib.parse
from typing import Any, Callable, Dict, Iterable, Optional
import ph_comms as comms
import ph_core as core
from ph_core import HubError, ToolSpec, object_schema
TokenSource = Callable[[], str]
GITHUB_API = "https://api.github.com"
MAX_LIMIT = 30
MAX_FILE_BYTES = 100_000
DEFAULT_GITHUB_OWNERS = ("wecare-digital",)
_NAME = r"[A-Za-z0-9_.-]{1,100}"
_GH_REPO = re.compile(r"^(%s)/(%s)$" % (_NAME, _NAME))
_GL_PROJECT = re.compile(r"^[A-Za-z0-9_.-]{1,100}(/[A-Za-z0-9_.-]{1,100}){1,8}$")
_GH_WORKFLOW = re.compile(r"^\.github/workflows/[A-Za-z0-9_.-]{1,100}\.ya?ml$")
_GL_CI = re.compile(r"^[A-Za-z0-9_./-]{1,200}\.ya?ml$")
_REF = re.compile(r"^[A-Za-z0-9_./-]{1,100}$")
_STATE = ("open", "closed", "all")
_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
def _limit(args) -> int:
    v = args.get("limit", 10)
    if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= MAX_LIMIT:
        raise HubError("limit must be 1..%d" % MAX_LIMIT)
    return v
def _number(args, name="number") -> int:
    v = args.get(name)
    if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= 10_000_000:
        raise HubError("%s must be a positive integer" % name)
    return v
def _ref(args) -> Optional[str]:
    v = args.get("ref")
    if v is None:
        return None
    if not isinstance(v, str) or not _REF.match(v) or ".." in v:
        raise HubError("ref must be a branch, tag or commit name")
    return v
def _body(args, name, limit):
    v = args.get(name)
    if not isinstance(v, str) or not v.strip() or len(v) > limit or _CTRL.search(v.replace("\n", "").replace("\r", "").replace("\t", "")):
        raise HubError("%s must be 1..%d printable characters" % (name, limit))
    return v
def _slim(rec: Dict[str, Any], keys: Iterable[str]) -> Dict[str, Any]:
    return {k: rec[k] for k in keys if k in rec}
class _Base:
    name = ""
    api = ""
    def __init__(self, token: TokenSource, http: Optional[core.Http] = None):
        self._token, self.http = token, http or core.Http()
    def _check_configured(self) -> str:
        t = (self._token() or "").strip()
        if not t or any(c in t for c in "\r\n"):
            raise HubError("%s is not configured: no token is available (owner action: create the secret named in ph_vcs.py)." % self.name)
        return t
    def _headers(self, token: str) -> Dict[str, str]:
        raise NotImplementedError
    def _call(self, method: str, path: str, params: Optional[Dict[str, Any]] = None, body: Any = None, ok=(200,)):
        token = self._check_configured()
        url = self.api + path + ("?" + urllib.parse.urlencode(params) if params else "")
        status, data = self.http.request(method, url, headers=self._headers(token), json_body=body)
        if status in (401, 403):
            raise HubError("%s rejected the token or the token lacks permission (HTTP %s)." % (self.name, status))
        if status == 404:
            raise HubError("%s: not found, or not visible to this token." % self.name)
        if status not in ok or data is None:
            raise HubError("%s request failed (HTTP %s)." % (self.name, status))
        return data
class GitHubAdapter(_Base):
    name, api = "GitHub", GITHUB_API
    def __init__(self, token: TokenSource, http=None, owners: Iterable[str] = DEFAULT_GITHUB_OWNERS):
        super().__init__(token, http)
        self.owners = tuple(o.lower() for o in owners if o)
    def _headers(self, token):
        return {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "wecare-platform-hub"}
    def _repo(self, args) -> str:
        v = args.get("repo")
        m = _GH_REPO.match(v) if isinstance(v, str) else None
        if not m or m.group(1).lower() not in self.owners or ".." in v:
            raise HubError("repo must be owner/name with owner in: " + ", ".join(self.owners))
        return v
    def _owner(self, args) -> str:
        v = args.get("owner", self.owners[0] if self.owners else "")
        if not isinstance(v, str) or v.lower() not in self.owners:
            raise HubError("owner must be one of: " + ", ".join(self.owners))
        return v
    # READ
    def repos(self, args):
        comms.reject_unknown(args, {"owner", "limit"})
        owner = self._owner(args)
        try:
            d = self._call("GET", "/orgs/%s/repos" % owner, {"per_page": _limit(args), "sort": "pushed", "type": "all"})
        except HubError as e:
            if "not found" not in str(e):
                raise
            # The owner is a user account, not an organisation: list what this token can see and keep that owner's repos.
            d = [r for r in self._call("GET", "/user/repos", {"per_page": 100, "sort": "pushed", "affiliation": "owner,collaborator,organization_member"})
                 if isinstance(r, dict) and str((r.get("owner") or {}).get("login", "")).lower() == owner.lower()][:_limit(args)]
        return {"repos": [_slim(r, ("full_name", "private", "archived", "default_branch", "pushed_at", "open_issues_count", "visibility")) for r in d if isinstance(r, dict)]}
    def pulls(self, args):
        comms.reject_unknown(args, {"repo", "state", "limit"})
        state = args.get("state", "open")
        if state not in _STATE:
            raise HubError("state must be open, closed or all")
        d = self._call("GET", "/repos/%s/pulls" % self._repo(args), {"state": state, "per_page": _limit(args)})
        return {"pulls": [dict(_slim(p, ("number", "title", "state", "draft", "created_at", "updated_at", "merged_at")),
                               user=(p.get("user") or {}).get("login"), head=(p.get("head") or {}).get("ref"), base=(p.get("base") or {}).get("ref"))
                          for p in d if isinstance(p, dict)]}
    def pull(self, args):
        comms.reject_unknown(args, {"repo", "number"})
        p = self._call("GET", "/repos/%s/pulls/%d" % (self._repo(args), _number(args)))
        return dict(_slim(p, ("number", "title", "state", "draft", "merged", "mergeable_state", "additions", "deletions", "changed_files",
                              "commits", "created_at", "updated_at", "merged_at")),
                    user=(p.get("user") or {}).get("login"), head=(p.get("head") or {}).get("ref"), base=(p.get("base") or {}).get("ref"))
    def runs(self, args):
        comms.reject_unknown(args, {"repo", "branch", "status", "limit"})
        q: Dict[str, Any] = {"per_page": _limit(args)}
        if "branch" in args:
            if not isinstance(args["branch"], str) or not _REF.match(args["branch"]) or ".." in args["branch"]:
                raise HubError("branch is not valid")
            q["branch"] = args["branch"]
        if "status" in args:
            if args["status"] not in ("queued", "in_progress", "completed", "success", "failure", "cancelled"):
                raise HubError("status is not valid")
            q["status"] = args["status"]
        d = self._call("GET", "/repos/%s/actions/runs" % self._repo(args), q)
        return {"total": d.get("total_count"), "runs": [_slim(r, ("id", "name", "head_branch", "event", "status", "conclusion", "created_at", "run_number", "path"))
                                                        for r in d.get("workflow_runs", []) if isinstance(r, dict)]}
    def workflow_files(self, args):
        comms.reject_unknown(args, {"repo", "ref"})
        q = {"ref": _ref(args)} if _ref(args) else None
        d = self._call("GET", "/repos/%s/contents/.github/workflows" % self._repo(args), q)
        return {"files": [_slim(f, ("name", "path", "size")) for f in d if isinstance(f, dict) and f.get("type") == "file"]}
    def workflow_file(self, args):
        comms.reject_unknown(args, {"repo", "path", "ref"})
        path = args.get("path")
        if not isinstance(path, str) or not _GH_WORKFLOW.match(path) or ".." in path:
            raise HubError("path must be .github/workflows/<name>.yml")
        q = {"ref": _ref(args)} if _ref(args) else None
        d = self._call("GET", "/repos/%s/contents/%s" % (self._repo(args), path), q)
        if not isinstance(d, dict) or d.get("encoding") != "base64" or not isinstance(d.get("content"), str):
            raise HubError("GitHub did not return a file body")
        if int(d.get("size") or 0) > MAX_FILE_BYTES:
            raise HubError("workflow file is larger than %d bytes" % MAX_FILE_BYTES)
        return {"path": d.get("path"), "sha": d.get("sha"), "content": base64.b64decode(d["content"]).decode("utf-8", "replace")}
    # WRITE
    def create_issue(self, args):
        comms.reject_unknown(args, {"repo", "title", "body", "dry_run"})
        repo, title, body = self._repo(args), _body(args, "title", 256), _body(args, "body", 10000)
        if comms.check_dry_run(args):
            return {"dryRun": True, "service": "GitHub", "repo": repo, "titleLength": len(title), "bodyLength": len(body), "created": False}
        d = self._call("POST", "/repos/%s/issues" % repo, body={"title": title, "body": body}, ok=(201,))
        return {"dryRun": False, "created": True, "number": d.get("number"), "url": d.get("html_url")}
    def comment(self, args):
        comms.reject_unknown(args, {"repo", "number", "body", "dry_run"})
        repo, number, body = self._repo(args), _number(args), _body(args, "body", 10000)
        if comms.check_dry_run(args):
            return {"dryRun": True, "service": "GitHub", "repo": repo, "number": number, "bodyLength": len(body), "created": False}
        d = self._call("POST", "/repos/%s/issues/%d/comments" % (repo, number), body={"body": body}, ok=(201,))
        return {"dryRun": False, "created": True, "url": d.get("html_url")}
    def tools(self, writes: bool = False):
        S, R = "github", core.READ
        repo = {"repo": {"type": "string", "pattern": "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$"}}
        lim = {"limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT}}
        ref = {"ref": {"type": "string", "maxLength": 100}}
        dry = {"dry_run": {"type": "boolean", "description": "Default true."}}
        out = [
            ToolSpec("github_list_repos", S, "Repositories of an allow-listed GitHub owner, most recently pushed first.", R, object_schema(dict(lim, owner={"type": "string"})), self.repos),
            ToolSpec("github_list_pulls", S, "Pull requests of an allow-listed repository.", R, object_schema(dict(repo, state={"type": "string", "enum": list(_STATE)}, **lim), ("repo",)), self.pulls),
            ToolSpec("github_get_pull", S, "One pull request (metadata only, no diff).", R, object_schema(dict(repo, number={"type": "integer", "minimum": 1}), ("repo", "number")), self.pull),
            ToolSpec("github_list_workflow_runs", S, "GitHub Actions runs of an allow-listed repository.", R,
                     object_schema(dict(repo, branch={"type": "string"}, status={"type": "string"}, **lim), ("repo",)), self.runs),
            ToolSpec("github_list_workflow_files", S, "Files in .github/workflows of an allow-listed repository.", R, object_schema(dict(repo, **ref), ("repo",)), self.workflow_files),
            ToolSpec("github_get_workflow_file", S, "Read one workflow file under .github/workflows (max 100 KB).", R,
                     object_schema(dict(repo, path={"type": "string"}, **ref), ("repo", "path")), self.workflow_file),
        ]
        if writes:
            out += [
                ToolSpec("github_create_issue", S, "Create an issue in an allow-listed repository. Dry-run by default.", core.WRITE,
                         object_schema(dict(repo, title={"type": "string", "maxLength": 256}, body={"type": "string", "maxLength": 10000}, **dry), ("repo", "title", "body")), self.create_issue),
                ToolSpec("github_comment", S, "Comment on an issue or pull request in an allow-listed repository. Dry-run by default.", core.WRITE,
                         object_schema(dict(repo, number={"type": "integer", "minimum": 1}, body={"type": "string", "maxLength": 10000}, **dry), ("repo", "number", "body")), self.comment),
            ]
        return out
class GitLabAdapter(_Base):
    name = "GitLab"
    def __init__(self, token: TokenSource, http=None, projects: Iterable[str] = (), api: str = ""):
        super().__init__(token, http)
        self.projects = tuple(p.strip() for p in projects if p and _GL_PROJECT.match(p.strip()))
        api = (api or "").strip()
        if api and not api.startswith("https://"):
            raise HubError("GitLab base URL must be https")
        self.api = api.rstrip("/")
    def _headers(self, token):
        return {"PRIVATE-TOKEN": token, "Accept": "application/json", "User-Agent": "wecare-platform-hub"}
    def _check_configured(self) -> str:
        if not self.projects:
            raise HubError("GitLab is not configured: no authorized projects (config GITLAB_ALLOWED_PROJECTS is empty).")
        if not self.api:
            raise HubError("GitLab is not configured: GITLAB_BASE_URL is unset (set it to the API base, https only).")
        return super()._check_configured()
    def _project(self, args) -> str:
        v = args.get("project")
        if not isinstance(v, str) or v not in self.projects:
            if not self.projects:
                self._check_configured()
            raise HubError("project must be one of the authorized projects")
        return urllib.parse.quote(v, safe="")
    def projects_info(self, args):
        comms.reject_unknown(args, set())
        self._check_configured()
        return {"projects": [_slim(self._call("GET", "/projects/" + urllib.parse.quote(p, safe="")),
                                   ("path_with_namespace", "visibility", "archived", "default_branch", "last_activity_at", "open_issues_count"))
                             for p in self.projects[:20]]}
    def merge_requests(self, args):
        comms.reject_unknown(args, {"project", "state", "limit"})
        state = args.get("state", "opened")
        if state not in ("opened", "closed", "merged", "all"):
            raise HubError("state must be opened, closed, merged or all")
        d = self._call("GET", "/projects/%s/merge_requests" % self._project(args), {"state": state, "per_page": _limit(args)})
        return {"merge_requests": [dict(_slim(m, ("iid", "title", "state", "draft", "source_branch", "target_branch", "created_at", "updated_at", "merged_at")),
                                        author=(m.get("author") or {}).get("username")) for m in d if isinstance(m, dict)]}
    def pipelines(self, args):
        comms.reject_unknown(args, {"project", "status", "ref", "limit"})
        q: Dict[str, Any] = {"per_page": _limit(args)}
        if "status" in args:
            if args["status"] not in ("running", "pending", "success", "failed", "canceled", "skipped"):
                raise HubError("status is not valid")
            q["status"] = args["status"]
        if _ref(args):
            q["ref"] = _ref(args)
        d = self._call("GET", "/projects/%s/pipelines" % self._project(args), q)
        return {"pipelines": [_slim(p, ("id", "iid", "status", "ref", "source", "created_at", "updated_at")) for p in d if isinstance(p, dict)]}
    def ci_file(self, args):
        comms.reject_unknown(args, {"project", "path", "ref"})
        path = args.get("path", ".gitlab-ci.yml")
        if not isinstance(path, str) or not _GL_CI.match(path) or ".." in path or path.startswith("/"):
            raise HubError("path must be a .yml file path inside the repository")
        d = self._call("GET", "/projects/%s/repository/files/%s" % (self._project(args), urllib.parse.quote(path, safe="")), {"ref": _ref(args) or "HEAD"})
        if not isinstance(d, dict) or d.get("encoding") != "base64" or not isinstance(d.get("content"), str):
            raise HubError("GitLab did not return a file body")
        if int(d.get("size") or 0) > MAX_FILE_BYTES:
            raise HubError("file is larger than %d bytes" % MAX_FILE_BYTES)
        return {"path": d.get("file_path"), "content": base64.b64decode(d["content"]).decode("utf-8", "replace")}
    def create_issue(self, args):
        comms.reject_unknown(args, {"project", "title", "description", "dry_run"})
        proj, title, desc = self._project(args), _body(args, "title", 256), _body(args, "description", 10000)
        if comms.check_dry_run(args):
            return {"dryRun": True, "service": "GitLab", "titleLength": len(title), "descriptionLength": len(desc), "created": False}
        d = self._call("POST", "/projects/%s/issues" % proj, body={"title": title, "description": desc}, ok=(201,))
        return {"dryRun": False, "created": True, "iid": d.get("iid"), "url": d.get("web_url")}
    def comment(self, args):
        comms.reject_unknown(args, {"project", "kind", "iid", "body", "dry_run"})
        proj, iid, body = self._project(args), _number(args, "iid"), _body(args, "body", 10000)
        kind = args.get("kind")
        if kind not in ("issues", "merge_requests"):
            raise HubError("kind must be issues or merge_requests")
        if comms.check_dry_run(args):
            return {"dryRun": True, "service": "GitLab", "kind": kind, "iid": iid, "bodyLength": len(body), "created": False}
        d = self._call("POST", "/projects/%s/%s/%d/notes" % (proj, kind, iid), body={"body": body}, ok=(201,))
        return {"dryRun": False, "created": True, "noteId": d.get("id")}
    def tools(self, writes: bool = False):
        S, R = "gitlab", core.READ
        proj = {"project": {"type": "string", "description": "Exact path of an authorized project (config GITLAB_ALLOWED_PROJECTS)."}}
        lim = {"limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT}}
        dry = {"dry_run": {"type": "boolean", "description": "Default true."}}
        out = [
            ToolSpec("gitlab_list_projects", S, "Authorized GitLab projects (fails closed while GitLab is not configured).", R, object_schema({}), self.projects_info),
            ToolSpec("gitlab_list_merge_requests", S, "Merge requests of an authorized project.", R, object_schema(dict(proj, state={"type": "string"}, **lim), ("project",)), self.merge_requests),
            ToolSpec("gitlab_list_pipelines", S, "CI pipelines of an authorized project.", R, object_schema(dict(proj, status={"type": "string"}, ref={"type": "string"}, **lim), ("project",)), self.pipelines),
            ToolSpec("gitlab_get_ci_file", S, "Read the CI configuration file of an authorized project (max 100 KB).", R,
                     object_schema(dict(proj, path={"type": "string"}, ref={"type": "string"}), ("project",)), self.ci_file),
        ]
        if writes:
            out += [
                ToolSpec("gitlab_create_issue", S, "Create an issue in an authorized project. Dry-run by default.", core.WRITE,
                         object_schema(dict(proj, title={"type": "string", "maxLength": 256}, description={"type": "string", "maxLength": 10000}, **dry), ("project", "title", "description")), self.create_issue),
                ToolSpec("gitlab_comment", S, "Comment on an issue or merge request of an authorized project. Dry-run by default.", core.WRITE,
                         object_schema(dict(proj, kind={"type": "string", "enum": ["issues", "merge_requests"]}, iid={"type": "integer", "minimum": 1},
                                            body={"type": "string", "maxLength": 10000}, **dry), ("project", "kind", "iid", "body")), self.comment),
            ]
        return out
