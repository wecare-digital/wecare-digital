"""Read-only business provider tools: Plivo, Amadeus, eCourtsIndia.
Every tool is READ. Hosts are fixed HTTPS constants; no redirects (ph_core.Http). Credentials come from the
secret callables the hub passes in and never appear in an output. Nothing here sends a message, places a call,
books a flight or spends credits:
  * Plivo      account/number/call/message LIST reads only.
  * Amadeus    reference-data lookups only (airlines, airports/cities).
  * Sinch RCS  is NOT here: the provider allow-list confines Sinch transport to the RCS modules (see scripts/platform_hub_sinch.py).
  * eCourts    only the endpoints the vendor documents as free (cause-list dates, facet search). Case detail
               and search consume paid credits, so they are deliberately not exposed.
"""
import base64
import datetime
import re
import urllib.parse
from typing import Any, Dict, List, Optional

import ph_core as core
from ph_core import HubError, ToolSpec, object_schema

PLIVO_API = "https://api.plivo.com/v1/Account/"
AMADEUS_API = "https://api.amadeus.com/v1/reference-data/"
ECOURTS_API = "https://webapi.ecourtsindia.com/api/partner/"

_ID = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
_AIRLINE = re.compile(r"^[A-Z0-9]{2,3}$")
_STATE = re.compile(r"^[A-Z]{2}$")
PLIVO_PAGE = 20
PLIVO_MAX_PAGES = 5


def _only(args: Any, allowed) -> Dict[str, Any]:
    if not isinstance(args, dict):
        raise HubError("arguments must be an object")
    extra = set(args) - set(allowed)
    if extra:
        raise HubError("unexpected argument: " + sorted(extra)[0])
    return args


def _int(args, key, lo, hi, default):
    v = args.get(key, default)
    if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
        raise HubError("%s must be an integer %d..%d" % (key, lo, hi))
    return v


def _status_check(who: str, status: int, body: Any) -> Dict[str, Any]:
    if status in (401, 403):
        raise HubError("%s rejected the credentials (HTTP %s)." % (who, status))
    if status != 200 or not isinstance(body, (dict, list)):
        raise HubError("%s request failed (HTTP %s)." % (who, status))
    return body


