"""SEO crawl-hygiene audits for https://wecare.digital (READ only, public GET, fixed host allow-list, no credentials).
`seo_site_audit`: robots.txt + sitemap.xml + canonical tags. `seo_jsonld_audit_sitemap`: JSON-LD audit of the first N
sitemap URLs (N <= 25). The XML is read with a regex, never an XML parser, so entity expansion is not possible.
Redirects are not followed: a 3xx on a checked page is reported as a finding.
"""
import re
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Dict, List, Optional, Tuple
import ph_core as core
import ph_schema
from ph_core import HubError, ToolSpec, object_schema
SITE = "https://wecare.digital"
HOSTS = ("wecare.digital", "www.wecare.digital")
MAX_JSONLD_URLS = 25
MAX_CANONICAL_SAMPLE = 10
MAX_BODY = 3_000_000
SITEMAP_URL_LIMIT = 50000
_LOC = re.compile(r"<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s][^<\]]*?)\s*(?:\]\]>)?\s*</loc>", re.I)
_LASTMOD = re.compile(r"<lastmod>\s*(\d{4}-\d{2}-\d{2}(?:T[0-9:.+\-Zz]+)?)\s*</lastmod>", re.I)
_LINK = re.compile(r"<link\b[^>]*>", re.I)
_META = re.compile(r"<meta\b[^>]*>", re.I)
_ATTR = re.compile(r"""([a-zA-Z\-:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')""")
Fetch = Callable[[str], Tuple[int, str, str]]  # url -> (status, content-type, body)


def _f(sev: str, code: str, msg: str) -> Dict[str, str]:
    return {"severity": sev, "code": code, "message": msg}


def _attrs(tag: str) -> Dict[str, str]:
    return {m.group(1).lower(): (m.group(2) if m.group(2) is not None else m.group(3)) for m in _ATTR.finditer(tag)}


def _norm(url: str) -> str:
    p = urllib.parse.urlparse(url)
    return "%s://%s%s" % (p.scheme, (p.hostname or "").lower(), p.path.rstrip("/") or "") + ("?" + p.query if p.query else "")


def parse_sitemap(xml: str) -> Dict[str, Any]:
    """{'kind': 'index'|'urlset'|'unknown', 'locs': [...], 'lastmods': int}"""
    head = (xml or "")[:2000].lower()
    kind = "index" if "<sitemapindex" in head else "urlset" if "<urlset" in head else "unknown"
    return {"kind": kind, "locs": _LOC.findall(xml or ""), "lastmods": len(_LASTMOD.findall(xml or ""))}


def audit_robots(status: int, ctype: str, text: str) -> Dict[str, Any]:
    f: List[Dict[str, str]] = []
    if status != 200:
        f.append(_f("error", "ROBOTS_STATUS", "robots.txt returned HTTP %s." % status))
        return {"status": status, "sitemaps": [], "findings": f}
    if "text/plain" not in (ctype or "").lower():
        f.append(_f("warning", "ROBOTS_CONTENT_TYPE", "robots.txt content-type is %r, expected text/plain." % (ctype or "")[:40]))
    sitemaps, group_all, blocks_all = [], False, False
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        k, v = (x.strip() for x in line.split(":", 1))
        k = k.lower()
        if k == "sitemap":
            sitemaps.append(v)
        elif k == "user-agent":
            group_all = v == "*"
        elif k == "disallow" and group_all and v == "/":
            blocks_all = True
    if blocks_all:
        f.append(_f("error", "ROBOTS_BLOCKS_ALL", "robots.txt disallows / for all user agents."))
    if not sitemaps:
        f.append(_f("warning", "ROBOTS_NO_SITEMAP", "robots.txt has no Sitemap: line."))
    for s in sitemaps:
        u = urllib.parse.urlparse(s)
        if u.scheme != "https" or u.hostname not in HOSTS:
            f.append(_f("warning", "ROBOTS_SITEMAP_HOST", "Sitemap line points outside the site: %s" % s[:100]))
    return {"status": status, "sitemaps": sitemaps, "disallowsAll": blocks_all, "findings": f}


