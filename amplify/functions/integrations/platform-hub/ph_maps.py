"""Google Maps Platform read tools: Geocoding, Places (New), Routes, Weather, Air Quality, Pollen.

The API key is read from Secrets Manager by name (`wecare/google-maps`, field api_key) through the injected `key_fn`.
It is sent only in the X-Goog-Api-Key header: never in a URL, a log line, an audit record or an error message.
Field masks are fixed in code (not caller controlled) so a caller cannot widen a request into a costlier SKU.
Every call is a read; nothing here creates or changes Google data.
"""
import re
import urllib.parse
from typing import Any, Callable, Dict, List, Optional

import ph_core as core
import ph_gapi as g
from ph_core import HubError

GEOCODE = "https://geocode.googleapis.com/v4/geocode/"
PLACES = "https://places.googleapis.com/v1/"
ROUTES = "https://routes.googleapis.com/directions/v2:computeRoutes"
WEATHER = "https://weather.googleapis.com/v1/"
AIR = "https://airquality.googleapis.com/v1/currentConditions:lookup"
POLLEN = "https://pollen.googleapis.com/v1/forecast:lookup"
PLACE_MASK = "places.id,places.displayName,places.formattedAddress,places.location,places.types"
DETAIL_MASK = "id,displayName,formattedAddress,location,types,googleMapsUri"
ROUTE_MASK = "routes.duration,routes.distanceMeters"
MODES = ("DRIVE", "WALK", "BICYCLE", "TWO_WHEELER", "TRANSIT")
HINTS = {400: "invalid request or location outside the API coverage (live: Pollen returns 400 for New Delhi, 200 for London)",
         403: "the Maps API key is not authorised for this API (enable the API or adjust key restrictions in Cloud Console)"}
_LOC = {"latitude": {"type": "number", "minimum": -90, "maximum": 90}, "longitude": {"type": "number", "minimum": -180, "maximum": 180}}


def _text(args, name, max_len=300) -> str:
    v = args.get(name)
    if not isinstance(v, str) or not v.strip() or len(v) > max_len or any(ord(c) < 32 for c in v):
        raise HubError("%s must be a non-empty string of at most %d characters" % (name, max_len))
    return v.strip()


def _latlng(args):
    return g.need_num(args, "latitude", -90, 90), g.need_num(args, "longitude", -180, 180)


def _waypoint(args, name) -> Dict[str, Any]:
    v = args.get(name)
    if not isinstance(v, dict) or not v:
        raise HubError("%s must be an object with address or latitude and longitude" % name)
    if "address" in v:
        g.reject_unknown(v, ("address",))
        return {"address": _text(v, "address")}
    g.reject_unknown(v, ("latitude", "longitude"))
    lat, lng = _latlng(v)
    return {"location": {"latLng": {"latitude": lat, "longitude": lng}}}


