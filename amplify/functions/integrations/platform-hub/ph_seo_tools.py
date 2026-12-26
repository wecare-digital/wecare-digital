"""SEO tools that need no credential: a JSON-LD generator and a sitemap / canonical / indexing audit. Both are READ.
schema_generate_jsonld  builds Organization, Product or BreadcrumbList JSON-LD from strict inputs, validates the result with
                        the same rules as schema_audit_url (ph_schema.audit_html) and returns it with a script-safe HTML
                        snippet. It makes no network call.
seo_audit_site          reads robots.txt and the sitemap(s), samples up to 20 listed URLs and checks status, redirects,
                        noindex (meta and X-Robots-Tag) and canonical. Host allow-list (wecare.digital, www.wecare.digital),
                        HTTPS only, redirects are reported and never followed, bodies are capped at 2 MB, DTD/entities in
                        XML are refused. The fetcher is injectable for tests.
"""
import json
import re
import urllib.parse
import xml.etree.ElementTree as ET
from typing import Any, Callable, Dict, List, Optional, Tuple
import ph_comms as comms
import ph_core as core
import ph_schema
from ph_core import HubError, ToolSpec, object_schema
HOSTS = ph_schema.SITE_HOSTS
MAX_BYTES = 2_000_000
MAX_SAMPLE = 20
MAX_SITEMAP_DEPTH = 1       # one level of sitemap index
MAX_CHILD_SITEMAPS = 5
AVAILABILITY = ("InStock", "OutOfStock", "PreOrder", "BackOrder", "Discontinued", "SoldOut", "LimitedAvailability", "OnlineOnly")
_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_CCY = re.compile(r"^[A-Z]{3}$")
_PRICE = re.compile(r"^[0-9]{1,9}(\.[0-9]{1,2})?$")
# ---- JSON-LD generator -------------------------------------------------------
def _text(v: Any, field: str, limit: int = 300) -> str:
    if not isinstance(v, str) or not v.strip() or len(v) > limit or _CTRL.search(v):
        raise HubError("%s must be 1..%d printable characters" % (field, limit))
    return v.strip()
def _https(v: Any, field: str) -> str:
    if not isinstance(v, str) or len(v) > 500 or _CTRL.search(v):
        raise HubError("%s must be an absolute https URL" % field)
    u = urllib.parse.urlparse(v.strip())
    if u.scheme != "https" or not u.hostname or u.username or u.password or " " in v.strip():
        raise HubError("%s must be an absolute https URL without credentials" % field)
    return v.strip()
def _urls(v: Any, field: str, limit: int) -> List[str]:
    if not isinstance(v, list) or not 1 <= len(v) <= limit:
        raise HubError("%s must be a list of 1..%d https URLs" % (field, limit))
    return [_https(x, field) for x in v]
def _organization(a: Dict[str, Any]) -> Dict[str, Any]:
    comms.reject_unknown(a, {"type", "name", "url", "logo", "same_as", "contact_points"})
    d: Dict[str, Any] = {"@type": "Organization", "name": _text(a.get("name"), "name", 120), "url": _https(a.get("url"), "url")}
    if "logo" in a:
        d["logo"] = _https(a["logo"], "logo")
    if "same_as" in a:
        d["sameAs"] = _urls(a["same_as"], "same_as", 10)
    if "contact_points" in a:
        pts = a["contact_points"]
        if not isinstance(pts, list) or not 1 <= len(pts) <= 5:
            raise HubError("contact_points must be a list of 1..5 objects")
        out = []
        for p in pts:
            if not isinstance(p, dict) or set(p) - {"contact_type", "telephone", "email"}:
                raise HubError("contact_points items allow contact_type, telephone, email")
            cp = {"@type": "ContactPoint", "contactType": _text(p.get("contact_type"), "contact_type", 60)}
            if "telephone" in p:
                if not isinstance(p["telephone"], str) or not comms.E164.match(p["telephone"]):
                    raise HubError("telephone must be E.164")
                cp["telephone"] = p["telephone"]
            if "email" in p:
                if not isinstance(p["email"], str) or not re.fullmatch(r"[^@\s<>\"']{1,64}@[A-Za-z0-9.-]{1,200}\.[A-Za-z]{2,}", p["email"]):
                    raise HubError("email is not valid")
                cp["email"] = p["email"]
            out.append(cp)
        d["contactPoint"] = out
    return d
