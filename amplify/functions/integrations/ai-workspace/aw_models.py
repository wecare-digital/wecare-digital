"""Provider-neutral chat gateway for the AI Workspace: Bedrock, OpenAI, Anthropic.

One entry point (`Gateway.chat`) for every provider so the same controls apply everywhere:
  1. strict request validation (roles, sizes, token ceiling)
  2. model allow-list per provider, from configuration (no model names are hard-coded here)
  3. data-class boundary: a provider must be approved for the request's data class
  4. redaction of credentials, cards, phones and emails before text leaves the platform
  5. priced budget check before the call (unpriced model or missing limit refuses)
  6. the provider call through an adapter
  7. a usage row (counts and cost only; prompts and completions are never stored or logged)

Network is limited to two fixed HTTPS hosts plus the regional Vertex AI host. Bedrock uses the Lambda role. API
keys are read from Secrets Manager inside this process and never returned. Vertex AI and Gemini share one
adapter (the Vertex generateContent endpoint, Workload Identity Federation token supplied by the caller). They are
DISABLED until the provider is enabled in configuration AND a successful live probe is recorded (`verified`):
nothing here proves that the federation works from the Lambda role, so the gateway refuses until someone has.
"""
import contextlib
import json
import re
import time
import unicodedata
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
SUPPORTED = ("bedrock", "openai", "anthropic", "vertex", "gemini")
REQUIRES_VERIFICATION = ("vertex", "gemini")   # refused until a live probe has succeeded
_VERTEX_HOST = re.compile(r"https://(?:[a-z0-9-]{3,30}-)?aiplatform\.googleapis\.com/v1/projects/[a-z][a-z0-9-]{4,60}/locations/[a-z0-9-]{3,30}/publishers/google/models/[A-Za-z0-9._-]{1,80}:generateContent")
_GEMINI_HOST = re.compile(r"https://generativelanguage\.googleapis\.com/v1beta/models/[A-Za-z0-9._-]{1,80}:generateContent")
_PROJECT = re.compile(r"[a-z][a-z0-9-]{4,60}")
_LOCATION = re.compile(r"[a-z0-9-]{3,30}")
_MODEL_ID = re.compile(r"[A-Za-z0-9._-]{1,80}")
HTTP_TIMEOUT = 25
STREAM_DEADLINE = 270          # seconds a single streamed turn may run (the Lambda timeout is 300)
MAX_STREAM_BYTES = 4_000_000
# Ordered least to most sensitive. The effective class of a call is the higher of what the caller asks for
# and the floor that the authorization context sets (for example "customer" on a customer record page).
_ORDER = {c: i for i, c in enumerate(DATA_CLASSES)}
_ZERO_WIDTH = re.compile("[\u200b-\u200f\u2060\ufeff\u00ad]")
_EXTRA = (
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}"), "[redacted-key]"),
    (re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}"), "[redacted-key]"),
    (re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]*"), "[redacted-jwt]"),
    (re.compile(r"(?i)\b(password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*\S+"), r"\1=[redacted]"),
    (re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b"), "[redacted-pan]"),
)


