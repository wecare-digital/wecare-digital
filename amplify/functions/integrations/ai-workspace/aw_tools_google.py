"""Google tools for the AI Workspace registry: Maps Platform, PageSpeed Insights and BigQuery. All READ.
Registered from aw_tools.build_tools; they run through the same governed pipeline (roles, MFA, rate limits, audit, redaction).
Credentials, never printed or returned:
  * Maps Platform and PageSpeed use the restricted Google API key stored in Secrets Manager (ids below, field `api_key`). The key travels
    in the X-Goog-Api-Key header, never in a URL we log or return.
  * BigQuery uses the short-lived Workload Identity Federation token of the AI Workspace service account (aw_google). That account needs
    roles/bigquery.dataViewer + roles/bigquery.jobUser (owner action, see docs); until then Google answers 403 and the tool says so.
HTTP goes only to the fixed HTTPS hosts in HOSTS, through ph_core.Http (HTTPS only, no redirects). Error text carries the HTTP status
and Google's machine status code only, never a response body.
Merchant Center, Business Profile, Search Console URL Inspection and the Indexing API are deliberately NOT implemented: no existing
credential can call them (see docs/platform-hub). GA4, Search Console and Google Ads stay in the Google MCP (wecare-google-mcp).
"""
import re
import urllib.parse
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional
import aw_policy as p
import aw_exec as ex
import ph_core as core
R = frozenset
MAPS_SECRET = "wecare/google-maps"          # {api_key, ...}: the platform hub registry entry for Google Maps Platform
CLOUD_SECRET = "wecare/google/cloud"        # {api_key, project_id, ...}: the hub's PageSpeed credential
SECRET_IDS = frozenset({MAPS_SECRET, CLOUD_SECRET})
PROJECT_ID = "wecaredigitalbw"
HOSTS = frozenset({"maps.googleapis.com", "places.googleapis.com", "routes.googleapis.com", "weather.googleapis.com",
                   "airquality.googleapis.com", "pollen.googleapis.com", "pagespeedonline.googleapis.com", "bigquery.googleapis.com"})
BQ_MAX_BYTES = 100 * 1000 * 1000            # hard ceiling for one query (about 100 MB scanned); the argument can only lower it
BQ_MAX_ROWS = 100
BQ_MAX_QUERY_CHARS = 4000
PLACES_FIELD_MASK = ("places.id,places.displayName,places.formattedAddress,places.location,places.types,places.rating,"
                     "places.userRatingCount,places.googleMapsUri,places.businessStatus")
ROUTES_FIELD_MASK = "routes.duration,routes.staticDuration,routes.distanceMeters"
@dataclass
class GoogleContext:
    api_key: Callable[[str], str]           # secret id (must be in SECRET_IDS) -> API key
    token: Callable[[], str]                # WIF access token for the AI Workspace service account
    http: Any = None                        # ph_core.Http-compatible; None -> real transport
    def transport(self):
        return self.http if self.http is not None else core.Http()
def _num(lo, hi):
    return {"type": "number", "minimum": lo, "maximum": hi}