def _product(a: Dict[str, Any]) -> Dict[str, Any]:
    comms.reject_unknown(a, {"type", "name", "description", "image", "sku", "brand", "offer"})
    d: Dict[str, Any] = {"@type": "Product", "name": _text(a.get("name"), "name", 150)}
    if "description" in a:
        d["description"] = _text(a["description"], "description", 5000)
    if "image" in a:
        d["image"] = _urls(a["image"], "image", 6)
    if "sku" in a:
        d["sku"] = _text(a["sku"], "sku", 64)
    if "brand" in a:
        d["brand"] = {"@type": "Brand", "name": _text(a["brand"], "brand", 100)}
    if "offer" in a:
        o = a["offer"]
        if not isinstance(o, dict) or set(o) - {"price", "price_currency", "availability", "url"}:
            raise HubError("offer allows price, price_currency, availability, url")
        price = o.get("price")
        price = ("%s" % price) if isinstance(price, (int, float)) and not isinstance(price, bool) else price
        if not isinstance(price, str) or not _PRICE.match(price):
            raise HubError("offer.price must be a plain non-negative number with at most 2 decimals")
        if not isinstance(o.get("price_currency"), str) or not _CCY.match(o["price_currency"]):
            raise HubError("offer.price_currency must be an ISO 4217 code")
        offer = {"@type": "Offer", "price": price, "priceCurrency": o["price_currency"]}
        if "availability" in o:
            if o["availability"] not in AVAILABILITY:
                raise HubError("offer.availability must be one of: " + ", ".join(AVAILABILITY))
            offer["availability"] = "https://schema.org/" + o["availability"]
        if "url" in o:
            offer["url"] = _https(o["url"], "offer.url")
        d["offers"] = offer
    return d
def _breadcrumbs(a: Dict[str, Any]) -> Dict[str, Any]:
    comms.reject_unknown(a, {"type", "items"})
    items = a.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= 10:
        raise HubError("items must be a list of 1..10 {name, url}")
    out = []
    for i, it in enumerate(items, 1):
        if not isinstance(it, dict) or set(it) - {"name", "url"}:
            raise HubError("items entries allow name and url")
        out.append({"@type": "ListItem", "position": i, "name": _text(it.get("name"), "items.name", 120), "item": _https(it.get("url"), "items.url")})
    return {"@type": "BreadcrumbList", "itemListElement": out}
BUILDERS = {"Organization": _organization, "Product": _product, "BreadcrumbList": _breadcrumbs}
def script_tag(data: Dict[str, Any]) -> str:
    """JSON-LD script element. `<`, `>` and `&` are \\u-escaped so no input can close the script element."""
    body = json.dumps(data, ensure_ascii=False, indent=2).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    return '<script type="application/ld+json">\n%s\n</script>' % body
def generate_jsonld(args: Dict[str, Any]) -> Dict[str, Any]:
    kind = args.get("type")
    if kind not in BUILDERS:
        raise HubError("type must be one of: " + ", ".join(BUILDERS))
    node = BUILDERS[kind](args)
    data = dict({"@context": "https://schema.org"}, **node)
    html = script_tag(data)
    audit = ph_schema.audit_html("<html><head>%s</head></html>" % html, "generated")
    errors = [f for f in audit["findings"] if f["severity"] == "error"]
    return {"valid": not errors, "type": kind, "jsonld": data, "html": html, "findings": audit["findings"], "summary": audit["summary"]}
# ---- sitemap / canonical / indexing audit -------------------------------------
Fetch = Callable[[str], Tuple[int, Dict[str, str], str]]
def _allowed(url: str) -> bool:
    u = urllib.parse.urlparse(url)
    return u.scheme == "https" and u.hostname in HOSTS and not u.username and not u.password and len(url) <= 500
def default_fetch(url: str) -> Tuple[int, Dict[str, str], str]:
    import urllib.error
    import urllib.request
    if not _allowed(url):
        raise HubError("url must be https on one of: " + ", ".join(HOSTS))
    req = urllib.request.Request(url, headers={"User-Agent": "wecare-platform-hub/1.0", "Accept": "text/html,application/xml,text/plain"})
    try:
        with core._OPENER.open(req, timeout=15) as r:  # noqa: S310 - allow-listed https, redirects refused
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read(MAX_BYTES).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in (e.headers or {}).items()}, ""
    except (urllib.error.URLError, TimeoutError) as e:
        raise HubError("fetch failed (%s)" % type(e).__name__)
