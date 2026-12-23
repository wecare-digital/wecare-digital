"""Google credentials without stored keys.

Production path: AWS role -> Workload Identity Federation -> service-account impersonation.
  1. Sign an AWS STS GetCallerIdentity request (SigV4) with the Lambda role credentials.
  2. Exchange it at sts.googleapis.com for a federated token.
  3. Call IAM Credentials generateAccessToken for the least-privilege service account,
     asking for ONLY the scopes the current tool needs. Tokens last <= 15 minutes.
No Google private key is stored anywhere on this path.

Local operator path (`LocalGcloudTokenProvider`) exists only so an operator can run live probes
from a laptop. It refuses to run inside Lambda.
"""
import calendar
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import urllib.parse
from typing import Dict, Iterable, Optional, Tuple

from ph_core import Http, HubError

STS_URL = "https://sts.googleapis.com/v1/token"
IAMCRED_URL = "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/%s:generateAccessToken"
SUBJECT_TOKEN_TYPE = "urn:ietf:params:aws:token-type:aws4_request"
TOKEN_LIFETIME = "900s"

SCOPE_GTM_READ = "https://www.googleapis.com/auth/tagmanager.readonly"
SCOPE_GTM_EDIT = "https://www.googleapis.com/auth/tagmanager.edit.containers"
SCOPE_GTM_VERSIONS = "https://www.googleapis.com/auth/tagmanager.edit.containerversions"
SCOPE_GTM_PUBLISH = "https://www.googleapis.com/auth/tagmanager.publish"


REFRESH_MARGIN_SECONDS = 120   # a cached token is replaced this long before it expires
MAX_CACHED_SCOPE_SETS = 8
_ERROR_CODE = re.compile(r"[a-z][a-z_]{0,39}")
def _error_code(body) -> str:
    """Google's machine error code ("invalid_grant", "PERMISSION_DENIED"...) or "". Never the description: it can name principals."""
    err = body.get("error") if isinstance(body, dict) else None
    if isinstance(err, dict):
        err = err.get("status")
    err = err.lower() if isinstance(err, str) else ""
    return err if _ERROR_CODE.fullmatch(err) else ""
