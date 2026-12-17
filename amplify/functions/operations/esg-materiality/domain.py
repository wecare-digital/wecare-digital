"""Validation and calculations for the local ESG pilot."""

import base64
import binascii
import hashlib
import re
from datetime import date
from decimal import Decimal


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


ROLES = {"admin", "analyst", "reviewer", "reader"}
ADMIN_ONLY = {"facility", "factor", "framework"}
REVIEWABLE = {"activity", "metric", "supplier_submission", "topic"}
KINDS = ADMIN_ONLY | REVIEWABLE | {"evidence", "supplier", "target", "action"}
INVENTORY_METRICS = {"scope1", "scope2_location", "scope2_market", "scope3"}
FIELDS = {
    "facility": "name location",
    "supplier": "name reference",
    "evidence": "name content_base64",
    "metric": "year code value unit facility_id evidence_ids replaces",
    "supplier_submission": "year code value unit supplier_id evidence_ids replaces",
    "factor": "code version unit kg_co2e_per_unit scope method category source geography data_year quality",
    "activity": "year source_key factor_id quantity unit facility_id evidence_ids replaces",
    "topic": "year name impact_score financial_score material rationale evidence_ids metric_codes replaces",
    "target": "year name baseline goal unit facility_id",
    "action": "year name target_id due_date state",
    "framework": "code version title disclosures",
}


def invalid(message):
    raise ApiError(400, message)


def label(data, name):
    value = data.get(name)
    if not isinstance(value, str) or not value.strip() or len(value) > 240:
        invalid(f"{name} must be nonempty text of at most 240 characters")
    return value.strip()


def code(data, name):
    value = label(data, name)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}", value):
        invalid(f"{name} must be a short identifier")
    return value


def year(data):
    value = label(data, "year")
    if not re.fullmatch(r"20[0-9]{2}-[0-9]{2}", value):
        invalid("year must be an Indian financial year such as 2026-27")
    if int(value[-2:]) != (int(value[:4]) + 1) % 100:
        invalid("year must end in the next calendar year")
    return value


def decimal(data, name, nonnegative=False):
    value = data.get(name)
    if type(value) not in (str, int) or not re.fullmatch(r"-?[0-9]{1,16}(?:\.[0-9]{1,9})?", str(value)):
        invalid(f"{name} must be an integer or decimal string with up to 9 decimal places")
    result = Decimal(value)
    if nonnegative and result < 0:
        invalid(f"{name} must be nonnegative")
    return result


def decimal_text(value):
    if value == 0:
        return "0"
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def enum(data, name, allowed):
    value = label(data, name)
    if value not in allowed:
        invalid(f"invalid {name}")
    return value


def integer(data, name, low, high):
    value = data.get(name)
    if type(value) is not int or not low <= value <= high:
        invalid(f"{name} must be an integer from {low} to {high}")
    return value


def identifiers(data, name, required=False):
    values = data.get(name, [])
    if not isinstance(values, list) or len(values) > 50 or (required and not values):
        invalid(f"{name} must contain {'1 to 50' if required else 'up to 50'} identifiers")
    return list(dict.fromkeys(code({"id": x}, "id") for x in values))


