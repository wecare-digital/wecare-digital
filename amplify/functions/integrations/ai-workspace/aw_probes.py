"""Live provider probes: one real, minimal inference call per provider, recorded as evidence.
A probe record is {"ok": bool, "at": <unix seconds of the call>, "detail": <sanitised text>, "model": <id>, "latencyMs": <int>,
"inputTokens": <int>, "outputTokens": <int>} stored under the provider id in SystemConfig `ai.providerProbes`. Nothing here
invents a result: the record is written only after the adapter returned or raised, `at` is the wall clock at the call, and a
failure is stored as a failure. Cost is bounded: a fixed 7-word prompt, at most PROBE_MAX_TOKENS output tokens, one call
per probe, only a model already on the provider's allow-list, and a minimum interval between probes of one provider.
Probes call the adapters directly so a provider can be verified BEFORE it is enabled; they never bypass the gateway for
chat traffic.
"""
import json
import time
from typing import Any, Callable, Dict, List, Optional
import aw_models as models
PROBE_KEY = "ai.providerProbes"
PROBE_PROMPT = [{"role": "user", "content": "Reply with the single word OK."}]
PROBE_MAX_TOKENS = 256   # reasoning models spend output tokens on thinking first; 256 keeps a probe under $0.003 on every priced model
MIN_INTERVAL_SECONDS = 60          # per provider: an administrator cannot loop a paid call
SCHEDULED_REFRESH_AFTER = 20 * 3600   # re-probe a healthy provider before the 24 h freshness window closes
SCHEDULED_RETRY_AFTER = 3600       # a failing provider is retried at most hourly
MAX_DETAIL = 200
class ProbeError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status
def pick_model(cfg: "models.Config", provider: str, requested: Any = None) -> str:
    allowed = cfg.allow.get(provider, [])
    if provider not in models.SUPPORTED:
        raise ProbeError("provider_unsupported", "provider is not supported", 400)
    if requested is not None:
        if requested not in allowed:
            raise ProbeError("model_not_allowed", "model is not on the allow-list for this provider", 403)
        return requested
    if not allowed:
        raise ProbeError("no_model", "no model is on the allow-list for this provider; add one to ai.models first", 409)
    return allowed[0]
def _clean(text: str) -> str:
    return "".join(ch if ch.isprintable() else " " for ch in str(text))[:MAX_DETAIL]
def run_probe(provider: str, model: str, adapter: Callable, now: Callable[[], float] = time.time,
              mono: Callable[[], float] = time.monotonic, reason: Optional[Callable[[], Any]] = None) -> Dict[str, Any]:
    """Make the call and return the evidence record. `reason()` may return a sanitised {stage,http,code} for a failure the
    adapter cannot describe (the Google token step)."""
    at, started = int(now()), mono()
    try:
        text, tin, tout = adapter(model, None, PROBE_PROMPT, PROBE_MAX_TOKENS)
        ms = int((mono() - started) * 1000)
        if not isinstance(text, str) or not text.strip():
            return {"ok": False, "at": at, "model": model, "latencyMs": ms, "detail": "provider returned no text"}
        return {"ok": True, "at": at, "model": model, "latencyMs": ms, "inputTokens": int(tin), "outputTokens": int(tout),
                "detail": "inference ok (%d in, %d out tokens)" % (int(tin), int(tout))}
    except models.GatewayError as e:
        detail = "%s (HTTP %d)" % (e.code, e.status)
    except Exception as e:  # noqa: BLE001 - type only
        detail = "unexpected %s" % type(e).__name__
    extra = reason() if reason else None
    if isinstance(extra, dict) and extra.get("stage"):
        detail += "; stage=%s" % extra["stage"] + ("; upstream HTTP %s" % extra["http"] if extra.get("http") else "") + \
                  ("; %s" % extra["code"] if extra.get("code") else "")
    return {"ok": False, "at": at, "model": model, "latencyMs": int((mono() - started) * 1000), "detail": _clean(detail)}
def record(table: Any, provider: str, result: Dict[str, Any], attempts: int = 4) -> None:
    """Merge one provider's record into ai.providerProbes with optimistic concurrency (a concurrent probe of another provider
    is never overwritten). Raises RuntimeError when the row cannot be written; the caller reports that, not success."""
    for _ in range(attempts):
        item = table.get_item(Key={"id": PROBE_KEY}, ConsistentRead=True).get("Item")
        try:
            current = json.loads(item["value"]) if item and "value" in item else {}
        except ValueError:
            raise RuntimeError("ai.providerProbes is not valid JSON")
        if not isinstance(current, dict):
            raise RuntimeError("ai.providerProbes is not an object")
        merged = json.dumps({**current, provider: result}, separators=(",", ":"), sort_keys=True)
        try:
            if item:
                table.update_item(Key={"id": PROBE_KEY}, UpdateExpression="SET #v = :n", ConditionExpression="#v = :o",
                                  ExpressionAttributeNames={"#v": "value"}, ExpressionAttributeValues={":n": merged, ":o": item["value"]})
            else:
                table.put_item(Item={"id": PROBE_KEY, "value": merged}, ConditionExpression="attribute_not_exists(id)")
            return
        except Exception as e:  # noqa: BLE001
            if getattr(e, "response", {}).get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise RuntimeError("probe store write failed (%s)" % type(e).__name__)
    raise RuntimeError("probe store busy")
def due(provider: str, probes: Dict[str, Any], now: int) -> bool:
    """Scheduled refresh rule: never probed, healthy but older than SCHEDULED_REFRESH_AFTER, or failing and older than the retry gap."""
    p = probes.get(provider)
    if not isinstance(p, dict) or not isinstance(p.get("at"), int):
        return True
    return now - p["at"] >= (SCHEDULED_REFRESH_AFTER if p.get("ok") else SCHEDULED_RETRY_AFTER)
def too_soon(provider: str, probes: Dict[str, Any], now: int) -> bool:
    p = probes.get(provider)
    return isinstance(p, dict) and isinstance(p.get("at"), int) and now - p["at"] < MIN_INTERVAL_SECONDS
def scheduled_providers(cfg: Any) -> List[str]:
    """Providers an administrator opted in to scheduled probing (`ai.probes.scheduled`). Empty by default: no scheduled spend."""
    lst = cfg.get("scheduled") if isinstance(cfg, dict) else None
    return [p for p in lst if p in models.SUPPORTED] if isinstance(lst, list) else []
