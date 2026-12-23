"""Schema.org JSON-LD audit: extract structured data from HTML and validate it offline.

Pure functions (no network) plus a READ tool that fetches pages from an allowlisted host. Rules are the practical
subset that Google and Bing rich results rely on: parseable JSON, an https schema.org @context, a known @type with its
required properties, absolute https URLs, unique @id values, and no duplicate singleton types per page.
"""
import json
import re
import urllib.parse
from typing import Any, Dict, List, Optional

import ph_core as core
from ph_core import HubError, ToolSpec, object_schema

SITE_HOSTS = ("wecare.digital", "www.wecare.digital")
_LD = re.compile(r"""<script[^>]+type\s*=\s*["']application/ld\+json["'][^>]*>(?P<body>.*?)</script>""", re.S | re.I)
_CTX = re.compile(r"^https?://schema\.org/?$")
_URL_FIELDS = ("url", "logo", "image", "sameAs", "item", "@id")
# type -> (required, recommended)
RULES: Dict[str, Any] = {
    "Organization": (("name", "url"), ("logo", "sameAs", "contactPoint")),
    "WebSite": (("name", "url"), ("potentialAction", "inLanguage")),
    "WebPage": (("name",), ("url", "description")),
    "Product": (("name",), ("image", "description", "offers", "brand", "sku")),
    "Offer": (("price", "priceCurrency"), ("availability", "url")),
    "BreadcrumbList": (("itemListElement",), ()),
    "ListItem": (("position",), ("name", "item")),
    "FAQPage": (("mainEntity",), ()),
    "Question": (("name", "acceptedAnswer"), ()),
    "Answer": (("text",), ()),
    "Article": (("headline",), ("author", "datePublished", "image")),
    "LocalBusiness": (("name", "address"), ("telephone", "openingHours", "geo")),
    "Service": (("name",), ("provider", "areaServed", "description")),
    "Review": (("author", "reviewRating"), ("reviewBody",)),
    "AggregateRating": (("ratingValue",), ("reviewCount", "ratingCount")),
    "ContactPoint": (("contactType",), ("telephone", "email")),
    "PostalAddress": ((), ("streetAddress", "addressLocality", "addressCountry")),
}
SINGLETONS = ("Organization", "WebSite", "BreadcrumbList", "FAQPage")


def extract_jsonld(html: str) -> List[Dict[str, Any]]:
    """Return [{'raw': str, 'data': parsed-or-None, 'error': str-or-None}] for each JSON-LD block."""
    out = []
    for m in _LD.finditer(html or ""):
        raw = m.group("body").strip()
        try:
            out.append({"raw": raw, "data": json.loads(raw), "error": None})
        except ValueError as e:
            out.append({"raw": raw, "data": None, "error": "invalid JSON: %s" % str(e)[:80]})
    return out


def _nodes(data: Any) -> List[Dict[str, Any]]:
    """Flatten @graph and nested typed objects into one list."""
    found: List[Dict[str, Any]] = []

    def walk(o):
        if isinstance(o, dict):
            if "@type" in o:
                found.append(o)
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(data)
    return found


def _types(node: Dict[str, Any]) -> List[str]:
    t = node.get("@type")
    return [t] if isinstance(t, str) else [x for x in t if isinstance(x, str)] if isinstance(t, list) else []


def _present(v: Any) -> bool:
    return v not in (None, "", [], {})


def _check_url(node, field, findings, ref):
    vals = node.get(field)
    for v in (vals if isinstance(vals, list) else [vals]):
        if isinstance(v, dict):
            v = v.get("url") or v.get("@id")
        if isinstance(v, str) and field != "@id":
            u = urllib.parse.urlparse(v)
            if not u.scheme or not u.netloc:
                findings.append(_f("error", "RELATIVE_URL", "%s.%s is not an absolute URL: %s" % (ref, field, v[:80])))
            elif u.scheme != "https":
                findings.append(_f("warning", "NON_HTTPS_URL", "%s.%s is not https: %s" % (ref, field, v[:80])))


def _f(sev: str, code: str, msg: str) -> Dict[str, str]:
    return {"severity": sev, "code": code, "message": msg}