LAT, LNG = _num(-90, 90), _num(-180, 180)
_TEXT = {"type": "string", "minLength": 2, "maxLength": 200}
_REGION = {"type": "string", "pattern": r"[A-Z]{2}"}
SCHEMAS = {
    "google.geocode": {"type": "object", "properties": {"address": _TEXT, "region": {"type": "string", "pattern": r"[a-z]{2}"}},
                       "required": ["address"], "additionalProperties": False},
    "google.places_search": {"type": "object", "properties": {"textQuery": _TEXT, "pageSize": {"type": "integer", "minimum": 1, "maximum": 10},
                                                              "regionCode": _REGION}, "required": ["textQuery"], "additionalProperties": False},
    "google.routes_compute": {"type": "object", "properties": {
        "origin": {"type": "object", "properties": {"address": _TEXT, "latitude": LAT, "longitude": LNG}, "additionalProperties": False},
        "destination": {"type": "object", "properties": {"address": _TEXT, "latitude": LAT, "longitude": LNG}, "additionalProperties": False},
        "travelMode": {"type": "string", "enum": ["DRIVE", "WALK", "BICYCLE", "TWO_WHEELER", "TRANSIT"]}},
        "required": ["origin", "destination"], "additionalProperties": False},
    "google.weather_current": {"type": "object", "properties": {"latitude": LAT, "longitude": LNG}, "required": ["latitude", "longitude"],
                               "additionalProperties": False},
    "google.air_quality_current": {"type": "object", "properties": {"latitude": LAT, "longitude": LNG}, "required": ["latitude", "longitude"],
                                   "additionalProperties": False},
    "google.pollen_forecast": {"type": "object", "properties": {"latitude": LAT, "longitude": LNG, "days": {"type": "integer", "minimum": 1, "maximum": 5}},
                               "required": ["latitude", "longitude"], "additionalProperties": False},
    # Only the company's own origins: PageSpeed makes Google fetch the URL, so this is not a generic fetch tool.
    "google.pagespeed": {"type": "object", "properties": {
        "url": {"type": "string", "maxLength": 300, "pattern": r"https://([a-z0-9-]+\.)*wecare\.digital(/[^\s?#]*)?"},
        "strategy": {"type": "string", "enum": ["mobile", "desktop"]}}, "required": ["url"], "additionalProperties": False},
    "google.bigquery_datasets": {"type": "object", "properties": {"limit": {"type": "integer", "minimum": 1, "maximum": 50}}, "additionalProperties": False},
    "google.bigquery_query": {"type": "object", "properties": {
        "query": {"type": "string", "minLength": 6, "maxLength": BQ_MAX_QUERY_CHARS},
        "maxBytes": {"type": "integer", "minimum": 1, "maximum": BQ_MAX_BYTES},
        "maxRows": {"type": "integer", "minimum": 1, "maximum": BQ_MAX_ROWS}}, "required": ["query"], "additionalProperties": False},
}
# ---- transport helpers --------------------------------------------------------------------------
_STATUS = re.compile(r"[A-Z][A-Z_]{2,39}")
def _call(ctx: GoogleContext, api: str, method: str, url: str, headers: Dict[str, str], body: Any = None, timeout: int = 12) -> Any:
    """One call to an allow-listed Google host. Non-2xx raises HubError with the HTTP status and Google's machine status only."""
    u = urllib.parse.urlparse(url)
    if u.scheme != "https" or u.hostname not in HOSTS or u.username or u.password:
        raise core.HubError("host not allowed")
    status, data = ctx.transport().request(method, url, headers=headers, json_body=body, timeout=timeout)
    if not 200 <= status < 300 or data is None:
        err = data.get("error") if isinstance(data, dict) else None
        code = err.get("status") if isinstance(err, dict) else None
        raise core.HubError("%s HTTP %s%s" % (api, status, (" " + code) if isinstance(code, str) and _STATUS.fullmatch(code) else ""))
    return data