def scrub(text: str) -> str:
    """Normalise (so zero-width or look-alike characters cannot split a key) then redact."""
    text = _ZERO_WIDTH.sub("", unicodedata.normalize("NFKC", text))
    for rx, rep_ in _EXTRA:
        text = rx.sub(rep_, text)
    return safety.redact_text(text)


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
    stopped: bool = False        # the caller stopped a stream early; token counts are then estimates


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
    return sum((len(m["content"].encode("utf-8")) + 2) // 3 + 4 for m in messages) + 1


# ---- adapters: (model, system, messages, max_tokens) -> (text, in_tokens, out_tokens) ----------------------
def bedrock_adapter(client_factory: Callable[[], Any]):
    def call(model, system, messages, max_tokens):
        kwargs = {"modelId": model,
                  "messages": [{"role": m["role"], "content": [{"text": m["content"]}]} for m in messages],
                  "inferenceConfig": {"maxTokens": max_tokens}}
        if system:
            kwargs["system"] = [{"text": system}]
        try:
            r = client_factory().converse(**kwargs)
        except GatewayError:
            raise
        except Exception as e:  # noqa: BLE001 - type only: ClientError text carries ARNs and account ids
            name = getattr(getattr(e, "response", None), "get", lambda *_: None)("Error", {})
            c = name.get("Code", "") if isinstance(name, dict) else ""
            raise _map_failure(c or type(e).__name__)
        if r.get("stopReason") in ("guardrail_intervened", "content_filtered"):
            raise GatewayError("blocked", "the provider blocked this request", 422)
        try:
            text = "".join(c.get("text", "") for c in r["output"]["message"]["content"]).strip()
            u = r["usage"]
            return text, int(u["inputTokens"]), int(u["outputTokens"])
        except (KeyError, TypeError, ValueError):
            raise GatewayError("bad_provider_response", "provider response was malformed", 502)
    return call


def _map_failure(code: str) -> "GatewayError":
    c = code.lower()
    if "throttl" in c or "toomanyrequests" in c or c == "429":
        return GatewayError("provider_rate_limited", "provider is rate limiting; retry later", 503)
    if "accessdenied" in c or "unauthorized" in c or "credential" in c or c in ("401", "403"):
        return GatewayError("provider_auth", "provider rejected the platform credential or role", 502)
    if "notfound" in c or "validation" in c or c == "404":
        return GatewayError("model_unavailable", "provider does not serve this model or request", 502)
    return GatewayError("provider_error", "provider call failed", 502)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):  # never forward Authorization or x-api-key to another URL
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def _http_post(url: str, headers: Dict[str, str], body: Dict[str, Any]) -> Dict[str, Any]:
    if url not in HOSTS.values() and not _VERTEX_HOST.fullmatch(url) and not _GEMINI_HOST.fullmatch(url):
        raise GatewayError("host_not_allowed", "provider host is not allow-listed", 500)
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers, method="POST")
    try:
        with _OPENER.open(req, timeout=HTTP_TIMEOUT) as resp:  # fixed https hosts only, redirects refused
            return json.loads(resp.read(2_000_000))
    except urllib.error.HTTPError as e:  # status only: the body can echo request content
        raise _map_failure(str(e.code))
    except GatewayError:
        raise
    except Exception as e:  # noqa: BLE001
        raise GatewayError("provider_unreachable", "provider call failed (%s)" % type(e).__name__, 502)


def _key(get_key: Callable[[], str]) -> str:
    try:
        k = get_key()
    except Exception as e:  # noqa: BLE001 - never surface secret ids or ARNs
        # LookupError text is written by this codebase (never a secret value); any other exception shows its type only
        detail = scrub(str(e))[:160] if isinstance(e, LookupError) and str(e) else type(e).__name__
        raise GatewayError("provider_unconfigured", "provider credential is unavailable (%s)" % detail, 503)
    if not isinstance(k, str) or not k:
        raise GatewayError("provider_unconfigured", "provider credential is empty", 503)
    return k


def openai_adapter(get_key: Callable[[], str], post: Callable = _http_post):
    def call(model, system, messages, max_tokens):
        msgs = ([{"role": "system", "content": system}] if system else []) + list(messages)
        r = post(HOSTS["openai"], {"Authorization": "Bearer " + _key(get_key), "Content-Type": "application/json"},
                 {"model": model, "messages": msgs, "max_completion_tokens": max_tokens})
        try:
            choice = r["choices"][0]
            if choice.get("finish_reason") == "content_filter":
                raise GatewayError("blocked", "the provider blocked this request", 422)
            u = r["usage"]
            return (choice["message"].get("content") or "").strip(), int(u["prompt_tokens"]), int(u["completion_tokens"])
        except (KeyError, IndexError, TypeError, ValueError):
            raise GatewayError("bad_provider_response", "provider response was malformed", 502)
    return call