def _parse_sitemap(text: str) -> Tuple[str, List[str]]:
    if re.search(r"<!DOCTYPE|<!ENTITY", text, re.I):
        raise HubError("sitemap contains a DTD or entity declaration and was refused")
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        raise HubError("sitemap is not well-formed XML")
    kind = root.tag.split("}")[-1]
    if kind not in ("urlset", "sitemapindex"):
        raise HubError("sitemap root must be urlset or sitemapindex")
    locs = [(e.text or "").strip() for e in root.iter() if e.tag.split("}")[-1] == "loc"]
    return kind, [x for x in locs if x]
_META_ROBOTS = re.compile(r"<meta[^>]+name\s*=\s*[\"']robots[\"'][^>]*>", re.I)
_CANON = re.compile(r"<link[^>]+rel\s*=\s*[\"']canonical[\"'][^>]*>", re.I)
_HREF = re.compile(r"href\s*=\s*[\"']([^\"']+)[\"']", re.I)
_CONTENT = re.compile(r"content\s*=\s*[\"']([^\"']*)[\"']", re.I)
def _norm(url: str) -> str:
    u = urllib.parse.urlparse(url)
    return "%s://%s%s" % (u.scheme, (u.hostname or "").lower(), u.path or "/")
def _f(sev: str, code: str, msg: str, url: str = "") -> Dict[str, str]:
    d = {"severity": sev, "code": code, "message": msg}
    if url:
        d["url"] = url[:200]
    return d
def audit_page(url: str, fetch: Fetch) -> Dict[str, Any]:
    status, headers, html = fetch(url)
    findings: List[Dict[str, str]] = []
    info: Dict[str, Any] = {"url": url, "status": status}
    if 300 <= status < 400:
        info["redirectsTo"] = headers.get("location", "")[:200]
        findings.append(_f("warning", "SITEMAP_URL_REDIRECTS", "Listed URL answers %d; list the final URL." % status, url))
    elif status != 200:
        findings.append(_f("error", "SITEMAP_URL_STATUS", "Listed URL answers HTTP %d." % status, url))
    else:
        robots = " ".join(m.group(0) for m in _META_ROBOTS.finditer(html)) + " " + headers.get("x-robots-tag", "")
        if "noindex" in robots.lower():
            findings.append(_f("error", "NOINDEX_IN_SITEMAP", "Page is noindex but listed in the sitemap.", url))
        tag = _CANON.search(html)
        href = _HREF.search(tag.group(0)).group(1) if tag and _HREF.search(tag.group(0)) else None
        info["canonical"] = href
        if href is None:
            findings.append(_f("warning", "CANONICAL_MISSING", "No rel=canonical link.", url))
        elif not _allowed(href):
            findings.append(_f("error", "CANONICAL_OFF_SITE", "Canonical is not an https URL on this site: %s" % href[:120], url))
        elif _norm(href) != _norm(url):
            findings.append(_f("warning", "CANONICAL_DIFFERS", "Canonical points to a different URL: %s" % href[:120], url))
    info["findings"] = findings
    return info