def audit_sitemap(status: int, ctype: str, xml: str) -> Dict[str, Any]:
    f: List[Dict[str, str]] = []
    if status != 200:
        f.append(_f("error", "SITEMAP_STATUS", "sitemap.xml returned HTTP %s." % status))
        return {"status": status, "kind": "unknown", "urlCount": 0, "urls": [], "findings": f}
    if "xml" not in (ctype or "").lower():
        f.append(_f("warning", "SITEMAP_CONTENT_TYPE", "sitemap content-type is %r, expected XML." % (ctype or "")[:40]))
    p = parse_sitemap(xml)
    locs = p["locs"]
    if p["kind"] == "unknown":
        f.append(_f("error", "SITEMAP_FORMAT", "Not a <urlset> or <sitemapindex> document."))
    if not locs:
        f.append(_f("error", "SITEMAP_EMPTY", "Sitemap lists no URLs."))
    if len(locs) > SITEMAP_URL_LIMIT:
        f.append(_f("error", "SITEMAP_TOO_MANY", "%d URLs exceeds the %d limit." % (len(locs), SITEMAP_URL_LIMIT)))
    dupes = len(locs) - len(set(locs))
    if dupes:
        f.append(_f("warning", "SITEMAP_DUPLICATES", "%d duplicate <loc> entries." % dupes))
    bad = [u for u in locs if urllib.parse.urlparse(u).scheme != "https" or urllib.parse.urlparse(u).hostname != "wecare.digital"]
    if bad:
        f.append(_f("error", "SITEMAP_FOREIGN_URL", "%d URL(s) are not https://wecare.digital, e.g. %s" % (len(bad), bad[0][:100])))
    if p["kind"] == "urlset" and locs and p["lastmods"] < len(locs):
        f.append(_f("info", "SITEMAP_LASTMOD", "%d of %d entries have no <lastmod>." % (len(locs) - p["lastmods"], len(locs))))
    return {"status": status, "kind": p["kind"], "urlCount": len(locs), "urls": locs, "findings": f}


def audit_canonical(html: str, page: str, status: int = 200) -> Dict[str, Any]:
    f: List[Dict[str, str]] = []
    if status != 200:
        f.append(_f("error" if status >= 400 else "warning", "PAGE_STATUS", "Page returned HTTP %s." % status))
        return {"page": page, "canonical": None, "findings": f}
    hrefs = [a.get("href", "") for a in (_attrs(t) for t in _LINK.findall(html or "")) if "canonical" in a.get("rel", "").lower().split()]
    robots = " ".join(a.get("content", "").lower() for a in (_attrs(t) for t in _META.findall(html or "")) if a.get("name", "").lower() in ("robots", "googlebot"))
    if "noindex" in robots:
        f.append(_f("warning", "NOINDEX", "Page carries a noindex robots directive."))
    if not hrefs:
        f.append(_f("error", "CANONICAL_MISSING", "No <link rel=canonical>."))
        return {"page": page, "canonical": None, "findings": f}
    if len(hrefs) > 1:
        f.append(_f("error", "CANONICAL_MULTIPLE", "%d canonical links; Google ignores all when they disagree." % len(hrefs)))
    c = hrefs[0]
    u = urllib.parse.urlparse(c)
    if not u.scheme or not u.netloc:
        f.append(_f("error", "CANONICAL_RELATIVE", "Canonical is not absolute: %s" % c[:100]))
    elif u.scheme != "https" or u.hostname != "wecare.digital":
        f.append(_f("error", "CANONICAL_HOST", "Canonical is not https://wecare.digital: %s" % c[:100]))
    elif _norm(c) != _norm(page):
        f.append(_f("warning", "CANONICAL_MISMATCH", "Canonical %s differs from the page URL." % c[:100]))
    if len(set(hrefs)) > 1:
        f.append(_f("error", "CANONICAL_CONFLICT", "Canonical links disagree."))
    return {"page": page, "canonical": c[:200], "findings": f}


def _default_fetch(url: str) -> Tuple[int, str, str]:
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    req = urllib.request.Request(url, headers={"User-Agent": "wecare-platform-hub/1.0"})
    try:
        with urllib.request.build_opener(_NoRedirect).open(req, timeout=15) as r:  # noqa: S310 - https + host allow-listed by caller
            return r.status, r.headers.get("content-type", ""), r.read(MAX_BODY).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("content-type", "") if e.headers else "", ""
    except (urllib.error.URLError, TimeoutError) as e:
        raise HubError("network error (%s)" % type(e).__name__)


def _check_url(url: Any) -> str:
    if not isinstance(url, str) or len(url) > 300:
        raise HubError("invalid url")
    u = urllib.parse.urlparse(url)
    if u.scheme != "https" or u.hostname not in HOSTS or u.username or u.password:
        raise HubError("url must be https on one of: " + ", ".join(HOSTS))
    return url


def _count(findings: List[Dict[str, str]]) -> Dict[str, int]:
    return {s: sum(1 for x in findings if x["severity"] == s) for s in ("error", "warning", "info")}


