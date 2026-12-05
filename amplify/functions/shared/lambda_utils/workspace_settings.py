"""Allowlisted staff settings, separate from retired AI and automatic replies."""
from __future__ import annotations

import hashlib
import json
import logging
import time

READ_ONLY = frozenset({"vault_whatsapp_template_journey_v1", "flow_triggers_config",
                       "customerservice_menu_config"})
EDITABLE = frozenset({"vault_delivery_timing_v1", "subscribe_messages_config"})
MAX_BYTES = 65536
LOGGER = logging.getLogger(__name__)


def _encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"), sort_keys=True)


def _validate(key, config, item_processes):
    if key in item_processes.CONFIG_KEYS:
        return item_processes.validate_draft(key, config)
    if key == "vault_delivery_timing_v1":
        if (not isinstance(config, dict) or set(config) != {"postReceiptAccessGapSeconds"}
                or type(config["postReceiptAccessGapSeconds"]) is not int
                or not 0 <= config["postReceiptAccessGapSeconds"] <= 5):
            return "Provide a post-receipt access gap of 0 through 5 seconds."
        return ""
    if key == "subscribe_messages_config":
        if not isinstance(config, dict) or set(config) != {"newCustomer", "returningCustomer"}:
            return "Both Subscribe message scenarios are required."
        limits = {"body": 1024, "flowCta": 20, "confirmation": 1024}
        for scenario in config.values():
            if not isinstance(scenario, dict) or set(scenario) != set(limits):
                return "Only the three Subscribe copy fields may be saved."
            for field, limit in limits.items():
                value = scenario[field]
                if not isinstance(value, str) or not value.strip() or len(value) > limit:
                    return "Invalid Subscribe message length or type."
        return ""
    return "Settings key is read-only."


def handle(method, params, body, auth, table, item_processes):
    """Return (status, body). Identity must come from staff HTTP middleware."""
    if (not isinstance(auth, dict) or auth.get("role") not in ("Viewer", "Operator", "Admin")
            or not isinstance(auth.get("username"), str) or not auth["username"].strip()):
        return 401, {"error": "Staff authentication required"}
    if method not in ("GET", "PUT"):
        return 405, {"error": "Method not allowed"}
    if method == "PUT" and auth["role"] not in ("Operator", "Admin"):
        return 403, {"error": "Operator access required"}
    if method == "GET":
        if not isinstance(params, dict) or set(params) != {"key"}:
            return 400, {"error": "One settings key required"}
        key = params["key"]
    else:
        if params or not isinstance(body, dict) or set(body) != {"key", "config"}:
            return 400, {"error": "Provide a settings key and config"}
        key = body["key"]
    if not isinstance(key, str) or key not in READ_ONLY | EDITABLE | item_processes.CONFIG_KEYS:
        return 404, {"error": "Settings key unavailable"}
    if method == "PUT" and key in READ_ONLY:
        return 403, {"error": "This setting is historical or read-only"}
    try:
        if method == "GET":
            item = table.get_item(Key={"id": key}, ConsistentRead=True).get("Item")
            if not item:
                return 200, {"configKey": key, "config": None}
            raw = item.get("configValue")
            if isinstance(raw, str):
                if len(raw.encode("utf-8")) > MAX_BYTES:
                    raise ValueError("oversized")
                raw = json.loads(raw)
            if not isinstance(raw, dict) or len(_encode(raw).encode("utf-8")) > MAX_BYTES:
                raise ValueError("invalid saved config")
            return 200, {"configKey": key, "config": raw}
        config = body["config"]
        error = _validate(key, config, item_processes)
        if error:
            return 400, {"error": error}
        encoded = _encode(config)
        if len(encoded.encode("utf-8")) > MAX_BYTES:
            return 400, {"error": "Settings value too large"}
        actor = hashlib.sha256(auth["username"].encode()).hexdigest()[:16]
        table.update_item(
            Key={"id": key},
            UpdateExpression="SET configValue = :value, updatedAt = :now",
            ExpressionAttributeValues={":value": encoded, ":now": int(time.time())},
        )
        LOGGER.info(json.dumps({"event": "workspace_setting_updated", "configKey": key, "actorHash": actor}))
        saved = table.get_item(Key={"id": key}, ConsistentRead=True).get("Item") or {}
        if saved.get("configValue") != encoded:
            return 409, {"error": "Settings write could not be confirmed"}
        return 200, {"success": True, "configKey": key}
    except Exception as exc:
        LOGGER.warning(json.dumps({"event": "workspace_settings_unavailable",
                                   "configKey": key, "errorType": type(exc).__name__}))
        return 503, {"error": "Settings temporarily unavailable"}
