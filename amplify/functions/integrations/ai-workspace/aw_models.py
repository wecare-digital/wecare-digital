"""Provider-neutral chat gateway for the AI Workspace: Bedrock, OpenAI, Anthropic.

One entry point (`Gateway.chat`) for every provider so the same controls apply everywhere:
  1. strict request validation (roles, sizes, token ceiling)
  2. model allow-list per provider, from configuration (no model names are hard-coded here)
  3. data-class boundary: a provider must be approved for the request's data class
  4. redaction of credentials, cards, phones and emails before text leaves the platform
  5. priced budget check before the call (unpriced model or missing limit refuses)
  6. the provider call through an adapter
  7. a usage row (counts and cost only; prompts and completions are never stored or logged)

Network is limited to two fixed HTTPS hosts. Bedrock uses the Lambda role. API keys are read from Secrets
Manager inside this process and never returned. Vertex AI and Gemini are not implemented: they need a
Workload Identity Federation probe that has not been proven from the Lambda role yet, and the gateway says so.
"""
import json
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional

import aw_budget as budget
import aw_safety as safety

MAX_MESSAGES = 40
MAX_CHARS = 60_000
MAX_OUTPUT_TOKENS = 4096
ROLES = ("user", "assistant")
DATA_CLASSES = ("public", "internal", "customer", "legal")
HOSTS = {"openai": "https://api.openai.com/v1/chat/completions",
         "anthropic": "https://api.anthropic.com/v1/messages"}
SUPPORTED = ("bedrock", "openai", "anthropic")
HTTP_TIMEOUT = 25


class GatewayError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


@dataclass
class Result:
    text: str
    input_tokens: int
    output_tokens: int
    cost_micro_usd: int
    provider: str
    model: str
    warnings: List[str] = field(default_factory=list)


def validate_request(messages: Any, max_tokens: Any, data_class: Any) -> None:
    if data_class not in DATA_CLASSES:
        raise GatewayError("bad_data_class", "dataClass must be one of: " + ", ".join(DATA_CLASSES))
    if not isinstance(max_tokens, int) or isinstance(max_tokens, bool) or not 1 <= max_tokens <= MAX_OUTPUT_TOKENS:
        raise GatewayError("bad_max_tokens", "maxTokens must be an integer from 1 to %d" % MAX_OUTPUT_TOKENS)
    if not isinstance(messages, list) or not 1 <= len(messages) <= MAX_MESSAGES:
        raise GatewayError("bad_messages", "messages must be a list of 1 to %d items" % MAX_MESSAGES)
    total = 0
    for i, m in enumerate(messages):
        if not isinstance(m, dict) or set(m) != {"role", "content"} or m["role"] not in ROLES \
                or not isinstance(m["content"], str) or not m["content"].strip():
            raise GatewayError("bad_messages", "message %d must be {role: user|assistant, content: non-empty text}" % i)
        total += len(m["content"])
    if messages[0]["role"] != "user" or messages[-1]["role"] != "user":
        raise GatewayError("bad_messages", "conversation must start and end with a user message")
    if total > MAX_CHARS:
        raise GatewayError("too_large", "conversation exceeds %d characters" % MAX_CHARS, 413)


