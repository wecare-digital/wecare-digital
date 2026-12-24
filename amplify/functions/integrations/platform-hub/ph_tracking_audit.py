"""Pure analysis of a published GTM container version (plus optional site HTML).

Finds the mistakes that silently corrupt conversion data: the same OpenAI pixel initialised twice
(site code AND a GTM tag), debug mode left on in production, several loader snippets, duplicate
Google tags, and tags that can never fire. No network, no secrets.
"""
import re
from typing import Any, Dict, List, Optional

CANONICAL_PIXEL = "SeJnm9pfoyex1LyNkDzsbM"  # the only OpenAI pixel WECARE installs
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


def _strings(obj: Any) -> List[str]:
    if isinstance(obj, str):
        return [obj]
    if isinstance(obj, dict):
        return [x for v in obj.values() for x in _strings(v)]
    if isinstance(obj, list):
        return [x for v in obj for x in _strings(v)]
    return []
def _template_pixels(tag: Dict[str, Any]):
    """OpenAI pixel installs inside a custom-template tag (cvt_*): (pixel ids, debug flag, loader present)."""
    text = "\n".join(_strings(tag.get("parameter", [])))
    ids = []
    for m in _INIT.finditer(text):
        pm = _PIXEL.search(m.group("body"))
        if pm:
            ids.append(pm.group("id"))
    if CANONICAL_PIXEL in text and CANONICAL_PIXEL not in ids:
        ids.append(CANONICAL_PIXEL)
    named = re.search(r"openai|oaiq|chatgpt", "%s %s" % (tag.get("name", ""), tag.get("type", "")), re.I)
    debug = bool(_DEBUG_TRUE.search(text))
    for p in tag.get("parameter", []) or []:
        key = str(p.get("key", ""))
        val = p.get("value")
        if named and re.fullmatch(r"pixel_?id", key, re.I) and isinstance(val, str) and val.strip():
            if val.strip() not in ids:
                ids.append(val.strip())
        if (named or ids) and key.lower() == "debug" and str(val).lower() == "true":
            debug = True
    return ids, debug, bool(_LOADER.search(text))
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
        if str(t.get("type", "")).startswith("cvt_"):  # custom-template tags can carry the pixel too
            ids, debug, loader = _template_pixels(t)
            ref = "tag %s (%s)" % (t.get("tagId"), t.get("name"))
            if loader:
                loaders.append(ref)
            for pid in ids:
                gtm_pixels.setdefault(pid, []).append(ref)
            if ids and debug:
                findings.append(_finding("error", "OPENAI_DEBUG_ENABLED",
                                         "OpenAI pixel %s runs with debug:true in custom-template tag." % ids[0], [ref]))
            continue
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
                findings.append(_finding("error", "OPENAI_DEBUG_ENABLED",
                                         "OpenAI pixel %s runs with debug:true in the published container." % pm.group("id"), [ref]))
        measures.extend(m.group("ev") for m in _MEASURE.finditer(html))

    for pid in sorted(set(gtm_pixels) | set((site or {}).get("openai_pixels", []))):
        if pid != CANONICAL_PIXEL:
            findings.append(_finding("error", "OPENAI_PIXEL_NOT_CANONICAL",
                                     "OpenAI pixel %s is installed but the only allowed pixel is %s." % (pid, CANONICAL_PIXEL),
                                     gtm_pixels.get(pid, [])))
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
            findings.append(_finding("error", "OPENAI_DEBUG_ENABLED_SITE", "Site HTML initialises the OpenAI pixel with debug:true."))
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


