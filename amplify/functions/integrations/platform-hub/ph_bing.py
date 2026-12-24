"""Bing Webmaster Tools (read-only) and IndexNow (approval-gated URL submission).

Credentials: `wecare/bing/api` {"api_key"} for Webmaster Tools (the API only accepts the key as a query parameter, so
the URL is never logged or put in an error). IndexNow: `wecare/indexnow` {"key"}, hosted at https://wecare.digital/<key>.txt.
"""
import re
import urllib.parse
from typing import Any, Optional

import ph_core as core
from ph_core import HubError, ToolSpec, object_schema

WMT = "https://ssl.bing.com/webmaster/api.svc/json/"
INDEXNOW = "https://api.indexnow.org/IndexNow"
HOSTS = ("wecare.digital", "www.wecare.digital")
SITE_URLS = ("https://wecare.digital/", "https://www.wecare.digital/")
_KEY = re.compile(r"^[A-Za-z0-9-]{8,128}$")
MAX_URLS = 100


def site_host(value) -> Optional[str]:
    """Normalise a site URL to its bare lowercase host without `www.`; None if it is not one of our hosts.
    Accepts `wecare.digital`, `WWW.wecare.digital/`, `http://wecare.digital`, `https://www.wecare.digital/path`, `sc-domain:wecare.digital`."""
    if not isinstance(value, str) or not value.strip() or len(value) > 300:
        return None
    v = value.strip().lower()
    if v.startswith("sc-domain:"):
        v = v[len("sc-domain:"):]
    if "://" not in v:
        v = "https://" + v
    host = (urllib.parse.urlparse(v).hostname or "").rstrip(".")
    host = host[4:] if host.startswith("www.") else host
    return host if host in {h.replace("www.", "", 1) for h in HOSTS} else None