def estimate_input_tokens(messages: List[Dict[str, str]]) -> int:
    """Deliberately high (1 token per 3 characters) so the pre-call budget check errs towards refusing."""
    return sum((len(m["content"]) + 2) // 3 + 4 for m in messages) + 1


# ---- adapters: (model, system, messages, max_tokens) -> (text, in_tokens, out_tokens) ----------------------
def bedrock_adapter(client_factory: Callable[[], Any]):
    def call(model, system, messages, max_tokens):
        kwargs = {"modelId": model,
                  "messages": [{"role": m["role"], "content": [{"text": m["content"]}]} for m in messages],
                  "inferenceConfig": {"maxTokens": max_tokens}}
        if system:
            kwargs["system"] = [{"text": system}]
        r = client_factory().converse(**kwargs)
        if r.get("stopReason") == "guardrail_intervened":
            raise GatewayError("blocked", "the provider blocked this request", 422)
        text = "".join(c.get("text", "") for c in r["output"]["message"]["content"]).strip()
        u = r["usage"]
        return text, int(u["inputTokens"]), int(u["outputTokens"])
    return call


def _http_post(url: str, headers: Dict[str, str], body: Dict[str, Any]) -> Dict[str, Any]:
    if url not in HOSTS.values():
        raise GatewayError("host_not_allowed", "provider host is not allow-listed", 500)
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as resp:  # noqa: S310 (fixed https hosts only)
            return json.loads(resp.read(2_000_000))
    except urllib.error.HTTPError as e:  # status only: the body can echo request content
        raise GatewayError("provider_error", "provider returned HTTP %d" % e.code, 502 if e.code >= 500 else 400)
    except Exception as e:  # noqa: BLE001
        raise GatewayError("provider_unreachable", "provider call failed (%s)" % type(e).__name__, 502)


def openai_adapter(get_key: Callable[[], str], post: Callable = _http_post):
    def call(model, system, messages, max_tokens):
        msgs = ([{"role": "system", "content": system}] if system else []) + list(messages)
        r = post(HOSTS["openai"], {"Authorization": "Bearer " + get_key(), "Content-Type": "application/json"},
                 {"model": model, "messages": msgs, "max_completion_tokens": max_tokens})
        choice = r["choices"][0]
        if choice.get("finish_reason") == "content_filter":
            raise GatewayError("blocked", "the provider blocked this request", 422)
        u = r["usage"]
        return (choice["message"].get("content") or "").strip(), int(u["prompt_tokens"]), int(u["completion_tokens"])
    return call


def anthropic_adapter(get_key: Callable[[], str], post: Callable = _http_post):
    def call(model, system, messages, max_tokens):
        body = {"model": model, "max_tokens": max_tokens, "messages": list(messages)}
        if system:
            body["system"] = system
        r = post(HOSTS["anthropic"], {"x-api-key": get_key(), "anthropic-version": "2023-06-01",
                                      "Content-Type": "application/json"}, body)
        text = "".join(b.get("text", "") for b in r["content"] if b.get("type") == "text").strip()
        u = r["usage"]
        return text, int(u["input_tokens"]), int(u["output_tokens"])
    return call


@dataclass
class Config:
    """All values come from SystemConfig. allow: {provider: [model ids]}. data_classes: {provider: [classes]}.
    prices: {model: {inPerMTok, outPerMTok}} in micro-USD. daily_limit_micro: None refuses every call."""
    allow: Dict[str, List[str]]
    data_classes: Dict[str, List[str]]
    prices: Dict[str, Dict[str, int]]
    daily_limit_micro: Optional[int]
    enabled: Dict[str, bool]


class Gateway:
    def __init__(self, adapters: Dict[str, Callable], config: Callable[[], Config],
                 spent_today_micro: Callable[[], int], record_usage: Callable[[Dict[str, Any]], None]):
        self.adapters, self.config, self.spent, self.record = adapters, config, spent_today_micro, record_usage

    def chat(self, actor: str, provider: str, model: str, messages: Any, max_tokens: Any = 1024,
             data_class: Any = "internal", system: Optional[str] = None) -> Result:
        if provider not in SUPPORTED:
            raise GatewayError("provider_unsupported",
                               "provider %r is not available through this gateway" % provider, 501 if provider in ("vertex", "gemini") else 400)
        validate_request(messages, max_tokens, data_class)
        if system is not None and (not isinstance(system, str) or len(system) > 4000):
            raise GatewayError("bad_system", "system prompt must be text up to 4000 characters")
        cfg = self.config()
        if not cfg.enabled.get(provider):
            raise GatewayError("provider_disabled", "provider is disabled by policy", 403)
        if model not in cfg.allow.get(provider, []):
            raise GatewayError("model_not_allowed", "model is not on the allow-list for this provider", 403)
        if data_class not in cfg.data_classes.get(provider, []):
            raise GatewayError("data_class_blocked", "provider is not approved for %s data" % data_class, 403)
        adapter = self.adapters.get(provider)
        if adapter is None:
            raise GatewayError("provider_unconfigured", "no adapter is configured for this provider", 503)
        clean = [{"role": m["role"], "content": safety.redact_text(m["content"])} for m in messages]
        warnings = sorted({s for m in clean if m["role"] == "user" for s in safety.injection_signals(m["content"])})
        try:
            worst = budget.estimate_micro_usd(cfg.prices, model, estimate_input_tokens(clean), max_tokens)
            budget.check_budget(self.spent(), worst, cfg.daily_limit_micro)
        except budget.BudgetError as e:
            raise GatewayError("budget", str(e), 429)
        text, tin, tout = adapter(model, safety.redact_text(system) if system else None, clean, max_tokens)
        cost = budget.estimate_micro_usd(cfg.prices, model, tin, tout)
        self.record({"actor": actor, "provider": provider, "model": model, "dataClass": data_class,
                     "inputTokens": tin, "outputTokens": tout, "costMicroUsd": cost})
        if not text:
            raise GatewayError("empty", "the provider returned no text", 502)
        return Result(safety.redact_text(text), tin, tout, cost, provider, model, warnings)