# ---------------------------------------------------------------------------------------------------------------------
# Consent, conversion and Google tag gateway diagnostics. Pure functions: no network, no secrets, nothing is changed.
# ---------------------------------------------------------------------------------------------------------------------
GATEWAY_PATH = "/xnsn"
_SIGNALS = ("ad_storage", "ad_user_data", "ad_personalization", "analytics_storage")
_CONSENT_DEFAULT = re.compile(r"""gtag\(\s*['"]consent['"]\s*,\s*['"]default['"]\s*,\s*\{(?P<body>[^}]*)\}""", re.S)
_CONSENT_PAIR = re.compile(r"""(?P<k>ad_storage|ad_user_data|ad_personalization|analytics_storage)\s*:\s*['"](?P<v>granted|denied)['"]""")
_LOADER_SRC = re.compile(r"""[jk]\.src\s*=\s*['"](?P<src>[^'"]+)['"]""")
_CANONICAL_GTM = re.compile(r"""https://www\.googletagmanager\.com/gtm\.js""")
_FBQ_TRACK = re.compile(r"""fbq\(\s*['"]track(?:Custom)?['"]\s*,\s*['"](?P<ev>[A-Za-z_]+)['"](?P<rest>[^;]*)""", re.S)
_UET = re.compile(r"""uetq|bat\.bing\.com|UET\(""")
# Tags that collect or send data to an ad platform. Google's own tag types honour Consent Mode on their own;
# a custom HTML tag does not, so it must carry an explicit consent check in Tag Manager.
_GOOGLE_TYPES = {"awct": "Google Ads conversion", "sp": "Google Ads remarketing", "gclidw": "Conversion Linker",
                 "googtag": "Google tag", "gaawe": "GA4 event", "gaawc": "GA4 configuration", "flc": "Floodlight counter",
                 "fls": "Floodlight sales", "awud": "Google Ads user data"}
_NATIVE_CONSENT = {"awct", "sp", "googtag", "gaawe", "gaawc", "flc", "fls", "awud"}
_CUSTOM_PIXEL = re.compile(r"""fbq\(|oaiq\(|uetq|bat\.bing\.com|snaptr\(|ttq\.|twq\(|lintrk\(""")


def _consent(tag: Dict[str, Any]) -> Dict[str, Any]:
    cs = tag.get("consentSettings") or {}
    types = [i.get("value") for i in ((cs.get("consentType") or {}).get("list") or []) if isinstance(i, dict)]
    return {"status": cs.get("consentStatus", "notSet"), "types": sorted(t for t in types if t)}


def extract_consent_signals(html: str) -> Dict[str, Any]:
    """Consent Mode defaults declared in served HTML, and whether they come before the first GTM loader."""
    html = html or ""
    m = _CONSENT_DEFAULT.search(html)
    pairs = {p.group("k"): p.group("v") for p in _CONSENT_PAIR.finditer(m.group("body"))} if m else {}
    loader = html.find("gtm.start")
    return {"default_declared": bool(m), "default": pairs,
            "default_before_loader": bool(m) and (loader == -1 or m.start() < loader)}