class BingAdapter:
    def __init__(self, webmaster_key_fn, indexnow_key_fn=None, http: Optional[core.Http] = None, site_url_fn=None, key_fetch=None):
        self._wk, self._ik, self.http = webmaster_key_fn, indexnow_key_fn or (lambda: ""), http or core.Http()
        self._key_fetch = key_fetch  # url -> (status, text); default is a plain HTTPS GET with no redirects
        self._configured = site_url_fn or (lambda: "")  # stored `site_url` in wecare/bing/api; optional, may be stale
        self._resolved: dict = {}

    def _wmt(self, method: str, **query) -> Any:
        key = self._wk()
        if not key:
            raise HubError("Bing Webmaster API key is not configured (secret wecare/bing/api).")
        q = urllib.parse.urlencode(dict(query, apikey=key))
        status, body = self.http.request("GET", "%s%s?%s" % (WMT, method, q))
        if status in (401, 403):
            raise HubError("Bing rejected the API key (HTTP %s)." % status)
        if status != 200 or not isinstance(body, dict) or "d" not in body:
            raise HubError("Bing Webmaster request failed (HTTP %s)." % status)
        return body["d"]

    def _site(self, args) -> str:
        """Return the exact site URL Bing knows. The requested/stored value is normalised (scheme, www, trailing slash,
        case) and matched against GetUserSites; verified sites win and the API's own spelling is used. When the API
        has no match, fall back to the canonical form so the call still works."""
        asked = args.get("site_url")
        host = site_host(asked) if asked is not None else (site_host(self._configured()) or site_host(SITE_URLS[0]))
        if host is None:
            raise HubError("site_url must be one of: " + ", ".join(SITE_URLS))
        if host not in self._resolved:
            found = None
            try:
                sites = [x for x in self._wmt("GetUserSites") if isinstance(x, dict) and site_host(x.get("Url")) == host]
                sites.sort(key=lambda x: (not x.get("IsVerified"), x.get("Url") != "https://%s/" % host))
                found = sites[0]["Url"] if sites else None
            except HubError:
                found = None  # lookup is best effort; the real call below reports credential problems
            self._resolved[host] = found or "https://%s/" % host
        return self._resolved[host]
    def sites(self, args):
        if args:
            raise HubError("unexpected argument: " + sorted(args)[0])
        return [{"url": s.get("Url"), "verified": s.get("IsVerified")} for s in self._wmt("GetUserSites")]

    def crawl_stats(self, args):
        extra = set(args) - {"site_url"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        return self._wmt("GetCrawlStats", siteUrl=self._site(args))

    def submission_quota(self, args):
        extra = set(args) - {"site_url"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        return self._wmt("GetUrlSubmissionQuota", siteUrl=self._site(args))

    def sitemaps(self, args):
        extra = set(args) - {"site_url"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        return self._wmt("GetFeeds", siteUrl=self._site(args))

    def indexnow_submit(self, args):
        extra = set(args) - {"urls", "dry_run"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        urls = args.get("urls")
        if not isinstance(urls, list) or not 1 <= len(urls) <= MAX_URLS:
            raise HubError("urls must be a list of 1..%d" % MAX_URLS)
        for u in urls:
            p = urllib.parse.urlparse(u) if isinstance(u, str) else None
            if not p or p.scheme != "https" or p.hostname not in HOSTS or len(u) > 500:
                raise HubError("every url must be https on " + ", ".join(HOSTS))
        dry = args.get("dry_run", True)
        if not isinstance(dry, bool):
            raise HubError("dry_run must be a boolean")
        if dry:
            return {"dryRun": True, "wouldSubmit": len(urls)}
        key = self._ik()
        if not _KEY.match(key or ""):
            raise HubError("IndexNow key is not configured (secret wecare/indexnow).")
        check = self._verify_key_file(key)
        if not check["hosted"]:
            raise HubError("IndexNow key file check failed: %s. Nothing was submitted." % check["problem"])
        status, _ = self.http.request("POST", INDEXNOW, json_body={"host": "wecare.digital", "key": key,
                                                                    "keyLocation": "https://wecare.digital/%s.txt" % key, "urlList": urls})
        if status not in (200, 202):
            raise HubError("IndexNow rejected the submission (HTTP %s)." % status)
        return {"submitted": len(urls), "httpStatus": status}

    def _verify_key_file(self, key: str) -> dict:
        """IndexNow only accepts a submission when https://<host>/<key>.txt serves exactly the key. Check it first."""
        import ph_comms
        url = "https://%s/%s.txt" % (HOSTS[0], key)
        try:
            status, text = (self._key_fetch or (lambda u: ph_comms.text_request(self.http, "GET", u)))(url)
        except HubError as e:
            return {"hosted": False, "problem": str(e)}
        if status != 200:
            return {"hosted": False, "problem": "key file returned HTTP %s" % status}
        if (text or "").strip() != key:
            return {"hosted": False, "problem": "key file content does not match the configured key"}
        return {"hosted": True, "problem": ""}
    def indexnow_verify_key(self, args):
        if args:
            raise HubError("unexpected argument: " + sorted(args)[0])
        key = self._ik()
        if not _KEY.match(key or ""):
            return {"keyConfigured": False, "hosted": False, "problem": "IndexNow key is not configured (secret wecare/indexnow)."}
        res = self._verify_key_file(key)
        return {"keyConfigured": True, "hosted": res["hosted"], "problem": res["problem"]}
    def tools(self):
        site = {"site_url": {"type": "string", "description": "wecare.digital or www.wecare.digital; scheme, www and trailing slash are normalised."}}
        S, R = "bing-webmaster", core.READ
        return [
            ToolSpec("bing_list_sites", S, "List Bing Webmaster sites and verification state.", R, object_schema({}), self.sites),
            ToolSpec("bing_crawl_stats", S, "Crawl statistics for the site.", R, object_schema(site), self.crawl_stats),
            ToolSpec("bing_url_submission_quota", S, "Remaining daily URL submission quota.", R, object_schema(site), self.submission_quota),
            ToolSpec("bing_sitemaps", S, "Submitted sitemaps/feeds and their status.", R, object_schema(site), self.sitemaps),
            ToolSpec("indexnow_verify_key", "indexnow", "Check that the IndexNow key file is hosted on the site and matches the stored key (never returns the key).", R, object_schema({}), self.indexnow_verify_key),
            ToolSpec("indexnow_submit", "indexnow", "Submit changed URLs to IndexNow (public effect, dry-run by default).", core.WRITE,
                     object_schema({"urls": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_URLS}, "dry_run": {"type": "boolean"}}, ("urls",)),
                     self.indexnow_submit),
        ]