def _expiry(value, fallback: float) -> float:
    """Epoch seconds from an RFC 3339 `expireTime` (e.g. 2026-12-24T10:15:00Z), never later than `fallback`."""
    if isinstance(value, str):
        m = re.fullmatch(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z", value)
        if m:
            return min(fallback, float(calendar.timegm(time.strptime(m.group(1), "%Y-%m-%dT%H:%M:%S"))))
    return fallback
class TokenProvider:
    def token(self, scopes: Iterable[str]) -> str:  # pragma: no cover - interface
        raise NotImplementedError


def aws_subject_token(audience: str, region: str, credentials) -> str:
    """Build the URL-encoded JSON subject token Google expects for AWS federation."""
    from botocore.auth import SigV4Auth
    from botocore.awsrequest import AWSRequest

    host = "sts.%s.amazonaws.com" % region
    url = "https://%s/?Action=GetCallerIdentity&Version=2011-06-15" % host
    request = AWSRequest(method="POST", url=url, headers={
        "Host": host, "x-goog-cloud-target-resource": audience})
    SigV4Auth(credentials, "sts", region).add_auth(request)
    headers = [{"key": k, "value": v} for k, v in request.headers.items()]
    return urllib.parse.quote(json.dumps({"url": url, "method": "POST", "headers": headers}, separators=(",", ":")))


class WifTokenProvider(TokenProvider):
    def __init__(self, audience: str, service_account: str, region: str = "us-east-1",
                 http: Optional[Http] = None, credentials_fn=None):
        if not audience.startswith("//iam.googleapis.com/projects/") or "/workloadIdentityPools/" not in audience:
            raise HubError("audience must be //iam.googleapis.com/projects/<n>/locations/global/workloadIdentityPools/<pool>/providers/<provider>")
        if not service_account.endswith(".iam.gserviceaccount.com"):
            raise HubError("service_account must be an email ending in .iam.gserviceaccount.com")
        self.audience, self.sa, self.region = audience, service_account, region
        self.http = http or Http()
        self._credentials_fn = credentials_fn or self._default_credentials
        self._cache: Dict[Tuple[str, ...], Tuple[str, float]] = {}
        self._lock = threading.Lock()   # one exchange at a time: concurrent callers reuse the first caller's token

    @staticmethod
    def _default_credentials():
        import boto3
        creds = boto3.Session().get_credentials()
        if creds is None:
            raise HubError("no AWS credentials available for workload identity federation")
        return creds.get_frozen_credentials()

    def invalidate(self) -> None:
        with self._lock:
            self._cache.clear()
    def token(self, scopes: Iterable[str]) -> str:
        key = tuple(sorted(set(scopes)))
        with self._lock:
            hit = self._cache.get(key)
            if hit and hit[1] > time.time() + REFRESH_MARGIN_SECONDS:
                return hit[0]
            token, expires = self._mint(key)
            if len(self._cache) >= MAX_CACHED_SCOPE_SETS:
                self._cache.pop(min(self._cache, key=lambda k: self._cache[k][1]))
            self._cache[key] = (token, expires)
            return token
    def _mint(self, key: Tuple[str, ...]) -> Tuple[str, float]:
        subject = aws_subject_token(self.audience, self.region, self._credentials_fn())
        status, body = self.http.request("POST", STS_URL, json_body={
            "grantType": "urn:ietf:params:oauth:grant-type:token-exchange",
            "audience": self.audience,
            "scope": "https://www.googleapis.com/auth/cloud-platform",
            "requestedTokenType": "urn:ietf:params:oauth:token-type:access_token",
            "subjectTokenType": SUBJECT_TOKEN_TYPE,
            "subjectToken": subject})
        if status != 200 or not isinstance(body, dict) or not body.get("access_token"):
            raise HubError("Google STS rejected the AWS identity (HTTP %s%s). Check the workload identity provider condition."
                           % (status, ", " + _error_code(body) if _error_code(body) else ""))
        status, imp = self.http.request(
            "POST", IAMCRED_URL % self.sa,
            headers={"Authorization": "Bearer " + body["access_token"]},
            json_body={"scope": list(key), "lifetime": TOKEN_LIFETIME})
        if status != 200 or not isinstance(imp, dict) or not imp.get("accessToken"):
            raise HubError("service account impersonation denied (HTTP %s%s). Grant roles/iam.workloadIdentityUser to the federated principal."
                           % (status, ", " + _error_code(imp) if _error_code(imp) else ""))
        return imp["accessToken"], _expiry(imp.get("expireTime"), time.time() + 840)
class StaticTokenProvider(TokenProvider):
    """Wraps an already-minted short-lived token (tests, operator tooling)."""

    def __init__(self, token: str):
        self._token = token

    def token(self, scopes: Iterable[str]) -> str:
        return self._token


class LocalGcloudTokenProvider(TokenProvider):
    """Operator laptop only. Uses an isolated gcloud config so global gcloud state is untouched."""

    def __init__(self, sa_key_json: str):
        if os.environ.get("AWS_EXECUTION_ENV") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
            raise HubError("LocalGcloudTokenProvider must not run inside Lambda; use WifTokenProvider")
        self._key = sa_key_json

    def token(self, scopes: Iterable[str]) -> str:
        with tempfile.TemporaryDirectory() as cfg, tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, dir=cfg) as f:
            os.chmod(f.name, 0o600)
            f.write(self._key)
            f.flush()
            e = dict(os.environ, CLOUDSDK_CONFIG=cfg)
            r = subprocess.run(["gcloud", "auth", "activate-service-account", "--key-file=" + f.name],
                               env=e, capture_output=True, text=True, timeout=60)
            os.unlink(f.name)
            if r.returncode:
                raise HubError("gcloud could not activate the service account")
            r = subprocess.run(["gcloud", "auth", "print-access-token", "--scopes=" + ",".join(sorted(set(scopes)))],
                               env=e, capture_output=True, text=True, timeout=60)
            if r.returncode or not r.stdout.strip():
                raise HubError("gcloud could not mint a token for the requested scopes")
            return r.stdout.strip()