def analyze_consent(version: Dict[str, Any], site: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    findings: List[Dict[str, Any]] = []
    tags = [t for t in (version.get("tag", []) or []) if not t.get("paused")]
    for t in tags:
        ref = "tag %s (%s)" % (t.get("tagId"), t.get("name"))
        c = _consent(t)
        typ = t.get("type", "")
        html = _param(t, "html") if typ == "html" else ""
        custom_pixel = bool(typ == "html" and _CUSTOM_PIXEL.search(html))
        if c["status"] == "notNeeded" and (custom_pixel or typ in _GOOGLE_TYPES and typ not in ("googtag", "gaawc")):
            findings.append(_finding("error", "CONSENT_NOT_NEEDED_ON_MARKETING",
                                     "%s is marked as needing no consent but sends marketing or measurement data." % ref, [ref]))
        elif custom_pixel and c["status"] != "needed":
            findings.append(_finding("error", "CUSTOM_PIXEL_WITHOUT_CONSENT_CHECK",
                                     "%s runs a third-party pixel from a custom HTML tag with no additional consent check; "
                                     "custom HTML ignores Consent Mode on its own." % ref, [ref]))
        elif c["status"] == "needed" and not c["types"]:
            findings.append(_finding("warning", "CONSENT_REQUIRED_BUT_NO_TYPE", "%s requires consent but lists no consent type." % ref, [ref]))
        elif typ in _NATIVE_CONSENT and c["status"] == "notSet":
            findings.append(_finding("info", "GOOGLE_TAG_BUILT_IN_CONSENT",
                                     "%s relies on its built-in Consent Mode checks (consent not set explicitly)." % ref, [ref]))
    consent_init = [t for t in (version.get("trigger", []) or []) if t.get("type") == "consentInit"]
    if not consent_init:
        findings.append(_finding("info", "NO_CONSENT_INITIALIZATION_TRIGGER",
                                 "No Consent Initialization trigger in the container. Expected when Consent Mode defaults are set "
                                 "in the page before the container loads, as this site does."))
    if site is not None:
        if not site.get("default_declared"):
            findings.append(_finding("error", "SITE_CONSENT_DEFAULT_MISSING",
                                     "Served HTML does not declare gtag('consent','default',...) so tags can run before any choice."))
        else:
            missing = [s for s in _SIGNALS if s not in site.get("default", {})]
            granted = [s for s in _SIGNALS if site.get("default", {}).get(s) == "granted"]
            if missing:
                findings.append(_finding("warning", "SITE_CONSENT_DEFAULT_INCOMPLETE", "Consent default omits: " + ", ".join(missing) + "."))
            if granted:
                findings.append(_finding("error", "SITE_CONSENT_DEFAULT_GRANTED",
                                         "Consent default is 'granted' before any visitor choice for: " + ", ".join(granted) + "."))
            if not site.get("default_before_loader"):
                findings.append(_finding("error", "SITE_CONSENT_DEFAULT_AFTER_LOADER", "Consent default is declared after the container loader."))
    return findings


def _sorted_triggers(tag: Dict[str, Any]) -> str:
    return ",".join(sorted(str(x) for x in (tag.get("firingTriggerId") or [])))


def analyze_conversions(version: Dict[str, Any], site: Optional[Dict[str, List[str]]] = None) -> List[Dict[str, Any]]:
    """Duplicate and mis-wired conversion tags in the published container."""
    findings: List[Dict[str, Any]] = []
    tags = [t for t in (version.get("tag", []) or []) if not t.get("paused")]
    ads: Dict[str, List[str]] = {}
    ga4: Dict[str, List[str]] = {}
    meta_init: Dict[str, List[str]] = {}
    uet: List[str] = []
    meta_purchase: List[str] = []
    has_linker = any(t.get("type") == "gclidw" for t in tags)
    ads_tags = [t for t in tags if t.get("type") == "awct"]
    for t in tags:
        ref = "tag %s (%s)" % (t.get("tagId"), t.get("name"))
        typ = t.get("type", "")
        if typ == "awct":
            key = "%s/%s|%s" % (_param(t, "conversionId"), _param(t, "conversionLabel"), _sorted_triggers(t))
            ads.setdefault(key, []).append(ref)
        elif typ == "gaawe":
            key = "%s|%s|%s" % (_param(t, "measurementIdOverride") or _param(t, "measurementId"), _param(t, "eventName"), _sorted_triggers(t))
            ga4.setdefault(key, []).append(ref)
        elif typ == "html":
            html = _param(t, "html")
            for m in _FBQ_INIT.finditer(html):
                meta_init.setdefault(m.group("id"), []).append(ref)
            for m in _FBQ_TRACK.finditer(html):
                if m.group("ev") == "Purchase":
                    meta_purchase.append(ref)
                    if "eventID" not in m.group("rest"):
                        findings.append(_finding("warning", "META_PURCHASE_WITHOUT_EVENT_ID",
                                                 "%s sends a browser Purchase without eventID, so it cannot be de-duplicated against a server-side event." % ref, [ref]))
            if _UET.search(html):
                uet.append(ref)
    for key, refs in ads.items():
        if len(refs) > 1:
            findings.append(_finding("error", "ADS_CONVERSION_DUPLICATE",
                                     "Google Ads conversion %s fires from %d tags on the same trigger." % (key.split("|")[0], len(refs)), refs))
    for key, refs in ga4.items():
        if len(refs) > 1:
            findings.append(_finding("error", "GA4_EVENT_DUPLICATE",
                                     "GA4 event %s fires from %d tags on the same trigger." % (key.rsplit("|", 2)[1], len(refs)), refs))
    for pid, refs in meta_init.items():
        if len(refs) > 1:
            findings.append(_finding("error", "META_DUPLICATE_INIT", "Meta pixel %s is initialised in %d GTM tags." % (pid, len(refs)), refs))
    if len(uet) > 1:
        findings.append(_finding("error", "UET_DUPLICATE", "%d active tags carry Microsoft Ads UET code." % len(uet), uet))
    if not uet:
        findings.append(_finding("info", "UET_NOT_CONFIGURED", "No Microsoft Ads UET tag in the published container (acceptable when UET is not used)."))
    if ads_tags and not has_linker:
        findings.append(_finding("warning", "CONVERSION_LINKER_MISSING",
                                 "Google Ads conversion tags exist but there is no Conversion Linker tag.", [("tag %s" % t.get("tagId")) for t in ads_tags]))
    if ads_tags and not any(re.search(r"enhanced", p.get("key", ""), re.I) and str(p.get("value", "")).lower() == "true"
                            for t in ads_tags for p in (t.get("parameter") or [])):
        findings.append(_finding("info", "ENHANCED_CONVERSIONS_NOT_ENABLED_IN_TAG",
                                 "No Google Ads conversion tag enables enhanced conversions in its tag settings. "
                                 "They may still be configured in the Google Ads account or a Google tag setting."))
    if site:
        both = sorted(set(site.get("meta_pixels", [])) & set(meta_init))
        for pid in both:
            findings.append(_finding("error", "META_SITE_AND_GTM_BOTH",
                                     "Meta pixel %s is initialised in the served site HTML and in GTM." % pid, meta_init[pid]))
    findings.extend(f for f in analyze_version(version, site)
                    if f["code"] in ("OPENAI_DUPLICATE_INIT", "OPENAI_SITE_AND_GTM_BOTH", "OPENAI_DUPLICATE_LOADER", "GOOGLE_TAG_DUPLICATE"))
    return findings


def analyze_gateway_html(html: str, container_id: str, path: str = GATEWAY_PATH) -> Dict[str, Any]:
    """What the served page says about how GTM is loaded: one loader, through the gateway path, one fallback."""
    html = html or ""
    srcs = [m.group("src") for m in _LOADER_SRC.finditer(html)]
    gateway_src = [s for s in srcs if s.startswith(path + "/?id=") or s.startswith(path + "?id=") or s.startswith(path + "/gtm.js")]
    canonical_src = [s for s in srcs if s.startswith("https://www.googletagmanager.com/gtm.js")]
    loader_scripts = html.count("gtm.start")
    out = {"loader_snippets": loader_scripts, "gateway_loader": bool(gateway_src), "gateway_src": gateway_src[:1],
           "canonical_fallback": bool(canonical_src) and bool(gateway_src),
           "canonical_primary": bool(canonical_src) and not gateway_src,
           "container_referenced": container_id in html, "consent_before_loader": extract_consent_signals(html)["default_before_loader"],
           "exact_path_loader": bool(re.search(re.escape(path) + r"(?:/)?\?id=", html))}
    findings: List[Dict[str, Any]] = []
    if loader_scripts != 1 and loader_scripts:
        findings.append(_finding("error", "GTM_LOADER_COUNT", "%d GTM loader snippets in the page; expected exactly 1." % loader_scripts))
    if not gateway_src:
        findings.append(_finding("warning", "GATEWAY_NOT_IN_LOADER", "The page loader does not use %s; gtm.js comes from googletagmanager.com." % path))
    if not out["container_referenced"]:
        findings.append(_finding("error", "GTM_CONTAINER_NOT_SERVED", "Container %s is not referenced by the page." % container_id))
    out["findings"] = findings
    return out


def evaluate_probe(name: str, status: int, content_type: str, body: str) -> Dict[str, Any]:
    """Pass/fail for one fixed gateway probe. The body is never echoed beyond a short excerpt."""
    ctype = (content_type or "").lower()
    if name == "geo_health":
        ok = status == 200 and body.strip() == "ok"
    elif name in ("loader_slash", "loader_exact"):
        ok = status == 200 and "javascript" in ctype and "google_tag_manager" in body
    else:
        ok = False
    return {"check": name, "ok": ok, "status": status, "contentType": ctype.split(";")[0],
            "bytes": len(body), "excerpt": body[:40] if name == "geo_health" else ""}