def validate(kind, raw, resolve):
    unexpected = raw.keys() - set(FIELDS[kind].split())
    if unexpected:
        invalid("unexpected fields: " + ", ".join(sorted(unexpected)))
    data = {}
    blob = None
    key = None
    if "year" in FIELDS[kind].split():
        data["year"] = year(raw)
    if "facility_id" in raw:
        data["facility_id"] = resolve("facility", code(raw, "facility_id"))["id"]
    if kind in REVIEWABLE:
        data["evidence_ids"] = identifiers(raw, "evidence_ids", required=True)
        for evidence_id in data["evidence_ids"]:
            resolve("evidence", evidence_id)
    if kind in {"evidence", "facility", "supplier", "topic", "target", "action"}:
        data["name"] = label(raw, "name")

    if kind == "evidence":
        content = raw.get("content_base64")
        if not isinstance(content, str) or len(content) > 1_400_000:
            invalid("evidence must be base64 content up to 1 MiB")
        try:
            blob = base64.b64decode(content, validate=True)
        except (ValueError, binascii.Error):
            invalid("invalid base64 evidence")
        if not 0 < len(blob) <= 1_048_576:
            invalid("evidence must contain between 1 byte and 1 MiB")
        data.update(sha256=hashlib.sha256(blob).hexdigest(), size=len(blob))
    elif kind in {"facility", "supplier"}:
        optional = "location" if kind == "facility" else "reference"
        if optional in raw:
            data[optional] = label(raw, optional)
    elif kind in {"metric", "supplier_submission"}:
        data.update(code=code(raw, "code"), value=decimal_text(decimal(raw, "value")), unit=label(raw, "unit"))
        subject = data.get("facility_id", "organisation")
        if kind == "supplier_submission":
            subject = resolve("supplier", code(raw, "supplier_id"))["id"]
            data["supplier_id"] = subject
        key = (data["year"], subject, data["code"])
    elif kind == "factor":
        scope = integer(raw, "scope", 1, 3)
        methods = {1: {"activity"}, 2: {"location", "market"}, 3: {"activity", "spend", "supplier"}}
        data.update(code=code(raw, "code"), version=code(raw, "version"), unit=label(raw, "unit"),
                    kg_co2e_per_unit=decimal_text(decimal(raw, "kg_co2e_per_unit", True)),
                    scope=scope, method=enum(raw, "method", methods[scope]), source=label(raw, "source"),
                    geography=label(raw, "geography"), data_year=integer(raw, "data_year", 1990, 2100),
                    quality=enum(raw, "quality", {"demo", "tenant_reviewed"}))
        if scope == 3:
            data["category"] = integer(raw, "category", 1, 15)
        elif "category" in raw:
            invalid("category is only supported for Scope 3")
        key = (data["code"], data["version"])
    elif kind == "activity":
        factor = resolve("factor", code(raw, "factor_id"))
        details = factor["data"]
        unit = label(raw, "unit")
        if unit != details["unit"]:
            invalid("activity unit must match the factor unit")
        quantity = decimal(raw, "quantity", True)
        source_key = code(raw, "source_key")
        data.update(source_key=source_key, factor_id=factor["id"], factor=details, unit=unit,
                    quantity=decimal_text(quantity),
                    tco2e=decimal_text(quantity * Decimal(details["kg_co2e_per_unit"]) / 1000))
        key = (data["year"], data.get("facility_id", "organisation"), source_key,
               details["scope"], details.get("category"),
               details["method"] if details["scope"] == 2 else None)
    elif kind == "topic":
        scoring = {"impact_score", "financial_score", "material"}
        if scoring & raw.keys():
            if type(raw.get("material")) is not bool:
                invalid("material must be a boolean")
            data.update(impact_score=integer(raw, "impact_score", 1, 5),
                        financial_score=integer(raw, "financial_score", 1, 5), material=raw["material"])
        data.update(rationale=label(raw, "rationale"), metric_codes=identifiers(raw, "metric_codes"))
        key = (data["year"], data["name"].casefold())
    elif kind == "target":
        data.update(baseline=decimal_text(decimal(raw, "baseline")), goal=decimal_text(decimal(raw, "goal")),
                    unit=label(raw, "unit"))
    elif kind == "action":
        target = resolve("target", code(raw, "target_id"))
        if target["data"]["year"] != data["year"]:
            invalid("action and target must share a reporting year")
        due = label(raw, "due_date")
        try:
            due = date.fromisoformat(due).isoformat()
        except ValueError:
            invalid("due_date must be an ISO date")
        data.update(target_id=target["id"], due_date=due, state=enum(raw, "state", {"open", "complete"}))
    elif kind == "framework":
        data.update(code=code(raw, "code"), version=code(raw, "version"), title=label(raw, "title"))
        items = raw.get("disclosures")
        if not isinstance(items, list) or not 1 <= len(items) <= 300:
            invalid("disclosures must contain 1 to 300 definitions")
        disclosures = []
        seen = set()
        for item in items:
            required = {"code", "group", "metric_code", "unit"}
            if not isinstance(item, dict) or not required <= item.keys() <= required | {"source"}:
                invalid("each disclosure needs code, group, metric_code and unit, with optional source")
            source = enum({"source": item.get("source", "metric")}, "source", {"metric", "inventory"})
            item = {"code": code(item, "code"), "group": label(item, "group"),
                    "metric_code": code(item, "metric_code"), "unit": label(item, "unit"), "source": source}
            if source == "inventory" and (item["metric_code"] not in INVENTORY_METRICS or item["unit"] != "tCO2e"):
                invalid("inventory disclosures require a supported emissions metric in tCO2e")
            if item["code"] in seen:
                invalid("duplicate disclosure code")
            seen.add(item["code"])
            disclosures.append(item)
        data["disclosures"] = disclosures
        key = (data["code"], data["version"])
    if "replaces" in raw:
        data["replaces"] = code(raw, "replaces")
    return data, blob, key