class MapsAdapter:
    def __init__(self, key_fn: Callable[[], str], http: Optional[core.Http] = None):
        self._key, self.http = key_fn, http or core.Http()

    def _call(self, what, method, url, body=None, mask=None):
        key = self._key()
        if not key:
            raise HubError("Google Maps API key is not configured (secret wecare/google-maps).")
        headers = {"X-Goog-Api-Key": key}
        if mask:
            headers["X-Goog-FieldMask"] = mask
        status, data = self.http.request(method, url, headers=headers, json_body=body)
        if status != 200 or data is None:
            raise g.fail(what, status, data, HINTS)
        return data

    def geocode(self, args):
        g.reject_unknown(args, ("address",))
        a = _text(args, "address")
        return self._call("Geocoding", "GET", GEOCODE + "address/" + urllib.parse.quote(a, safe=""))

    def reverse_geocode(self, args):
        g.reject_unknown(args, tuple(_LOC))
        lat, lng = _latlng(args)
        return self._call("Reverse geocoding", "GET", GEOCODE + "location/%s,%s" % (lat, lng))

    def places_search(self, args):
        g.reject_unknown(args, ("query", "max_results", "region_code"))
        body: Dict[str, Any] = {"textQuery": _text(args, "query"), "pageSize": g.need_int(args, "max_results", 1, 20, 5)}
        rc = args.get("region_code")
        if rc is not None:
            if not isinstance(rc, str) or len(rc) != 2 or not rc.isalpha():
                raise HubError("region_code must be a two-letter CLDR region code")
            body["regionCode"] = rc.upper()
        return self._call("Places search", "POST", PLACES + "places:searchText", body, PLACE_MASK)

    def place_details(self, args):
        g.reject_unknown(args, ("place_id",))
        pid = g.need_str(args, "place_id", re.compile(r"[A-Za-z0-9_\-]{10,300}"))
        return self._call("Place details", "GET", PLACES + "places/" + pid, None, DETAIL_MASK)

    def route(self, args):
        g.reject_unknown(args, ("origin", "destination", "travel_mode"))
        mode = args.get("travel_mode", "DRIVE")
        if mode not in MODES:
            raise HubError("travel_mode must be one of: " + ", ".join(MODES))
        body = {"origin": _waypoint(args, "origin"), "destination": _waypoint(args, "destination"), "travelMode": mode}
        if mode in ("DRIVE", "TWO_WHEELER"):
            body["routingPreference"] = "TRAFFIC_UNAWARE"
        return self._call("Routes", "POST", ROUTES, body, ROUTE_MASK)

    def weather_current(self, args):
        g.reject_unknown(args, tuple(_LOC))
        lat, lng = _latlng(args)
        return self._call("Weather", "GET", WEATHER + "currentConditions:lookup?location.latitude=%s&location.longitude=%s" % (lat, lng))

    def weather_forecast(self, args):
        g.reject_unknown(args, tuple(_LOC) + ("days",))
        lat, lng = _latlng(args)
        days = g.need_int(args, "days", 1, 10, 5)
        return self._call("Weather forecast", "GET", WEATHER + "forecast/days:lookup?location.latitude=%s&location.longitude=%s&days=%d" % (lat, lng, days))

    def air_quality(self, args):
        g.reject_unknown(args, tuple(_LOC))
        lat, lng = _latlng(args)
        return self._call("Air quality", "POST", AIR, {"location": {"latitude": lat, "longitude": lng}})

    def pollen(self, args):
        g.reject_unknown(args, tuple(_LOC) + ("days",))
        lat, lng = _latlng(args)
        days = g.need_int(args, "days", 1, 5, 3)
        return self._call("Pollen", "GET", POLLEN + "?location.latitude=%s&location.longitude=%s&days=%d" % (lat, lng, days))

    def tools(self) -> List[core.ToolSpec]:
        S, R, o = "google-maps", core.READ, core.object_schema
        wp = {"type": "object", "description": "{address} or {latitude, longitude}"}
        loc = tuple(_LOC)
        return [
            core.ToolSpec("maps_geocode", S, "Geocode an address to coordinates (Geocoding API).", R, o({"address": {"type": "string", "maxLength": 300}}, ("address",)), self.geocode),
            core.ToolSpec("maps_reverse_geocode", S, "Reverse geocode coordinates to addresses.", R, o(dict(_LOC), loc), self.reverse_geocode),
            core.ToolSpec("maps_places_search", S, "Text search for places (Places API New; fixed basic field mask).", R,
                          o({"query": {"type": "string", "maxLength": 300}, "max_results": {"type": "integer", "minimum": 1, "maximum": 20},
                             "region_code": {"type": "string", "minLength": 2, "maxLength": 2}}, ("query",)), self.places_search),
            core.ToolSpec("maps_place_details", S, "Details of one place by id (fixed basic field mask).", R, o({"place_id": {"type": "string"}}, ("place_id",)), self.place_details),
            core.ToolSpec("maps_compute_route", S, "Distance and duration between two points (Routes API, traffic-unaware).", R,
                          o({"origin": wp, "destination": wp, "travel_mode": {"type": "string", "enum": list(MODES)}}, ("origin", "destination")), self.route),
            core.ToolSpec("maps_weather_current", S, "Current weather conditions at coordinates (Weather API).", R, o(dict(_LOC), loc), self.weather_current),
            core.ToolSpec("maps_weather_forecast", S, "Daily weather forecast at coordinates (1-10 days).", R,
                          o(dict(_LOC, days={"type": "integer", "minimum": 1, "maximum": 10}), loc), self.weather_forecast),
            core.ToolSpec("maps_air_quality", S, "Current air quality index at coordinates (Air Quality API).", R, o(dict(_LOC), loc), self.air_quality),
            core.ToolSpec("maps_pollen_forecast", S, "Pollen forecast at coordinates (1-5 days).", R,
                          o(dict(_LOC, days={"type": "integer", "minimum": 1, "maximum": 5}), loc), self.pollen),
        ]
