"""Tool definitions, strict input validation and dispatch (all read-only)."""
import json
import re

import gm_google as g

MAX_RESULT_CHARS = 100_000
_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}\Z")
_GA_DATE = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2}|today|yesterday|[0-9]{1,4}daysAgo)\Z")
_FIELD = re.compile(r"[A-Za-z][A-Za-z0-9_:]{0,79}\Z")
_CUSTOMER = re.compile(r"[0-9]{10}\Z")
_GSC_DIMS = {"date", "query", "page", "country", "device", "searchAppearance"}
_SITE = re.compile(r"(sc-domain:[A-Za-z0-9.-]{1,253}|https?://[^\s]{1,280})\Z")
_MUTATE = re.compile(r"\bmutate\w*\b", re.I)

RO = {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": True}


def _schema(props, required=()):
    return {"type": "object", "properties": props, "required": list(required),
            "additionalProperties": False}


_STR_ARR = lambda n, mx: {"type": "array", "items": {"type": "string"}, "maxItems": mx, "description": n}  # noqa: E731

TOOLS = [
    {"name": "ga4_list_properties", "title": "GA4: list properties",
     "description": "List Google Analytics 4 accounts and properties (read-only).",
     "inputSchema": _schema({}), "annotations": dict(RO)},
    {"name": "ga4_run_report", "title": "GA4: run report",
     "description": "Run a GA4 Data API report (read-only).",
     "inputSchema": _schema({
         "property_id": {"type": "string", "description": "Numeric GA4 property id"},
         "start_date": {"type": "string"}, "end_date": {"type": "string"},
         "metrics": _STR_ARR("metrics", 10), "dimensions": _STR_ARR("dimensions", 9),
         "limit": {"type": "integer", "minimum": 1, "maximum": 10000}},
         ["property_id", "start_date", "end_date", "metrics"]),
     "annotations": dict(RO)},
    {"name": "gsc_list_sites", "title": "Search Console: list sites",
     "description": "List Search Console sites (read-only).",
     "inputSchema": _schema({}), "annotations": dict(RO)},
    {"name": "gsc_search_analytics", "title": "Search Console: search analytics",
     "description": "Query Search Console search analytics (read-only).",
     "inputSchema": _schema({
         "site_url": {"type": "string"}, "start_date": {"type": "string"},
         "end_date": {"type": "string"}, "dimensions": _STR_ARR("dimensions", 6),
         "row_limit": {"type": "integer", "minimum": 1, "maximum": 25000}},
         ["site_url", "start_date", "end_date"]),
     "annotations": dict(RO)},
    {"name": "ads_list_customers", "title": "Google Ads: list accessible customers",
     "description": "List Google Ads customers accessible to the owner (read-only).",
     "inputSchema": _schema({}), "annotations": dict(RO)},
    {"name": "ads_search", "title": "Google Ads: GAQL search",
     "description": "Run a single read-only GAQL SELECT query.",
     "inputSchema": _schema({
         "customer_id": {"type": "string", "description": "10-digit customer id"},
         "query": {"type": "string", "maxLength": 4000}}, ["customer_id", "query"]),
     "annotations": dict(RO)},
]


def _require(args, allowed, required=()):
    if not isinstance(args, dict):
        raise g.ToolError("arguments must be an object")
    extra = set(args) - set(allowed)
    if extra:
        raise g.ToolError("unexpected argument: " + sorted(extra)[0])
    for r in required:
        if r not in args:
            raise g.ToolError("missing argument: " + r)


def _str_list(args, key, mx, pattern=None, allowed=None, min_len=0):
    val = args.get(key, [])
    if not isinstance(val, list) or not min_len <= len(val) <= mx:
        raise g.ToolError("%s must be a list of %d..%d items" % (key, min_len, mx))
    for v in val:
        if not isinstance(v, str) or (pattern and not pattern.match(v)) or (allowed and v not in allowed):
            raise g.ToolError("invalid value in " + key)
    return val


def _int(args, key, default, mx):
    v = args.get(key, default)
    if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= mx:
        raise g.ToolError("%s must be an integer 1..%d" % (key, mx))
    return v


def _text(args, key, pattern):
    v = args.get(key)
    if not isinstance(v, str) or not pattern.match(v):
        raise g.ToolError("invalid " + key)
    return v


def validate_ga4(args):
    _require(args, ("property_id", "start_date", "end_date", "metrics", "dimensions", "limit"),
             ("property_id", "start_date", "end_date", "metrics"))
    pid = args["property_id"]
    if isinstance(pid, str) and pid.startswith("properties/"):
        pid = pid[len("properties/"):]
    if not isinstance(pid, str) or not re.match(r"[0-9]{1,20}\Z", pid):
        raise g.ToolError("invalid property_id")
    return {"property_id": pid,
            "start_date": _text(args, "start_date", _GA_DATE), "end_date": _text(args, "end_date", _GA_DATE),
            "metrics": _str_list(args, "metrics", 10, _FIELD, min_len=1),
            "dimensions": _str_list(args, "dimensions", 9, _FIELD),
            "limit": _int(args, "limit", 1000, 10000)}


def validate_gsc(args):
    _require(args, ("site_url", "start_date", "end_date", "dimensions", "row_limit"),
             ("site_url", "start_date", "end_date"))
    return {"site_url": _text(args, "site_url", _SITE),
            "start_date": _text(args, "start_date", _DATE), "end_date": _text(args, "end_date", _DATE),
            "dimensions": _str_list(args, "dimensions", 6, allowed=_GSC_DIMS),
            "row_limit": _int(args, "row_limit", 1000, 25000)}


def validate_gaql(query):
    if not isinstance(query, str):
        raise g.ToolError("query must be a string")
    q = query.strip()
    if not q or len(q) > 4000:
        raise g.ToolError("query must be 1..4000 characters")
    if not re.match(r"select\s", q, re.I | re.ASCII):
        raise g.ToolError("query must start with SELECT")
    if ";" in q:
        raise g.ToolError("multiple statements are not allowed")
    if _MUTATE.search(q):
        raise g.ToolError("mutate operations are not allowed")
    if any(ord(ch) < 32 and ch not in "\n\r\t" for ch in q):
        raise g.ToolError("invalid characters in query")
    return q


def validate_ads(args):
    _require(args, ("customer_id", "query"), ("customer_id", "query"))
    cid = args["customer_id"]
    cid = cid.replace("-", "") if isinstance(cid, str) else cid
    if not isinstance(cid, str) or not _CUSTOMER.match(cid):
        raise g.ToolError("customer_id must be 10 digits")
    return {"customer_id": cid, "query": validate_gaql(args["query"])}


def _truncate(obj):
    text = json.dumps(obj, separators=(",", ":"), ensure_ascii=False)
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + "\n...[truncated]"
    return text


def call_tool(owner, name, args):
    """Return an MCP tool result dict. Never raises ToolError (maps to isError)."""
    args = {} if args is None else args
    try:
        if name == "ga4_list_properties":
            _require(args, ())
            out = g.ga4_list_properties(owner)
        elif name == "ga4_run_report":
            out = g.ga4_run_report(owner, validate_ga4(args))
        elif name == "gsc_list_sites":
            _require(args, ())
            out = g.gsc_list_sites(owner)
        elif name == "gsc_search_analytics":
            out = g.gsc_search_analytics(owner, validate_gsc(args))
        elif name == "ads_list_customers":
            _require(args, ())
            out = g.ads_list_customers(owner)
        elif name == "ads_search":
            out = g.ads_search(owner, validate_ads(args))
        else:
            return None
    except g.ToolError as e:
        return {"content": [{"type": "text", "text": str(e)}], "isError": True}
    except Exception:  # noqa: BLE001 - never leak internals
        g.c.log_event("tool_unexpected_error", tool=name)
        return {"content": [{"type": "text", "text": "Internal error while calling Google."}], "isError": True}
    return {"content": [{"type": "text", "text": _truncate(out)}], "isError": False}