class SeoAuditAdapter:
    def __init__(self, fetch: Optional[Fetch] = None):
        self._fetch = fetch or default_fetch
    def generate(self, args):
        return generate_jsonld(args)
    def audit_site(self, args):
        comms.reject_unknown(args, {"host", "sample"})
        host = args.get("host", HOSTS[0])
        if host not in HOSTS:
            raise HubError("host must be one of: " + ", ".join(HOSTS))
        sample = args.get("sample", 5)
        if not isinstance(sample, int) or isinstance(sample, bool) or not 0 <= sample <= MAX_SAMPLE:
            raise HubError("sample must be 0..%d" % MAX_SAMPLE)
        base = "https://%s" % host
        findings: List[Dict[str, str]] = []
        status, _, robots = self._fetch(base + "/robots.txt")
        sitemaps = []
        if status == 200:
            sitemaps = [m.strip() for m in re.findall(r"(?im)^\s*sitemap:\s*(\S+)", robots)][:MAX_CHILD_SITEMAPS]
        else:
            findings.append(_f("warning", "ROBOTS_MISSING", "robots.txt answers HTTP %d." % status))
        if status == 200 and not sitemaps:
            findings.append(_f("warning", "ROBOTS_NO_SITEMAP", "robots.txt has no Sitemap directive; /sitemap.xml is tried."))
        todo = [s for s in sitemaps if _allowed(s)] or [base + "/sitemap.xml"]
        for s in sitemaps:
            if not _allowed(s):
                findings.append(_f("error", "SITEMAP_OFF_SITE", "robots.txt lists a sitemap outside the allow-list: %s" % s[:120]))
        urls: List[str] = []
        fetched: List[str] = []
        queue = list(todo)
        depth = 0
        while queue and len(fetched) < MAX_CHILD_SITEMAPS + 1:
            sm = queue.pop(0)
            st, _, text = self._fetch(sm)
            fetched.append(sm)
            if st != 200:
                findings.append(_f("error", "SITEMAP_STATUS", "Sitemap answers HTTP %d." % st, sm))
                continue
            kind, locs = _parse_sitemap(text)
            if kind == "sitemapindex":
                if depth >= MAX_SITEMAP_DEPTH:
                    findings.append(_f("warning", "SITEMAP_NESTED", "Nested sitemap index ignored.", sm))
                    continue
                depth += 1
                queue += [x for x in locs[:MAX_CHILD_SITEMAPS] if _allowed(x)]
            else:
                urls += locs
        dup = len(urls) - len(set(urls))
        if dup:
            findings.append(_f("warning", "SITEMAP_DUPLICATES", "%d duplicate URL entries in the sitemap(s)." % dup))
        bad = [u for u in urls if not _allowed(u)]
        for u in bad[:10]:
            findings.append(_f("error", "SITEMAP_URL_NOT_ALLOWED", "Listed URL is not https on this site.", u))
        pages = []
        for u in [u for u in dict.fromkeys(urls) if _allowed(u)][:sample]:
            res = audit_page(u, self._fetch)
            findings += res.pop("findings")
            pages.append(res)
        return {"host": host, "sitemaps": fetched, "urlCount": len(urls), "sampled": len(pages), "pages": pages, "findings": findings,
                "summary": {s: sum(1 for f in findings if f["severity"] == s) for s in ("error", "warning", "info")}}
    def tools(self):
        url = {"type": "string", "pattern": "^https://[^\\s]+$", "maxLength": 500}
        return [
            ToolSpec("schema_generate_jsonld", "schema-org", "Generate validated Organization, Product or BreadcrumbList JSON-LD from inputs (no network).", core.READ,
                     object_schema({
                         "type": {"type": "string", "enum": list(BUILDERS)}, "name": {"type": "string", "maxLength": 150}, "url": url, "logo": url,
                         "same_as": {"type": "array", "items": url, "minItems": 1, "maxItems": 10},
                         "contact_points": {"type": "array", "maxItems": 5, "items": {"type": "object", "properties": {
                             "contact_type": {"type": "string"}, "telephone": {"type": "string"}, "email": {"type": "string"}},
                             "required": ["contact_type"], "additionalProperties": False}},
                         "description": {"type": "string", "maxLength": 5000}, "image": {"type": "array", "items": url, "minItems": 1, "maxItems": 6},
                         "sku": {"type": "string", "maxLength": 64}, "brand": {"type": "string", "maxLength": 100},
                         "offer": {"type": "object", "properties": {"price": {"type": ["number", "string"]}, "price_currency": {"type": "string"},
                                                                    "availability": {"type": "string", "enum": list(AVAILABILITY)}, "url": url},
                                   "required": ["price", "price_currency"], "additionalProperties": False},
                         "items": {"type": "array", "minItems": 1, "maxItems": 10, "items": {"type": "object", "properties": {
                             "name": {"type": "string"}, "url": url}, "required": ["name", "url"], "additionalProperties": False}}},
                         ("type",)), self.generate),
            ToolSpec("seo_audit_site", "schema-org", "Audit robots.txt, the sitemap(s) and a sample of listed URLs for status, redirects, noindex and canonical (wecare.digital only, HTTPS, no redirects followed).",
                     core.READ, object_schema({"host": {"type": "string", "enum": list(HOSTS)}, "sample": {"type": "integer", "minimum": 0, "maximum": MAX_SAMPLE}}), self.audit_site),
        ]