class SeoAdapter:
    def __init__(self, fetch: Optional[Fetch] = None):
        self._fetch = fetch or _default_fetch

    def _get(self, url: str) -> Tuple[int, str, str]:
        try:
            return self._fetch(_check_url(url))
        except HubError:
            raise
        except Exception as e:  # noqa: BLE001
            raise HubError("fetch failed (%s)" % type(e).__name__)

    def _sitemap_urls(self) -> Tuple[Dict[str, Any], List[str]]:
        st, ct, body = self._get(SITE + "/sitemap.xml")
        rep = audit_sitemap(st, ct, body)
        urls = list(rep["urls"])
        if rep["kind"] == "index":  # one level: follow only the first child sitemap on our host
            child = next((u for u in urls if urllib.parse.urlparse(u).hostname in HOSTS), None)
            if child:
                cst, cct, cbody = self._get(child)
                crep = audit_sitemap(cst, cct, cbody)
                urls = crep["urls"]
                rep["findings"] += crep["findings"]
        return rep, urls

    def site_audit(self, args):
        extra = set(args) - {"canonical_sample"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        n = args.get("canonical_sample", 5)
        if isinstance(n, bool) or not isinstance(n, int) or not 0 <= n <= MAX_CANONICAL_SAMPLE:
            raise HubError("canonical_sample must be an integer 0..%d" % MAX_CANONICAL_SAMPLE)
        rst, rct, rbody = self._get(SITE + "/robots.txt")
        robots = audit_robots(rst, rct, rbody)
        sm, urls = self._sitemap_urls()
        sm_public = {k: v for k, v in sm.items() if k != "urls"}
        if robots["sitemaps"] and not any(_norm(s) == _norm(SITE + "/sitemap.xml") for s in robots["sitemaps"]):
            robots["findings"].append(_f("warning", "ROBOTS_SITEMAP_MISMATCH", "robots.txt does not reference %s/sitemap.xml." % SITE))
        pages = [SITE + "/"] + [u for u in urls if _norm(u) != _norm(SITE + "/")][:n]
        canon = []
        for p in pages[: n + 1] if n else pages[:1]:
            if urllib.parse.urlparse(p).hostname not in HOSTS:
                continue
            st, _, html = self._get(p)
            canon.append(audit_canonical(html, p, st))
        allf = robots["findings"] + sm["findings"] + [x for c in canon for x in c["findings"]]
        return {"site": SITE, "robots": robots, "sitemap": sm_public, "canonical": canon, "summary": _count(allf)}

    def jsonld_sitemap(self, args):
        extra = set(args) - {"limit"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        n = args.get("limit", 10)
        if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= MAX_JSONLD_URLS:
            raise HubError("limit must be an integer 1..%d" % MAX_JSONLD_URLS)
        sm, urls = self._sitemap_urls()
        urls = [u for u in urls if urllib.parse.urlparse(u).hostname in HOSTS][:n]
        if not urls:
            raise HubError("no auditable URLs in the sitemap")

        def one(u):
            try:
                st, _, html = self._get(u)
            except HubError as e:
                return {"page": u, "blocks": 0, "types": [], "findings": [_f("error", "FETCH_FAILED", str(e))],
                        "summary": {"error": 1, "warning": 0, "info": 0}}
            if st != 200:
                return {"page": u, "blocks": 0, "types": [], "findings": [_f("error" if st >= 400 else "warning", "PAGE_STATUS", "HTTP %s" % st)],
                        "summary": {"error": int(st >= 400), "warning": int(st < 400), "info": 0}}
            return ph_schema.audit_html(html, u)
        with ThreadPoolExecutor(max_workers=5) as ex:
            pages = list(ex.map(one, urls))
        total = {s: sum(p["summary"][s] for p in pages) for s in ("error", "warning", "info")}
        return {"audited": len(pages), "sitemapUrlCount": sm["urlCount"], "pagesWithJsonLd": sum(1 for p in pages if p["blocks"]),
                "summary": total, "pages": pages}

    def tools(self):
        S, R = "schema-seo", core.READ
        return [
            ToolSpec("seo_site_audit", S, "Audit https://wecare.digital robots.txt, sitemap.xml and canonical tags (public GET, no redirects followed).",
                     R, object_schema({"canonical_sample": {"type": "integer", "minimum": 0, "maximum": MAX_CANONICAL_SAMPLE}}), self.site_audit),
            ToolSpec("seo_jsonld_audit_sitemap", S, "Validate JSON-LD on the first N (<= 25) sitemap URLs of wecare.digital.",
                     R, object_schema({"limit": {"type": "integer", "minimum": 1, "maximum": MAX_JSONLD_URLS}}), self.jsonld_sitemap),
        ]
