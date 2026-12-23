"""Pure analysis of a published GTM container version (plus optional site HTML).

Finds the mistakes that silently corrupt conversion data: the same OpenAI pixel initialised twice
(site code AND a GTM tag), debug mode left on in production, several loader snippets, duplicate
Google tags, and tags that can never fire. No network, no secrets.
"""
import re
from typing import Any, Dict, List, Optional

_INIT = re.compile(r"""oaiq\(\s*["']init["']\s*,\s*\{(?P<body>[^}]*)\}""", re.S)
_PIXEL = re.compile(r"""pixelId\s*:\s*["'](?P<id>[A-Za-z0-9_-]+)["']""")
_DEBUG_TRUE = re.compile(r"""debug\s*:\s*true""")
_LOADER = re.compile(r"""oaiq\.min\.js|w\.oaiq\s*=\s*q""")
_MEASURE = re.compile(r"""oaiq\(\s*["']measure["']\s*,\s*["'](?P<ev>[a-z_]+)["']""")
_GTM_ID = re.compile(r"""GTM-[A-Z0-9]{4,10}""")
_FBQ_INIT = re.compile(r"""fbq\(\s*['"]init['"]\s*,\s*['"](?P<id>\d{6,20})['"]""")


def _param(tag: Dict[str, Any], key: str) -> str:
    for p in tag.get("parameter", []) or []:
        if p.get("key") == key:
            return str(p.get("value", ""))
    return ""


def extract_site_signals(html: str) -> Dict[str, List[str]]:
    """Pixel and container IDs present in served site HTML (inline scripts included)."""
    pixels = []
    for m in _INIT.finditer(html or ""):
        pm = _PIXEL.search(m.group("body"))
        if pm:
            pixels.append(pm.group("id"))
    return {"openai_pixels": sorted(set(pixels)),
            "gtm_containers": sorted(set(_GTM_ID.findall(html or ""))),
            "meta_pixels": sorted({m.group("id") for m in _FBQ_INIT.finditer(html or "")}),
            "openai_debug_on_site": ["true"] if any(_DEBUG_TRUE.search(m.group("body"))
                                                    for m in _INIT.finditer(html or "")) else []}


def _finding(sev: str, code: str, msg: str, refs: Optional[List[str]] = None) -> Dict[str, Any]:
    return {"severity": sev, "code": code, "message": msg, "refs": refs or []}


def analyze_version(version: Dict[str, Any], site: Optional[Dict[str, List[str]]] = None) -> List[Dict[str, Any]]:
    tags = version.get("tag", []) or []
    findings: List[Dict[str, Any]] = []
    active = [t for t in tags if not t.get("paused")]
    gtm_pixels: Dict[str, List[str]] = {}
    loaders: List[str] = []
    measures: List[str] = []
    for t in active:
        if t.get("type") != "html":
            continue
        html = _param(t, "html")
        ref = "tag %s (%s)" % (t.get("tagId"), t.get("name"))
        if _LOADER.search(html):
            loaders.append(ref)
        for m in _INIT.finditer(html):
            body = m.group("body")
            pm = _PIXEL.search(body)
            if not pm:
                continue
            gtm_pixels.setdefault(pm.group("id"), []).append(ref)
            if _DEBUG_TRUE.search(body):
                findings.append(_finding("warning", "OPENAI_DEBUG_ENABLED",
                                         "OpenAI pixel %s runs with debug:true in the published container." % pm.group("id"), [ref]))
        measures.extend(m.group("ev") for m in _MEASURE.finditer(html))

    if len(loaders) > 1:
        findings.append(_finding("warning", "OPENAI_DUPLICATE_LOADER",
                                 "%d active tags carry the OpenAI loader; only the first runs but each init still fires." % len(loaders), loaders))
    for pid, refs in gtm_pixels.items():
        if len(refs) > 1:
            findings.append(_finding("error", "OPENAI_DUPLICATE_INIT",
                                     "OpenAI pixel %s is initialised in %d GTM tags; events will double count." % (pid, len(refs)), refs))
    if site:
        both = sorted(set(site.get("openai_pixels", [])) & set(gtm_pixels))
        for pid in both:
            findings.append(_finding("error", "OPENAI_SITE_AND_GTM_BOTH",
                                     "OpenAI pixel %s is initialised in the site HTML and in GTM; remove one loader." % pid, gtm_pixels[pid]))
        if site.get("openai_debug_on_site"):
            findings.append(_finding("warning", "OPENAI_DEBUG_ENABLED_SITE", "Site HTML initialises the OpenAI pixel with debug:true."))
        served = site.get("gtm_containers", [])
        if served and version.get("container", {}).get("publicId") and version["container"]["publicId"] not in served:
            findings.append(_finding("warning", "GTM_CONTAINER_NOT_SERVED",
                                     "Site HTML does not reference container %s." % version["container"]["publicId"]))
    if gtm_pixels and not any(e in ("order_created", "purchase") for e in measures):
        findings.append(_finding("info", "OPENAI_NO_PURCHASE_EVENT_IN_GTM",
                                 "No GTM tag sends an OpenAI order_created event. If purchases are measured elsewhere (site code or server CAPI) this is expected."))

    seen: Dict[str, List[str]] = {}
    for t in active:
        if t.get("type") == "googtag":
            seen.setdefault(_param(t, "tagId"), []).append("tag %s" % t.get("tagId"))
    for tid, refs in seen.items():
        if tid and len(refs) > 1:
            findings.append(_finding("error", "GOOGLE_TAG_DUPLICATE", "Google tag %s is configured %d times." % (tid, len(refs)), refs))
    for t in active:
        if not t.get("firingTriggerId"):
            findings.append(_finding("warning", "TAG_NEVER_FIRES", "Tag %s (%s) has no firing trigger." % (t.get("tagId"), t.get("name")),
                                     ["tag %s" % t.get("tagId")]))
    paused = [t for t in tags if t.get("paused")]
    if paused:
        findings.append(_finding("info", "PAUSED_TAGS", "%d paused tag(s)." % len(paused), ["tag %s (%s)" % (t.get("tagId"), t.get("name")) for t in paused]))
    return findings