def _key_headers(ctx: GoogleContext, secret_id: str, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    try:
        key = ctx.api_key(secret_id)
    except LookupError as e:
        raise core.HubError("google credential unavailable: %s" % str(e)[:80])
    h = {"X-Goog-Api-Key": key}
    h.update(extra or {})
    return h
def _bearer(ctx: GoogleContext) -> Dict[str, str]:
    try:
        return {"Authorization": "Bearer " + ctx.token(), "x-goog-user-project": PROJECT_ID}
    except LookupError as e:
        raise core.HubError(str(e)[:120])
def _pick(d: Any, *path: str) -> Any:
    for k in path:
        d = d.get(k) if isinstance(d, dict) else None
    return d
def _qs(**kw: Any) -> str:
    return urllib.parse.urlencode({k: v for k, v in kw.items() if v is not None})
# ---- Maps Platform ------------------------------------------------------------------------------
def geocode(ctx, principal, a):
    key = _key_headers(ctx, MAPS_SECRET)["X-Goog-Api-Key"]   # the legacy Geocoding API rejects the header form (REQUEST_DENIED): query parameter only here
    d = _call(ctx, "geocode", "GET", "https://maps.googleapis.com/maps/api/geocode/json?" + _qs(address=a["address"], region=a.get("region"), key=key), {})
    st = d.get("status")
    if st not in ("OK", "ZERO_RESULTS"):
        raise core.HubError("geocode status %s" % (st if isinstance(st, str) and _STATUS.fullmatch(st) else "UNKNOWN"))
    return {"status": st, "results": [{"formattedAddress": r.get("formatted_address"), "placeId": r.get("place_id"), "types": r.get("types", [])[:6],
                                       "location": _pick(r, "geometry", "location"), "locationType": _pick(r, "geometry", "location_type"),
                                       "partialMatch": bool(r.get("partial_match"))} for r in (d.get("results") or [])[:5]]}
def places_search(ctx, principal, a):
    body = {"textQuery": a["textQuery"], "pageSize": a.get("pageSize", 5)}
    if a.get("regionCode"):
        body["regionCode"] = a["regionCode"]
    d = _call(ctx, "places", "POST", "https://places.googleapis.com/v1/places:searchText",
              _key_headers(ctx, MAPS_SECRET, {"X-Goog-FieldMask": PLACES_FIELD_MASK}), body)
    return {"places": [{"id": x.get("id"), "name": _pick(x, "displayName", "text"), "address": x.get("formattedAddress"), "location": x.get("location"),
                        "types": (x.get("types") or [])[:6], "rating": x.get("rating"), "ratingCount": x.get("userRatingCount"),
                        "mapsUri": x.get("googleMapsUri"), "businessStatus": x.get("businessStatus")} for x in (d.get("places") or [])[:10]]}
def _waypoint(w: Dict[str, Any]) -> Dict[str, Any]:
    if w.get("address"):
        return {"address": w["address"]}
    if "latitude" in w and "longitude" in w:
        return {"location": {"latLng": {"latitude": w["latitude"], "longitude": w["longitude"]}}}
    raise core.HubError("origin and destination need an address or latitude and longitude")
def routes_compute(ctx, principal, a):
    body = {"origin": _waypoint(a["origin"]), "destination": _waypoint(a["destination"]), "travelMode": a.get("travelMode", "DRIVE")}
    d = _call(ctx, "routes", "POST", "https://routes.googleapis.com/directions/v2:computeRoutes",
              _key_headers(ctx, MAPS_SECRET, {"X-Goog-FieldMask": ROUTES_FIELD_MASK}), body)
    return {"routes": [{"duration": r.get("duration"), "staticDuration": r.get("staticDuration"), "distanceMeters": r.get("distanceMeters")}
                       for r in (d.get("routes") or [])[:3]]}
def weather_current(ctx, principal, a):
    d = _call(ctx, "weather", "GET", "https://weather.googleapis.com/v1/currentConditions:lookup?" + _qs(**{
        "location.latitude": a["latitude"], "location.longitude": a["longitude"]}), _key_headers(ctx, MAPS_SECRET))
    return {"time": d.get("currentTime"), "isDaytime": d.get("isDaytime"), "condition": _pick(d, "weatherCondition", "description", "text"),
            "temperature": d.get("temperature"), "feelsLike": d.get("feelsLikeTemperature"), "humidityPercent": d.get("relativeHumidity"),
            "uvIndex": d.get("uvIndex"), "cloudCoverPercent": d.get("cloudCover"), "rainChancePercent": _pick(d, "precipitation", "probability", "percent"),
            "wind": {"speed": _pick(d, "wind", "speed"), "direction": _pick(d, "wind", "direction", "cardinal")}}
def air_quality_current(ctx, principal, a):
    d = _call(ctx, "airquality", "POST", "https://airquality.googleapis.com/v1/currentConditions:lookup", _key_headers(ctx, MAPS_SECRET),
              {"location": {"latitude": a["latitude"], "longitude": a["longitude"]}})
    return {"time": d.get("dateTime"), "region": d.get("regionCode"),
            "indexes": [{"code": i.get("code"), "name": i.get("displayName"), "aqi": i.get("aqi"), "category": i.get("category"),
                         "dominantPollutant": i.get("dominantPollutant")} for i in (d.get("indexes") or [])[:4]]}
def pollen_forecast(ctx, principal, a):
    d = _call(ctx, "pollen", "GET", "https://pollen.googleapis.com/v1/forecast:lookup?" + _qs(**{
        "location.latitude": a["latitude"], "location.longitude": a["longitude"], "days": a.get("days", 1)}), _key_headers(ctx, MAPS_SECRET))
    return {"region": d.get("regionCode"), "days": [{"date": x.get("date"), "pollen": [{"type": t.get("code"), "index": _pick(t, "indexInfo", "value"),
                                                                                        "category": _pick(t, "indexInfo", "category")}
                                                                                       for t in (x.get("pollenTypeInfo") or [])[:6]]}
                                                    for x in (d.get("dailyInfo") or [])[:5]]}
# ---- PageSpeed Insights -------------------------------------------------------------------------
_AUDITS = ("first-contentful-paint", "largest-contentful-paint", "cumulative-layout-shift", "total-blocking-time", "speed-index", "interactive")
def pagespeed(ctx, principal, a):
    url = "https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed?" + _qs(url=a["url"], strategy=a.get("strategy", "mobile"), category="performance")
    d = _call(ctx, "pagespeed", "GET", url, _key_headers(ctx, CLOUD_SECRET, {"Referer": "https://wecare.digital/"}), timeout=24)
    score = _pick(d, "lighthouseResult", "categories", "performance", "score")
    audits = _pick(d, "lighthouseResult", "audits") or {}
    return {"url": _pick(d, "lighthouseResult", "finalUrl"), "strategy": a.get("strategy", "mobile"),
            "performanceScore": round(score * 100) if isinstance(score, (int, float)) else None,
            "labMetrics": {k: _pick(audits, k, "displayValue") for k in _AUDITS if k in audits},
            "fieldDataCategory": _pick(d, "loadingExperience", "overall_category")}
# ---- BigQuery (read-only) -----------------------------------------------------------------------
_FORBIDDEN_SQL = re.compile(r"\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE|GRANT|REVOKE|CALL|EXECUTE|EXPORT|LOAD|BEGIN|COMMIT|ROLLBACK|"
                            r"DECLARE|SET|ASSERT|RAISE|EXTERNAL_QUERY|EXTERNAL_OBJECT_TRANSFORM|REPLACE_TABLE|UNDROP)\b", re.I)
def check_select_only(sql: str) -> str:
    """Return the query to run or raise HubError. Strips comments and string literals before looking for forbidden words, allows one
    SELECT/WITH statement with at most one trailing semicolon. BigQuery enforces the same on the server through the dry run + job IAM."""
    if not isinstance(sql, str):
        raise core.HubError("query must be text")
    stripped = re.sub(r"--[^\n]*|#[^\n]*|/\*.*?\*/", " ", sql, flags=re.S)
    bare = re.sub(r"\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*'|`[^`]*`", "''", stripped)
    bare = bare.strip()
    if bare.endswith(";"):
        bare = bare[:-1].strip()
    if ";" in bare:
        raise core.HubError("only one statement is allowed")
    if not re.match(r"(SELECT|WITH)\b", bare, re.I):
        raise core.HubError("only SELECT queries are allowed")
    m = _FORBIDDEN_SQL.search(bare)
    if m:
        raise core.HubError("%s is not allowed in a read-only query" % m.group(1).upper())
    return stripped.strip().rstrip(";").strip()
def _bq_url(path: str) -> str:
    return "https://bigquery.googleapis.com/bigquery/v2/projects/%s/%s" % (PROJECT_ID, path)
def bigquery_datasets(ctx, principal, a):
    d = _call(ctx, "bigquery", "GET", _bq_url("datasets?" + _qs(maxResults=a.get("limit", 50))), _bearer(ctx))
    return {"project": PROJECT_ID, "datasets": [{"id": _pick(x, "datasetReference", "datasetId"), "location": x.get("location")} for x in (d.get("datasets") or [])[:50]]}
def _rows(d: Dict[str, Any], limit: int) -> List[Dict[str, Any]]:
    names = [f.get("name") for f in (_pick(d, "schema", "fields") or [])]
    out = []
    for row in (d.get("rows") or [])[:limit]:
        cells = row.get("f") or []
        out.append({names[i] if i < len(names) else "col%d" % i: (c.get("v") if isinstance(c, dict) else None) for i, c in enumerate(cells)})
    return out
def bigquery_query(ctx, principal, a):
    sql = check_select_only(a["query"])
    cap = min(int(a.get("maxBytes", BQ_MAX_BYTES)), BQ_MAX_BYTES)
    rows = min(int(a.get("maxRows", BQ_MAX_ROWS)), BQ_MAX_ROWS)
    hdr = _bearer(ctx)
    base = {"query": sql, "useLegacySql": False}
    dry = _call(ctx, "bigquery", "POST", _bq_url("queries"), hdr, dict(base, dryRun=True), timeout=12)
    try:
        est = int(dry.get("totalBytesProcessed"))
    except (TypeError, ValueError):
        raise core.HubError("bigquery dry run returned no byte estimate; query refused")
    if est > cap:
        raise core.HubError("query would scan %d bytes, over the %d byte limit; narrow it (partition filter, fewer columns)" % (est, cap))
    d = _call(ctx, "bigquery", "POST", _bq_url("queries"), hdr,
              dict(base, maximumBytesBilled=str(cap), maxResults=rows, timeoutMs=10000, useQueryCache=True), timeout=15)
    return {"estimatedBytes": est, "byteLimit": cap, "jobComplete": bool(d.get("jobComplete")),
            "totalRows": d.get("totalRows"), "rows": _rows(d, rows) if d.get("jobComplete") else [],
            "truncated": bool(d.get("pageToken")) or (int(d.get("totalRows") or 0) > rows),
            "note": None if d.get("jobComplete") else "query did not finish within 10 seconds; run a smaller query"}
# ---- registry -----------------------------------------------------------------------------------
def _maps(name, desc, perm, handler, rate=10):
    return (p.ToolPolicy(name, p.READ, R({"Admin", "Operator"}), ai_exposed=True, provider="google", rate_per_minute=rate, cost_class="billed",
                         sensitivity="public", timeout_s=15, description=desc, permission=perm), SCHEMAS[name], handler)
def build(ctx: GoogleContext) -> Dict[str, ex.Tool]:
    """Tools bound to `ctx`. cost_class is "billed": ToolPolicy has no 'paid-per-call' value, 'billed' is its pay-per-use class."""
    key = "Uses the restricted Google API key from Secrets Manager (never returned). Billed per call by Google."
    tools = [
        _maps("google.geocode", "Geocode an address to coordinates (Google Geocoding API)", "Sends the address text to Google. " + key, geocode),
        _maps("google.places_search", "Search places by text (Google Places API New, limited field mask)", "Sends the query to Google. " + key, places_search),
        _maps("google.routes_compute", "Compute a route duration and distance (Google Routes API, limited field mask)", "Sends origin and destination to Google. " + key, routes_compute),
        _maps("google.weather_current", "Current weather at a coordinate (Google Weather API)", "Sends coordinates to Google. " + key, weather_current),
        _maps("google.air_quality_current", "Current air quality index at a coordinate (Google Air Quality API)", "Sends coordinates to Google. " + key, air_quality_current),
        _maps("google.pollen_forecast", "Pollen forecast at a coordinate (Google Pollen API; not available in every country)", "Sends coordinates to Google. " + key, pollen_forecast),
        (p.ToolPolicy("google.pagespeed", p.READ, R({"Admin", "Operator"}), ai_exposed=True, provider="google", rate_per_minute=6, cost_class="free",
                      sensitivity="public", timeout_s=25, description="PageSpeed Insights lab performance for a wecare.digital URL",
                      permission="Google fetches the public URL (wecare.digital only). Uses the restricted Google API key; free quota."), SCHEMAS["google.pagespeed"], pagespeed),
        (p.ToolPolicy("google.bigquery_datasets", p.READ, R({"Admin"}), requires_mfa=True, provider="google-cloud", rate_per_minute=10, sensitivity="internal",
                      description="List BigQuery datasets in project wecaredigitalbw",
                      permission="Lists dataset ids and locations through the AI Workspace service account (workload identity federation, read-only grant)."),
         SCHEMAS["google.bigquery_datasets"], bigquery_datasets),
        (p.ToolPolicy("google.bigquery_query", p.READ, R({"Admin"}), requires_mfa=True, provider="google-cloud", rate_per_minute=6, cost_class="metered",
                      sensitivity="customer", timeout_s=25, description="Run one read-only SELECT on BigQuery, refused above the byte limit",
                      permission="SELECT/WITH only. A dry run measures bytes first; queries over %d bytes are refused and the job is capped at the same limit. "
                                 "Returns at most %d rows. Not available to AI models." % (BQ_MAX_BYTES, BQ_MAX_ROWS)),
         SCHEMAS["google.bigquery_query"], bigquery_query),
    ]
    return {pol.name: ex.Tool(pol, schema, (lambda fn: lambda principal, args: fn(ctx, principal, args))(fn)) for pol, schema, fn in tools}
CATALOG = (
    {"id": "google-maps", "name": "Google Maps Platform (geocoding, places, routes, weather, air quality, pollen)", "servedBy": "ai-workspace",
     "tools": ["google.geocode", "google.places_search", "google.routes_compute", "google.weather_current", "google.air_quality_current", "google.pollen_forecast"],
     "auth": "restricted Google API key (Secrets Manager)"},
    {"id": "google-pagespeed", "name": "PageSpeed Insights", "servedBy": "ai-workspace", "tools": ["google.pagespeed"], "auth": "restricted Google API key (Secrets Manager)"},
)
BIGQUERY_ENTRY = {"id": "bigquery", "name": "BigQuery", "servedBy": "ai-workspace", "tools": ["google.bigquery_datasets", "google.bigquery_query"],
                  "auth": "AWS -> Google Workload Identity Federation (needs roles/bigquery.dataViewer + jobUser on the AI Workspace service account)"}