# ---- Plivo ---------------------------------------------------------------------------------
class PlivoAdapter:
    def __init__(self, secret_fn, http: Optional[core.Http] = None, now_fn=None):
        self._secret, self.http = secret_fn, http or core.Http()
        self._now = now_fn or (lambda: datetime.datetime.now(datetime.timezone.utc))

    def _get(self, path: str, query: Dict[str, Any]) -> Dict[str, Any]:
        s = self._secret() or {}
        auth_id, token = str(s.get("auth_id") or ""), str(s.get("auth_token") or "")
        if not _ID.match(auth_id) or not token:
            raise HubError("Plivo credentials are not configured.")
        basic = base64.b64encode(("%s:%s" % (auth_id, token)).encode()).decode()
        url = "%s%s/%s" % (PLIVO_API, auth_id, path) + ("?" + urllib.parse.urlencode(query) if query else "")
        status, body = self.http.request("GET", url, headers={"Authorization": "Basic " + basic, "Accept": "application/json"})
        return _status_check("Plivo", status, body)

    def account(self, args):
        _only(args, ())
        d = self._get("", {})
        keep = ("name", "account_type", "timezone", "billing_mode", "cash_credits", "auto_recharge")
        return {k: d.get(k) for k in keep}

    def numbers(self, args):
        _only(args, ("limit",))
        d = self._get("Number/", {"limit": _int(args, "limit", 1, 20, 20)})
        keep = ("number", "type", "country", "region", "voice_enabled", "sms_enabled", "active", "monthly_rental_rate")
        rows = [{k: n.get(k) for k in keep} for n in d.get("objects", [])]
        return {"count": len(rows), "total": (d.get("meta") or {}).get("total_count"), "numbers": rows}

    def activity(self, args):
        """Counts of recent calls and messages by direction/state. Phone numbers and content are never returned."""
        _only(args, ("days",))
        days = _int(args, "days", 1, 30, 7)
        since = (self._now() - datetime.timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
        out: Dict[str, Any] = {"days": days}
        for kind, path, time_key, group in (("calls", "Call/", "end_time__gte", ("call_direction", "call_state")),
                                            ("messages", "Message/", "message_time__gte", ("message_direction", "message_state"))):
            total, by_dir, by_state, truncated = 0, {}, {}, False
            for page in range(PLIVO_MAX_PAGES):
                d = self._get(path, {"limit": PLIVO_PAGE, "offset": page * PLIVO_PAGE, time_key: since})
                for o in d.get("objects", []):
                    total += 1
                    by_dir[str(o.get(group[0]))] = by_dir.get(str(o.get(group[0])), 0) + 1
                    by_state[str(o.get(group[1]))] = by_state.get(str(o.get(group[1])), 0) + 1
                if not (d.get("meta") or {}).get("next"):
                    break
            else:
                truncated = True
            out[kind] = {"count": total, "truncated": truncated, "by_direction": by_dir, "by_state": by_state}
        return out

    def tools(self):
        return [
            ToolSpec("plivo_account", "plivo", "Plivo account name, type, timezone and credit balance (read-only).", core.READ,
                     object_schema({}), self.account),
            ToolSpec("plivo_numbers", "plivo", "Plivo numbers owned by the account and their capabilities (read-only).", core.READ,
                     object_schema({"limit": {"type": "integer", "minimum": 1, "maximum": 20}}), self.numbers),
            ToolSpec("plivo_recent_activity", "plivo",
                     "Counts of calls and messages in the last N days by direction and state, no phone numbers (read-only; capped at %d records per kind)."
                     % (PLIVO_PAGE * PLIVO_MAX_PAGES), core.READ,
                     object_schema({"days": {"type": "integer", "minimum": 1, "maximum": 30}}), self.activity),
        ]


# ---- Amadeus -------------------------------------------------------------------------------
class AmadeusAdapter:
    def __init__(self, secret_fn, http: Optional[core.Http] = None):
        self._secret, self.http = secret_fn, http or core.Http()

    def _get(self, path: str, query: Dict[str, str]) -> Dict[str, Any]:
        s = self._secret() or {}
        key = str(s.get("_raw") or s.get("api_key") or "").strip()  # the stored secret is a bare key string
        if not key:
            raise HubError("Amadeus API key is not configured.")
        status, body = self.http.request("GET", AMADEUS_API + path + "?" + urllib.parse.urlencode(query),
                                         headers={"X-API-Key": key, "Accept": "application/json"})
        return _status_check("Amadeus", status, body)

    def airlines(self, args):
        _only(args, ("codes",))
        codes = args.get("codes")
        if not isinstance(codes, list) or not 1 <= len(codes) <= 20 or not all(isinstance(c, str) and _AIRLINE.match(c) for c in codes):
            raise HubError("codes must be 1..20 IATA/ICAO airline codes (2-3 upper-case letters or digits)")
        d = self._get("airlines", {"airlineCodes": ",".join(codes)})
        return {"count": len(d.get("data", [])),
                "airlines": [{k: a.get(k) for k in ("type", "iataCode", "icaoCode", "businessName", "commonName")} for a in d.get("data", [])]}

    def places(self, args):
        _only(args, ("keyword", "sub_type", "country_code"))
        kw = args.get("keyword")
        if not isinstance(kw, str) or not 2 <= len(kw.strip()) <= 40:
            raise HubError("keyword must be 2..40 characters")
        sub = args.get("sub_type", "AIRPORT,CITY")
        if sub not in ("AIRPORT", "CITY", "AIRPORT,CITY"):
            raise HubError("sub_type must be AIRPORT, CITY or AIRPORT,CITY")
        q = {"subType": sub, "keyword": kw.strip(), "view": "LIGHT", "page[limit]": "8"}
        cc = args.get("country_code")
        if cc is not None:
            if not isinstance(cc, str) or not re.fullmatch(r"[A-Z]{2}", cc):
                raise HubError("country_code must be 2 upper-case letters")
            q["countryCode"] = cc
        d = self._get("locations", q)
        rows = []
        for p in d.get("data", []):
            addr = p.get("address") or {}
            rows.append({"subType": p.get("subType"), "iataCode": p.get("iataCode"), "name": p.get("name"),
                         "cityName": addr.get("cityName"), "countryName": addr.get("countryName")})
        return {"count": len(rows), "places": rows}

    def tools(self):
        return [
            ToolSpec("amadeus_airline_lookup", "amadeus", "Resolve IATA/ICAO airline codes to names (Amadeus reference data, read-only).",
                     core.READ, object_schema({"codes": {"type": "array", "items": {"type": "string", "maxLength": 3}, "minItems": 1,
                                                          "maxItems": 20}}, ("codes",)), self.airlines),
            ToolSpec("amadeus_place_search", "amadeus", "Airport and city typeahead by keyword (Amadeus reference data, read-only; no flight search or booking).",
                     core.READ, object_schema({"keyword": {"type": "string", "minLength": 2, "maxLength": 40},
                                               "sub_type": {"type": "string", "enum": ["AIRPORT", "CITY", "AIRPORT,CITY"]},
                                               "country_code": {"type": "string", "minLength": 2, "maxLength": 2}}, ("keyword",)), self.places),
        ]


# ---- eCourtsIndia (commercial partner API, not the government portal) ----------------------------
class EcourtsAdapter:
    def __init__(self, secret_fn, http: Optional[core.Http] = None):
        self._secret, self.http = secret_fn, http or core.Http()

    def _get(self, path: str, query: Dict[str, str]) -> Any:
        s = self._secret() or {}
        key = str(s.get("_raw") or s.get("api_key") or "").strip()
        if not key.startswith("eci_live_"):
            raise HubError("eCourtsIndia API key is not configured.")
        status, body = self.http.request("GET", ECOURTS_API + path + "?" + urllib.parse.urlencode(query),
                                         headers={"Authorization": "Bearer " + key, "Accept": "application/json"})
        return _status_check("eCourtsIndia", status, body)

    def available_dates(self, args):
        _only(args, ("state",))
        st = args.get("state")
        if not isinstance(st, str) or not _STATE.match(st):
            raise HubError("state must be a 2-letter state code such as DL")
        d = self._get("causelist/available-dates", {"state": st})
        dates = [x for x in d.get("data", []) if isinstance(x, str)]
        return {"state": st, "count": len(dates), "latest": dates[:10]}

    def facet_search(self, args):
        _only(args, ("q", "limit"))
        q = args.get("q")
        if not isinstance(q, str) or not 2 <= len(q.strip()) <= 60:
            raise HubError("q must be 2..60 characters")
        d = self._get("v2/facets/search", {"q": q.strip(), "limit": _int(args, "limit", 1, 20, 10)})
        groups = d.get("groups", [])
        return {"q": d.get("q"), "groups": groups if isinstance(groups, list) else []}

    def tools(self):
        return [
            ToolSpec("ecourts_available_dates", "ecourts", "Dates that have cause-list data for a state (eCourtsIndia partner API; free, read-only).",
                     core.READ, object_schema({"state": {"type": "string", "minLength": 2, "maxLength": 2}}, ("state",)), self.available_dates),
            ToolSpec("ecourts_facet_search", "ecourts", "Find court, state, district or act filter values by name (eCourtsIndia; free, read-only).",
                     core.READ, object_schema({"q": {"type": "string", "minLength": 2, "maxLength": 60},
                                               "limit": {"type": "integer", "minimum": 1, "maximum": 20}}, ("q",)), self.facet_search),
        ]


def all_tools(secrets_get, http: Optional[core.Http] = None) -> List[ToolSpec]:
    """secrets_get(name) -> dict or None."""
    out: List[ToolSpec] = []
    for adapter in (PlivoAdapter(lambda: secrets_get("wecare/plivo/api"), http),
                    AmadeusAdapter(lambda: secrets_get("wecare/amadeus-travel-builder"), http),
                    EcourtsAdapter(lambda: secrets_get("ecourts-india"), http)):
        out += adapter.tools()
    return out
