"""Internal Workload Identity Federation self-test (direct Lambda invoke only).

Proves, from inside the real execution role, that the production Google path works:
  AWS role -> sts.googleapis.com (federated token) -> IAM Credentials generateAccessToken
  -> two read-only Google calls (enabled APIs, BigQuery dataset ids).

Reachability: the handler runs this ONLY for an event that is not an API Gateway event (no
`requestContext`, `routeKey`, `rawPath`, `headers`, `httpMethod`) and carries
`{"action": "wif-selftest"}`. Every API Gateway invocation carries `requestContext`, so no HTTP caller
can reach it; a caller needs `lambda:InvokeFunction` (IAM).

Output contract: HTTP statuses, counts, API names and dataset ids only. No token, no subject token,
no response body of a failed call beyond a short Google error status string. Read-only: GETs against
Google plus the STS/IAM Credentials token calls. Never writes anything.
"""
import os

import gm_common as c
import ph_google_auth as gauth

ACTION = "wif-selftest"
# The `scope` for generateAccessToken. Read-only, so even a bug here cannot write.
SCOPE = "https://www.googleapis.com/auth/cloud-platform.read-only"
MAX_ITEMS = 500
_API_BASES = {
    "serviceusage": "https://serviceusage.googleapis.com/v1/projects/%s/services?filter=state:ENABLED&pageSize=200",
    "bigquery": "https://bigquery.googleapis.com/bigquery/v2/projects/%s/datasets?maxResults=200",
}
_API_BLOCKED = ("requestContext", "routeKey", "rawPath", "headers", "httpMethod", "version", "body")


def is_selftest_event(event):
    """True only for a bare direct-invoke event. Fails closed for anything shaped like HTTP."""
    if not isinstance(event, dict) or event.get("action") != ACTION:
        return False
    return not any(k in event for k in _API_BLOCKED)


def _short_error(body):
    err = body.get("error") if isinstance(body, dict) else None
    if isinstance(err, dict):
        return {"status": str(err.get("status", ""))[:40], "message": str(err.get("message", ""))[:160]}
    if isinstance(err, str):
        return {"status": err[:40], "message": str(body.get("error_description", ""))[:160]}
    return {}


def _identity(sts):
    ident = sts.get_caller_identity()
    arn = ident.get("Arn", "")
    # arn:aws:sts::<acct>:assumed-role/<role>/<session>; the session name is the function name.
    parts = arn.split(":", 5)[-1].split("/")
    return {"account": ident.get("Account"), "role": parts[1] if len(parts) > 2 else "", "type": parts[0]}


def run(env=None, credentials_fn=None, sts_client=None):
    """Execute the self-test and return a JSON-serialisable report. Never raises."""
    env = os.environ if env is None else env
    audience = env.get("GOOGLE_WIF_AUDIENCE", "")
    sa = env.get("GOOGLE_WIF_SERVICE_ACCOUNT", "")
    report = {"selftest": ACTION, "audience_provider": audience.rsplit("/", 1)[-1], "service_account": sa,
              "steps": {}, "ok": False}
    steps = report["steps"]
    try:
        if sts_client is None:
            import boto3
            sts_client = boto3.client("sts")
        steps["aws_identity"] = _identity(sts_client)

        region = env.get("AWS_REGION", "us-east-1")
        if credentials_fn is None:
            credentials_fn = gauth.WifTokenProvider._default_credentials
        subject = gauth.aws_subject_token(audience, region, credentials_fn())

        status, body = c.call_json("POST", gauth.STS_URL, payload={
            "grantType": "urn:ietf:params:oauth:grant-type:token-exchange",
            "audience": audience,
            "scope": "https://www.googleapis.com/auth/cloud-platform",
            "requestedTokenType": "urn:ietf:params:oauth:token-type:access_token",
            "subjectTokenType": gauth.SUBJECT_TOKEN_TYPE,
            "subjectToken": subject})
        federated = body.get("access_token") if isinstance(body, dict) else None
        steps["sts_exchange"] = {"http": status, "federated_token": bool(federated)}
        if status != 200 or not federated:
            steps["sts_exchange"].update(_short_error(body))
            return report

        status, body = c.call_json(
            "POST", gauth.IAMCRED_URL % sa, headers={"Authorization": "Bearer " + federated},
            payload={"scope": [SCOPE], "lifetime": "300s"})
        token = body.get("accessToken") if isinstance(body, dict) else None
        steps["generate_access_token"] = {"http": status, "access_token": bool(token), "scope": SCOPE}
        if status != 200 or not token:
            steps["generate_access_token"].update(_short_error(body))
            return report

        project = sa.split("@", 1)[1].split(".", 1)[0] if "@" in sa else ""
        auth = {"Authorization": "Bearer " + token}
        status, body = c.call_json("GET", _API_BASES["serviceusage"] % project, headers=auth)
        su = {"http": status}
        if status == 200 and isinstance(body, dict):
            names = [s.get("config", {}).get("name", "") for s in body.get("services", [])][:MAX_ITEMS]
            su.update({"enabled_count_first_page": len(names), "more": bool(body.get("nextPageToken")),
                       "enabled": sorted(n for n in names if n)})
        else:
            su.update(_short_error(body))
        steps["serviceusage_list_enabled"] = su

        status, body = c.call_json("GET", _API_BASES["bigquery"] % project, headers=auth)
        bq = {"http": status}
        if status == 200 and isinstance(body, dict):
            ids = [d.get("datasetReference", {}).get("datasetId", "") for d in body.get("datasets", [])][:MAX_ITEMS]
            bq.update({"dataset_count": len(ids), "more": bool(body.get("nextPageToken")), "datasets": sorted(i for i in ids if i)})
        else:
            bq.update(_short_error(body))
        steps["bigquery_list_datasets"] = bq

        report["ok"] = True  # federation + impersonation worked; per-API 403s are reported, not hidden
    except Exception as e:  # noqa: BLE001 - report the type only; messages can carry request detail
        report["error"] = type(e).__name__
    return report
