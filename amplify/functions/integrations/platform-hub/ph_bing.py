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


class BingAdapter:
    def __init__(self, webmaster_key_fn, indexnow_key_fn=None, http: Optional[core.Http] = None):
        self._wk, self._ik, self.http = webmaster_key_fn, indexnow_key_fn or (lambda: ""), http or core.Http()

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

    @staticmethod
    def _site(args) -> str:
        s = args.get("site_url", SITE_URLS[0])
        if s not in SITE_URLS:
            raise HubError("site_url must be one of: " + ", ".join(SITE_URLS))
        return s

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
        status, _ = self.http.request("POST", INDEXNOW, json_body={"host": "wecare.digital", "key": key,
                                                                    "keyLocation": "https://wecare.digital/%s.txt" % key, "urlList": urls})
        if status not in (200, 202):
            raise HubError("IndexNow rejected the submission (HTTP %s)." % status)
        return {"submitted": len(urls), "httpStatus": status}

    def tools(self):
        site = {"site_url": {"type": "string", "enum": list(SITE_URLS)}}
        S, R = "bing-webmaster", core.READ
        return [
            ToolSpec("bing_list_sites", S, "List Bing Webmaster sites and verification state.", R, object_schema({}), self.sites),
            ToolSpec("bing_crawl_stats", S, "Crawl statistics for the site.", R, object_schema(site), self.crawl_stats),
            ToolSpec("bing_url_submission_quota", S, "Remaining daily URL submission quota.", R, object_schema(site), self.submission_quota),
            ToolSpec("bing_sitemaps", S, "Submitted sitemaps/feeds and their status.", R, object_schema(site), self.sitemaps),
            ToolSpec("indexnow_submit", "indexnow", "Submit changed URLs to IndexNow (public effect, dry-run by default).", core.WRITE,
                     object_schema({"urls": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_URLS}, "dry_run": {"type": "boolean"}}, ("urls",)),
                     self.indexnow_submit),
        ]