def audit_html(html: str, page: str = "") -> Dict[str, Any]:
    blocks = extract_jsonld(html)
    findings: List[Dict[str, str]] = []
    if not blocks:
        findings.append(_f("info", "NO_JSONLD", "No JSON-LD found on this page."))
    all_nodes: List[Dict[str, Any]] = []
    for i, b in enumerate(blocks):
        if b["error"]:
            findings.append(_f("error", "INVALID_JSON", "Block %d: %s" % (i, b["error"])))
            continue
        ctxs = [b["data"].get("@context")] if isinstance(b["data"], dict) else [x.get("@context") for x in b["data"] if isinstance(x, dict)]
        if not any(isinstance(c, str) and _CTX.match(c) or (isinstance(c, dict) and _CTX.match(str(c.get("@vocab", "")))) for c in ctxs):
            findings.append(_f("error", "BAD_CONTEXT", "Block %d: @context must be https://schema.org" % i))
        all_nodes += _nodes(b["data"])
    ids: Dict[str, int] = {}
    seen_types: Dict[str, int] = {}
    for n in all_nodes:
        for t in _types(n):
            ref = t + (" " + str(n.get("name"))[:30] if n.get("name") else "")
            seen_types[t] = seen_types.get(t, 0) + 1
            req, rec = RULES.get(t, ((), ()))
            for field in req:
                if not _present(n.get(field)):
                    findings.append(_f("error", "MISSING_REQUIRED", "%s: required property '%s' is missing." % (ref, field)))
            for field in rec:
                if not _present(n.get(field)):
                    findings.append(_f("info", "MISSING_RECOMMENDED", "%s: recommended property '%s' is missing." % (ref, field)))
            for field in _URL_FIELDS:
                if field in n:
                    _check_url(n, field, findings, ref)
            if t == "Offer" and isinstance(n.get("price"), str) and not re.fullmatch(r"\d+(\.\d{1,2})?", n["price"]):
                findings.append(_f("warning", "PRICE_FORMAT", "%s: price should be a plain number, got %r." % (ref, n["price"][:20])))
            if t == "Offer" and isinstance(n.get("priceCurrency"), str) and not re.fullmatch(r"[A-Z]{3}", n["priceCurrency"]):
                findings.append(_f("error", "CURRENCY_FORMAT", "%s: priceCurrency must be an ISO 4217 code." % ref))
        nid = n.get("@id")
        if isinstance(nid, str):
            ids[nid] = ids.get(nid, 0) + 1
    for nid, c in ids.items():
        if c > 1 and not any(len([k for k in n if k != "@id"]) == 0 for n in all_nodes if n.get("@id") == nid):
            findings.append(_f("warning", "DUPLICATE_ID", "@id %s is defined %d times." % (nid[:80], c)))
    for t in SINGLETONS:
        if seen_types.get(t, 0) > 1:
            findings.append(_f("warning", "DUPLICATE_TYPE", "%s appears %d times on one page." % (t, seen_types[t])))
    return {"page": page, "blocks": len(blocks), "types": sorted(seen_types), "findings": findings,
            "summary": {s: sum(1 for f in findings if f["severity"] == s) for s in ("error", "warning", "info")}}


class SchemaAdapter:
    def __init__(self, site_fetch=None):
        self._fetch = site_fetch or self._default_fetch

    @staticmethod
    def _default_fetch(url: str) -> str:
        import urllib.request

        class _NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        req = urllib.request.Request(url, headers={"User-Agent": "wecare-platform-hub/1.0"})
        with urllib.request.build_opener(_NoRedirect).open(req, timeout=15) as r:
            return r.read(2_000_000).decode("utf-8", "replace")

    def audit_url(self, args):
        extra = set(args) - {"url"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        url = args.get("url")
        if not isinstance(url, str) or len(url) > 300:
            raise HubError("url required")
        u = urllib.parse.urlparse(url)
        if u.scheme != "https" or u.hostname not in SITE_HOSTS or u.username or u.password:
            raise HubError("url must be https on one of: " + ", ".join(SITE_HOSTS))
        try:
            html = self._fetch(url)
        except Exception as e:  # noqa: BLE001 - HTTP errors (incl. 3xx not followed) become a safe message
            raise HubError("page fetch failed (%s)" % getattr(e, "code", type(e).__name__))
        return audit_html(html, url)

    def tools(self):
        return [ToolSpec("schema_audit_url", "schema-org", "Extract and validate the JSON-LD structured data of one wecare.digital page.",
                         core.READ, object_schema({"url": {"type": "string"}}, ("url",)), self.audit_url)]