def anthropic_adapter(get_key: Callable[[], str], post: Callable = _http_post):
    def call(model, system, messages, max_tokens):
        body = {"model": model, "max_tokens": max_tokens, "messages": list(messages)}
        if system:
            body["system"] = system
        r = post(HOSTS["anthropic"], {"x-api-key": _key(get_key), "anthropic-version": "2023-06-01",
                                      "Content-Type": "application/json"}, body)
        try:
            text = "".join(b.get("text", "") for b in r["content"] if b.get("type") == "text").strip()
            u = r["usage"]
            return text, int(u["input_tokens"]), int(u["output_tokens"])
        except (KeyError, TypeError, ValueError):
            raise GatewayError("bad_provider_response", "provider response was malformed", 502)
    return call


def _gemini_body(system, messages, max_tokens):
    body = {"contents": [{"role": "user" if m["role"] == "user" else "model", "parts": [{"text": m["content"]}]} for m in messages],
            "generationConfig": {"maxOutputTokens": max_tokens}}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    return body
def _gemini_reply(r):
    """generateContent response -> (text, input_tokens, output_tokens); shared by Vertex AI and the Gemini Developer API."""
    try:
        cand = r["candidates"][0]
        if cand.get("finishReason") in ("SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "RECITATION") or r.get("promptFeedback", {}).get("blockReason"):
            raise GatewayError("blocked", "the provider blocked this request", 422)
        text = "".join(p.get("text", "") for p in cand.get("content", {}).get("parts", [])).strip()
        u = r["usageMetadata"]
        return text, int(u["promptTokenCount"]), int(u.get("candidatesTokenCount", 0))
    except (KeyError, IndexError, TypeError, ValueError, AttributeError):
        raise GatewayError("bad_provider_response", "provider response was malformed", 502)
def vertex_adapter(get_token: Callable[[], str], project: str, location: str, post: Callable = _http_post):
    """Gemini models served through Vertex AI. get_token returns a short-lived Google access token obtained by
    Workload Identity Federation; this adapter never creates or stores credentials."""
    def call(model, system, messages, max_tokens):
        if not (_PROJECT.fullmatch(project or "") and _LOCATION.fullmatch(location or "") and _MODEL_ID.fullmatch(model or "")):
            raise GatewayError("provider_unconfigured", "Google project, location or model id is invalid", 503)
        host = "aiplatform.googleapis.com" if location == "global" else "%s-aiplatform.googleapis.com" % location  # global has no region prefix
        url = ("https://%s/v1/projects/%s/locations/%s/publishers/google/models/%s:generateContent"
               % (host, project, location, model))
        body = {"contents": [{"role": "user" if m["role"] == "user" else "model", "parts": [{"text": m["content"]}]} for m in messages],
                "generationConfig": {"maxOutputTokens": max_tokens}}
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        r = post(url, {"Authorization": "Bearer " + _key(get_token), "Content-Type": "application/json"}, body)
        try:
            cand = r["candidates"][0]
            if cand.get("finishReason") in ("SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "RECITATION") or r.get("promptFeedback", {}).get("blockReason"):
                raise GatewayError("blocked", "the provider blocked this request", 422)
            text = "".join(p.get("text", "") for p in cand.get("content", {}).get("parts", [])).strip()
            u = r["usageMetadata"]
            # thoughtsTokenCount (Gemini thinking) is billed at the output rate, so it counts as output here
            return text, int(u["promptTokenCount"]), int(u.get("candidatesTokenCount", 0)) + int(u.get("thoughtsTokenCount", 0))
        except (KeyError, IndexError, TypeError, ValueError, AttributeError):
            raise GatewayError("bad_provider_response", "provider response was malformed", 502)
    return call
# ---- streaming adapters: (model, system, messages, max_tokens, on_delta) -> (in_tokens|None, out_tokens|None) ----
# on_delta(text) -> False asks the adapter to stop reading and close the connection. Usage is None when the provider
# had not reported it yet (an early stop); the gateway then bills a conservative estimate.
def _stream_deadline_check(started: float, clock: Callable[[], float] = time.monotonic) -> None:
    if clock() - started > STREAM_DEADLINE:
        raise GatewayError("provider_timeout", "provider stream exceeded the time limit", 504)
def _http_stream(url: str, headers: Dict[str, str], body: Dict[str, Any]):
    """POST and yield decoded response lines (server-sent events). Same host allow-list and no-redirect rule as
    _http_post. Closing the generator closes the connection. Total size and elapsed time are bounded."""
    if url not in HOSTS.values() and not _VERTEX_HOST.fullmatch(url) and not _GEMINI_HOST.fullmatch(url):
        raise GatewayError("host_not_allowed", "provider host is not allow-listed", 500)
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers, method="POST")
    started, total = time.monotonic(), 0
    try:
        with _OPENER.open(req, timeout=HTTP_TIMEOUT) as resp:
            for raw in resp:
                total += len(raw)
                if total > MAX_STREAM_BYTES:
                    raise GatewayError("too_large", "provider stream exceeded the size limit", 502)
                _stream_deadline_check(started)
                yield raw.decode("utf-8", "replace").rstrip("\r\n")
    except urllib.error.HTTPError as e:  # status only: the body can echo request content
        raise _map_failure(str(e.code))
    except GatewayError:
        raise
    except Exception as e:  # noqa: BLE001
        raise GatewayError("provider_unreachable", "provider call failed (%s)" % type(e).__name__, 502)
@contextlib.contextmanager
def _closing(it):
    try:
        yield it
    finally:
        close = getattr(it, "close", None)
        if close:
            close()
def _sse_events(lines):
    """(event, parsed JSON) pairs from server-sent-event lines; '[DONE]' ends the stream."""
    event = None
    for line in lines:
        if line.startswith("event:"):
            event = line[6:].strip()
        elif line.startswith("data:"):
            data = line[5:].strip()
            if data == "[DONE]":
                return
            try:
                yield event, json.loads(data)
            except ValueError:
                raise GatewayError("bad_provider_response", "provider stream was malformed", 502)
            event = None
def bedrock_stream_adapter(client_factory: Callable[[], Any]):
    def call(model, system, messages, max_tokens, on_delta):
        kwargs = {"modelId": model,
                  "messages": [{"role": m["role"], "content": [{"text": m["content"]}]} for m in messages],
                  "inferenceConfig": {"maxTokens": max_tokens}}
        if system:
            kwargs["system"] = [{"text": system}]
        tin = tout = None
        started = time.monotonic()
        stream = None
        try:
            stream = client_factory().converse_stream(**kwargs)["stream"]
            for ev in stream:
                _stream_deadline_check(started)
                if "contentBlockDelta" in ev:
                    t = (ev["contentBlockDelta"].get("delta") or {}).get("text")
                    if t and on_delta(t) is False:
                        return tin, tout
                elif "messageStop" in ev:
                    if ev["messageStop"].get("stopReason") in ("guardrail_intervened", "content_filtered"):
                        raise GatewayError("blocked", "the provider blocked this request", 422)
                elif "metadata" in ev:
                    u = ev["metadata"].get("usage") or {}
                    tin, tout = int(u["inputTokens"]), int(u["outputTokens"])
        except GatewayError:
            raise
        except (KeyError, TypeError, ValueError):
            raise GatewayError("bad_provider_response", "provider response was malformed", 502)
        except Exception as e:  # noqa: BLE001 - type only: ClientError text carries ARNs and account ids
            name = getattr(getattr(e, "response", None), "get", lambda *_: None)("Error", {})
            c = name.get("Code", "") if isinstance(name, dict) else ""
            raise _map_failure(c or type(e).__name__)
        finally:
            with contextlib.suppress(Exception):
                if stream is not None:
                    stream.close()
        return tin, tout
    return call
def openai_stream_adapter(get_key: Callable[[], str], stream_post: Callable = _http_stream):
    def call(model, system, messages, max_tokens, on_delta):
        msgs = ([{"role": "system", "content": system}] if system else []) + list(messages)
        lines = stream_post(HOSTS["openai"], {"Authorization": "Bearer " + _key(get_key), "Content-Type": "application/json"},
                            {"model": model, "messages": msgs, "max_completion_tokens": max_tokens, "stream": True,
                             "stream_options": {"include_usage": True}})
        tin = tout = None
        with _closing(lines):
            for _ev, obj in _sse_events(lines):
                try:
                    if obj.get("usage"):
                        tin, tout = int(obj["usage"]["prompt_tokens"]), int(obj["usage"]["completion_tokens"])
                    for ch in obj.get("choices") or []:
                        if ch.get("finish_reason") == "content_filter":
                            raise GatewayError("blocked", "the provider blocked this request", 422)
                        t = (ch.get("delta") or {}).get("content")
                        if t and on_delta(t) is False:
                            return tin, tout
                except (KeyError, TypeError, ValueError, AttributeError):
                    raise GatewayError("bad_provider_response", "provider response was malformed", 502)
        return tin, tout
    return call
def anthropic_stream_adapter(get_key: Callable[[], str], stream_post: Callable = _http_stream):
    def call(model, system, messages, max_tokens, on_delta):
        body = {"model": model, "max_tokens": max_tokens, "messages": list(messages), "stream": True}
        if system:
            body["system"] = system
        lines = stream_post(HOSTS["anthropic"], {"x-api-key": _key(get_key), "anthropic-version": "2023-06-01",
                                                 "Content-Type": "application/json"}, body)
        tin = tout = None
        with _closing(lines):
            for ev, obj in _sse_events(lines):
                try:
                    kind = obj.get("type") or ev
                    if kind == "message_start":
                        tin = int(obj["message"]["usage"]["input_tokens"])
                    elif kind == "content_block_delta":
                        d = obj.get("delta") or {}
                        if d.get("type") == "text_delta" and d.get("text") and on_delta(d["text"]) is False:
                            return tin, tout
                    elif kind == "message_delta":
                        tout = int((obj.get("usage") or {})["output_tokens"])
                        if (obj.get("delta") or {}).get("stop_reason") == "refusal":
                            raise GatewayError("blocked", "the provider blocked this request", 422)
                    elif kind == "error":
                        raise GatewayError("provider_error", "provider call failed", 502)
                    elif kind == "message_stop":
                        break
                except (KeyError, TypeError, ValueError, AttributeError):
                    raise GatewayError("bad_provider_response", "provider response was malformed", 502)
        return tin, tout
    return call
def whole_reply_as_stream(adapter: Callable):
    """Providers without a streaming adapter (Vertex/Gemini) deliver their whole reply as one delta."""
    def call(model, system, messages, max_tokens, on_delta):
        text, tin, tout = adapter(model, system, messages, max_tokens)
        if text:
            on_delta(text)
        return tin, tout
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
    verified: Optional[Dict[str, bool]] = None   # live-probe evidence per provider; needed for REQUIRES_VERIFICATION


class Gateway:
    """ledger.reserve(actor, estimate_micro, limit_micro) must be ATOMIC (one conditional DynamoDB update on a
    per-day counter, plus a per-actor counter) and raise budget.BudgetError when either limit would be exceeded.
    It returns a reservation id. ledger.settle(reservation_id, row) replaces the reservation with the actual
    cost, or keeps the full estimate when row["failed"] is true (the provider may have billed)."""

    def __init__(self, adapters: Dict[str, Callable], config: Callable[[], Config], ledger: Any,
                 stream_adapters: Optional[Dict[str, Callable]] = None):
        self.adapters, self.config, self.ledger = adapters, config, ledger
        self.stream_adapters = stream_adapters or {}
    def precheck(self, provider: str, model: str, data_class: Any = "internal", context_class: str = "internal") -> None:
        """The policy checks of a call (provider, enablement, model and data-class allow-lists, adapter) without reserving
        budget, so an asynchronous start can refuse a request that could never run. The worker repeats every check."""
        if provider not in SUPPORTED:
            raise GatewayError("provider_unsupported", "provider %r is not available through this gateway" % provider, 400)
        if data_class not in DATA_CLASSES or context_class not in _ORDER:
            raise GatewayError("bad_data_class", "dataClass must be one of: " + ", ".join(DATA_CLASSES))
        effective = max(data_class, context_class, key=_ORDER.__getitem__)
        cfg = self.config()
        if not cfg.enabled.get(provider):
            raise GatewayError("provider_disabled", "provider is disabled by policy", 403)
        if provider in REQUIRES_VERIFICATION and not (cfg.verified or {}).get(provider):
            raise GatewayError("provider_unverified", "provider has no successful live probe yet; it stays disabled", 403)
        if model not in cfg.allow.get(provider, []):
            raise GatewayError("model_not_allowed", "model is not on the allow-list for this provider", 403)
        if effective not in cfg.data_classes.get(provider, []):
            raise GatewayError("data_class_blocked", "provider is not approved for %s data" % effective, 403)
        if self.adapters.get(provider) is None:
            raise GatewayError("provider_unconfigured", "no adapter is configured for this provider", 503)
        if cfg.daily_limit_micro is None:
            raise GatewayError("budget_exhausted", "no daily AI spending limit configured; set one before enabling AI calls", 403)
    def _begin(self, actor, provider, model, messages, max_tokens, data_class, system, context_class):
        """Every check and the budget reservation, shared by chat() and chat_stream(). Returns the call context."""
        if provider not in SUPPORTED:
            raise GatewayError("provider_unsupported",
                               "provider %r is not available through this gateway" % provider, 400)
        validate_request(messages, max_tokens, data_class)
        if context_class not in _ORDER:
            raise GatewayError("bad_data_class", "context class is invalid", 500)
        if system is not None and (not isinstance(system, str) or len(system) > 4000):
            raise GatewayError("bad_system", "system prompt must be text up to 4000 characters")
        effective = max(data_class, context_class, key=_ORDER.__getitem__)
        cfg = self.config()
        if not cfg.enabled.get(provider):
            raise GatewayError("provider_disabled", "provider is disabled by policy", 403)
        if provider in REQUIRES_VERIFICATION and not (cfg.verified or {}).get(provider):
            raise GatewayError("provider_unverified", "provider has no successful live probe yet; it stays disabled", 403)
        if model not in cfg.allow.get(provider, []):
            raise GatewayError("model_not_allowed", "model is not on the allow-list for this provider", 403)
        if effective not in cfg.data_classes.get(provider, []):
            raise GatewayError("data_class_blocked", "provider is not approved for %s data" % effective, 403)
        if self.adapters.get(provider) is None:
            raise GatewayError("provider_unconfigured", "no adapter is configured for this provider", 503)
        clean = [{"role": m["role"], "content": scrub(m["content"])} for m in messages]
        clean_system = scrub(system) if system else None
        warnings = sorted({s for m in clean for s in safety.injection_signals(m["content"])})
        try:
            sys_tokens = (len(clean_system.encode("utf-8")) + 2) // 3 if clean_system else 0
            in_est = estimate_input_tokens(clean) + sys_tokens
            worst = budget.estimate_micro_usd(cfg.prices, model, in_est, max_tokens)
            rid = self.ledger.reserve(actor, worst, cfg.daily_limit_micro)
        except budget.BudgetError as e:
            raise GatewayError("budget_exhausted", str(e), 403)
        row = {"actor": actor, "provider": provider, "model": model, "dataClass": effective, "failed": True,
               "inputTokens": 0, "outputTokens": 0, "costMicroUsd": worst}
        return cfg, clean, clean_system, warnings, rid, row, in_est
    def _settle(self, rid, row):
        try:
            self.ledger.settle(rid, row)  # failures keep the full estimate: it may have been billed
        except Exception as e:  # noqa: BLE001 - a ledger write failure must not discard a paid completion
            # The day's counter keeps the worst-case reservation. Structured, content-free event so a metric filter can alarm.
            print(json.dumps({"event": "ai_ledger_settle_failed", "errorType": type(e).__name__,
                              "provider": str(row.get("provider", ""))[:40], "model": str(row.get("model", ""))[:80],
                              "providerCallFailed": bool(row.get("failed")),
                              "costMicroUsd": row.get("costMicroUsd") if isinstance(row.get("costMicroUsd"), int) else None}))
    def chat(self, actor: str, provider: str, model: str, messages: Any, max_tokens: Any = 1024,
             data_class: Any = "internal", system: Optional[str] = None, context_class: str = "internal") -> Result:
        """context_class is the floor set by the server-side authorization context (never by request input).
        The call is judged at the more sensitive of data_class and context_class."""
        cfg, clean, clean_system, warnings, rid, row, _in_est = self._begin(
            actor, provider, model, messages, max_tokens, data_class, system, context_class)
        try:
            text, tin, tout = self.adapters[provider](model, clean_system, clean, max_tokens)
            row.update(failed=False, inputTokens=tin, outputTokens=tout,
                       costMicroUsd=budget.estimate_micro_usd(cfg.prices, model, tin, tout))
        finally:
            self._settle(rid, row)
        if not text:
            raise GatewayError("empty", "the provider returned no text", 502)
        return Result(scrub(text), tin, tout, row["costMicroUsd"], provider, model, warnings)
    def chat_stream(self, actor: str, provider: str, model: str, messages: Any, max_tokens: Any = 1024,
                    data_class: Any = "internal", system: Optional[str] = None, context_class: str = "internal",
                    on_delta: Callable[[str], Any] = lambda _t: True) -> Result:
        """Same checks, redaction and budget as chat(). The provider's text is passed to on_delta(raw_piece) as it
        arrives; on_delta returning False stops the stream (cancel). Settlement:
          completed          actual provider usage
          stopped early      usage the provider had reported, else an estimate: the full input estimate plus the
                             output tokens of the text received (1 per 3 bytes, rounded up, at most maxTokens)
          error mid-stream   the whole reservation is kept, because the provider may have billed the turn"""
        cfg, clean, clean_system, warnings, rid, row, in_est = self._begin(
            actor, provider, model, messages, max_tokens, data_class, system, context_class)
        stream = self.stream_adapters.get(provider) or whole_reply_as_stream(self.adapters[provider])
        parts: List[str] = []
        state = {"stopped": False}
        def sink(piece: str) -> bool:
            parts.append(piece)
            if on_delta(piece) is False:
                state["stopped"] = True
                return False
            return True
        try:
            tin, tout = stream(model, clean_system, clean, max_tokens, sink)
            text = "".join(parts)
            if tin is None:
                tin = in_est
            if tout is None:
                tout = min(max_tokens, (len(text.encode("utf-8")) + 2) // 3 + (1 if text else 0))
            row.update(failed=False, inputTokens=tin, outputTokens=tout,
                       costMicroUsd=min(row["costMicroUsd"], budget.estimate_micro_usd(cfg.prices, model, tin, tout)))
        finally:
            self._settle(rid, row)
        if not text and not state["stopped"]:
            raise GatewayError("empty", "the provider returned no text", 502)
        return Result(scrub(text), tin, tout, row["costMicroUsd"], provider, model, warnings, state["stopped"])
def _str_list_map(raw: Any, allowed: Optional[tuple] = None) -> Dict[str, List[str]]:
    out: Dict[str, List[str]] = {}
    if isinstance(raw, dict):
        for k, v in raw.items():
            if isinstance(k, str) and isinstance(v, list):
                out[k] = [x for x in v if isinstance(x, str) and x and (allowed is None or x in allowed)]
    return out
def _micro(raw: Any) -> Optional[int]:
    return raw if isinstance(raw, int) and not isinstance(raw, bool) and raw >= 0 else None
def config_from_settings(models_cfg: Any, prices: Any, budget_cfg: Any, enabled: Any, verified: Any) -> Config:
    """Build the gateway Config from SystemConfig values (`ai.models`, `ai.prices`, `ai.budget`, `ai.providersEnabled`).
    Malformed or missing settings produce an EMPTY allow-list / no limit, which makes the gateway refuse."""
    m = models_cfg if isinstance(models_cfg, dict) else {}
    price_map: Dict[str, Dict[str, int]] = {}
    if isinstance(prices, dict):
        for model, p in prices.items():
            if isinstance(p, dict) and _micro(p.get("inPerMTok")) is not None and _micro(p.get("outPerMTok")) is not None:
                price_map[str(model)] = {"inPerMTok": p["inPerMTok"], "outPerMTok": p["outPerMTok"]}
    b = budget_cfg if isinstance(budget_cfg, dict) else {}
    return Config(_str_list_map(m.get("allow")), _str_list_map(m.get("dataClasses"), DATA_CLASSES), price_map,
                  _micro(b.get("dailyMicro")), {k: v is True for k, v in (enabled if isinstance(enabled, dict) else {}).items()},
                  {k: v is True for k, v in (verified if isinstance(verified, dict) else {}).items()})
