"""Google Indexing API: metadata read, and URL_UPDATED publish (WRITE: dry-run by default, signed one-use approval).

Auth: Workload Identity Federation token, scope `indexing`. Google documents this API for JobPosting and livestream
(BroadcastEvent) pages only; it also needs the service account to be an owner of the property in Search Console.
URLs are limited to https on the WECARE.DIGITAL hosts. URL_DELETED is deliberately not offered.
"""
import urllib.parse
from typing import List

import ph_core as core
import ph_gapi as g
from ph_core import HubError

SCOPE = "https://www.googleapis.com/auth/indexing"
HOSTS = ("wecare.digital", "www.wecare.digital")
ENDPOINT = "https://indexing.googleapis.com/v3/urlNotifications"
HINTS = {403: "service account is not an owner of this URL's property in Search Console (or the page type is not eligible)",
         429: "Indexing API publish quota exhausted"}


def check_url(value) -> str:
    try:
        p = urllib.parse.urlparse(value) if isinstance(value, str) and len(value) <= 500 else None
        port = p.port if p else None
    except ValueError:
        p, port = None, None
    if (not p or p.scheme != "https" or p.hostname not in HOSTS or p.fragment or p.username or p.password
            or port or any(c.isspace() or ord(c) < 33 for c in value)):
        raise HubError("url must be an https URL on " + " or ".join(HOSTS) + " without fragment or credentials")
    return value


class IndexingAdapter:
    def __init__(self, tokens, http=None):
        self.api = g.GoogleCaller(tokens, http)

    def metadata(self, args):
        g.reject_unknown(args, ("url",))
        url = check_url(args.get("url"))
        d = self.api.call("Indexing get metadata", "GET", ENDPOINT + "/metadata?url=" + urllib.parse.quote(url, safe=""), [SCOPE], hints=HINTS, allow=(404,))
        if d.get("_status") == 404:  # Google answers 404 when it holds no notification for the URL
            return {"url": url, "latestUpdate": None, "latestRemove": None, "note": "no Indexing API notification recorded for this URL"}
        return {k: d.get(k) for k in ("url", "latestUpdate", "latestRemove")}

    def publish(self, args):
        g.reject_unknown(args, ("url", "dry_run"))
        url = check_url(args.get("url"))
        dry = args.get("dry_run", True)
        if not isinstance(dry, bool):
            raise HubError("dry_run must be a boolean")
        if dry:
            return {"dryRun": True, "wouldPublish": {"url": url, "type": "URL_UPDATED"}}
        d = self.api.call("Indexing publish", "POST", ENDPOINT + ":publish", [SCOPE], {"url": url, "type": "URL_UPDATED"}, hints=HINTS)
        return {"published": True, "notification": (d.get("urlNotificationMetadata") or {})}

    def tools(self) -> List[core.ToolSpec]:
        S, o = "google-indexing", core.object_schema
        url = {"type": "string", "maxLength": 500, "description": "https URL on wecare.digital"}
        return [
            core.ToolSpec("indexing_get_metadata", S, "Latest Indexing API notification Google holds for a URL. Read only.", core.READ, o({"url": url}, ("url",)), self.metadata),
            core.ToolSpec("indexing_publish_url_updated", S,
                          "Tell Google a URL was updated (Indexing API URL_UPDATED). Public effect; dry-run by default. Google supports this for job-posting and livestream pages only.",
                          core.WRITE, o({"url": url, "dry_run": {"type": "boolean"}}, ("url",)), self.publish),
        ]
