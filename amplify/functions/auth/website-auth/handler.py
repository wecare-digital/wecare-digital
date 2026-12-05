"""Website-only WhatsApp sign-in adapter; no MCP or OAuth routes.

Pending state is short-lived, KMS-encrypted and atomically consumed.
Cognito and the existing customer-session service remain identity authorities.
"""
import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import time
from http.cookies import SimpleCookie
from urllib.parse import parse_qsl, quote, urlencode

ORIGIN = "https://wecare.digital"
COOKIE = "__Host-wecare-auth"
POOL = "us-east-1_46ULYuukt"
CLIENT = "4avmt9n4gpmkvkdk88qbtit33o"
RETURNS = {"/", "/checkout/", "/orders/", "/blog/", "/vault/", "/elsewhere/arogya-yatra/"}
DIAL_LENGTHS = {"+91":[10],"+971":[8,9],"+966":[9],"+974":[8],"+965":[8],"+968":[8],"+973":[8],"+1":[10],"+44":[9,10],"+61":[9],"+64":[8,9],"+353":[9],"+880":[10],"+94":[9],"+977":[10],"+960":[7],"+975":[8],"+65":[8],"+60":[9,10],"+62":[9,10,11],"+63":[10],"+66":[9],"+84":[9],"+81":[10],"+82":[9,10],"+852":[8],"+49":[10,11],"+33":[9],"+34":[9],"+39":[9,10],"+31":[9],"+41":[9],"+46":[7,8,9],"+47":[8],"+45":[8],"+351":[9],"+48":[9],"+30":[10],"+90":[10],"+27":[9],"+234":[10],"+254":[9],"+255":[9],"+256":[9],"+233":[9],"+20":[10],"+212":[9],"+230":[7,8],"+55":[10,11],"+52":[10],"+54":[10],"+56":[9],"+57":[10],"+51":[9],"+972":[9],"+7":[10],"+380":[9],"+998":[9],"+679":[7]}
TRACKING = {"gclid", "gbraid", "wbraid", "fbclid", "msclkid", "mc_cid", "mc_eid"}
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")

class Invalid(ValueError):
    pass

class Unavailable(Exception):
    pass

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def target(value):
    if not isinstance(value, str):
        return "/"
    normalized = value if value.endswith("/") else value + "/"
    return normalized if normalized in RETURNS else "/"

def headers(event):
    return {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()}

def http(event):
    return ((event.get("requestContext") or {}).get("http") or {})

def response(status, data, cookies=None):
    result = {"statusCode": status, "headers": {
        "Content-Type": "application/json", "Cache-Control": "no-store",
        "Pragma": "no-cache", "X-Content-Type-Options": "nosniff",
        "Vary": "Cookie, Origin", "Referrer-Policy": "no-referrer",
    }, "body": json.dumps(data, separators=(",", ":"))}
    if cookies:
        result["cookies"] = cookies
    return result

def parse(raw):
    if not isinstance(raw, str) or len(raw) > 8192:
        raise Invalid("invalid form")
    pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True,
                      errors="strict", max_num_fields=32)
    result = dict(pairs)
    if len(result) != len(pairs):
        raise Invalid("duplicate parameter")
    return result

def form(event):
    if headers(event).get("content-type", "").split(";")[0].strip().lower() != "application/x-www-form-urlencoded":
        raise Invalid("unsupported content type")
    raw = event.get("body") or ""
    if not isinstance(raw, str) or len(raw) > 12000:
        raise Invalid("invalid body")
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw, validate=True).decode("utf-8")
    return parse(raw)

def cookie_token(event):
    jar = SimpleCookie()
    jar.load("; ".join(event.get("cookies") or [headers(event).get("cookie", "")]))
    value = jar[COOKIE].value if COOKIE in jar else ""
    return value if TOKEN.fullmatch(value) else ""

def cookie(value, ttl):
    return f"{COOKIE}={value}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age={ttl}"

def recover(dest):
    return response(200, {"redirect": "/auth/?" + urlencode({"return": target(dest)})},
                    [cookie("", 0)])

def state(store, key, row, login, message="", new_cookie=None):
    csrf = secrets.token_urlsafe(32)
    saved = {**row, "login": login, "csrfHash": digest(csrf), "message": message}
    store.save(key, saved)
    phase = login["phase"]
    outcome = {"New code sent.": "code_sent",
               "Account ready. Enter the new code.": "code_sent",
               "Number verified. Get a new code.": "retry_code"}.get(message, "error" if message else "")
    return response(200, {"phase": phase, "csrf": csrf, "message": message,
                          "outcome": outcome, "website": True,
                          "returnPath": row["returnPath"], "clientName": "",
                          "destination": row["returnPath"]}, new_cookie)

def get_state(event, store, now):
    params = {k: v for k, v in parse(event.get("rawQueryString", "")).items()
              if not (k.startswith("utm_") or k in TRACKING)}
    if set(params) - {"return"}:
        raise Invalid("unknown parameter")
    dest = target(params.get("return", ""))
    token = cookie_token(event)
    if token:
        key = "pending#" + digest(token)
        row = store.read(key, now)
        if row and ("return" not in params or row["returnPath"] == dest):
            if not store.claim(key, row["csrfHash"], now):
                return recover(dest)
            return state(store, key, row, row["login"], row.get("message", ""))
    token = secrets.token_urlsafe(32)
    return state(store, "pending#" + digest(token),
                 {"returnPath": dest, "expiresAt": now + 600},
                 {"phase": "phone"}, new_cookie=[cookie(token, 600)])

def phone(params):
    if set(params) != {"country", "phone"}:
        raise Invalid("invalid phone")
    country, local = params["country"], params["phone"]
    if (country not in DIAL_LENGTHS or not re.fullmatch(r"[1-9][0-9]*", local)
            or len(local) not in DIAL_LENGTHS[country]):
        raise Invalid("invalid phone")
    result = country + local
    if not re.fullmatch(r"\+[1-9][0-9]{7,14}", result):
        raise Invalid("invalid phone")
    return result

def peer(event):
    try:
        addr = ipaddress.ip_address(http(event).get("sourceIp", ""))
        if getattr(addr, "ipv4_mapped", None):
            addr = addr.ipv4_mapped
        return str(ipaddress.ip_network(f"{addr}/64", strict=False)) if addr.version == 6 else str(addr)
    except ValueError:
        return "unknown"

def budget(store, event, number, now, sending):
    kind, number_limit, peer_limit = ("send", 5, 300) if sending else ("verify", 10, 600)
    # The Gateway peer may be an Amplify shared proxy. Do not trust arbitrary
    # client-supplied forwarding headers. Cognito and registration retain their own limits.
    return (store.consume(kind + "-phone", number, number_limit, now)
            and store.consume(kind + "-peer", peer(event), peer_limit, now))

def challenge(started, number):
    if (started.get("ChallengeName") == "CUSTOM_CHALLENGE"
            and started.get("Session")
            and started.get("ChallengeParameters", {}).get("registered") != "false"):
        return {"phase": "code", "phone": number, "session": started["Session"]}
    return None

def session_cookies(values):
    if not isinstance(values, list) or len(values) != 1:
        raise Unavailable()
    raw = values[0]
    if not isinstance(raw, str) or any(c in raw for c in ("\r", "\n", "\x00")):
        raise Unavailable()
    jar = SimpleCookie()
    jar.load(raw)
    if set(jar) != {"wd_csid"}:
        raise Unavailable()
    item = jar["wd_csid"]
    age = item["max-age"]
    if (not TOKEN.fullmatch(item.value) or item["domain"] or item["path"] != "/"
            or not item["secure"] or not item["httponly"]
            or item["samesite"].lower() != "lax" or item["expires"]
            or not re.fullmatch(r"[0-9]{1,10}", age)
            or not 0 < int(age) <= 31 * 86400):
        raise Unavailable()
    return [raw]

def step(event, store, provider, now):
    if headers(event).get("origin") != ORIGIN:
        return response(403, {"error": "invalid_origin"})
    params = form(event)
    if params.pop("_flow", None) != "website":
        raise Invalid("invalid flow")
    hint = target(params.pop("_return", ""))
    csrf = params.pop("csrf", "")
    token = cookie_token(event)
    key = "pending#" + digest(token) if token else ""
    row = store.read(key, now) if key else None
    if not row or not hmac.compare_digest(row["csrfHash"], digest(csrf)):
        return recover(hint)
    if row["returnPath"] != hint:
        raise Invalid("invalid destination")
    login = row["login"]
    phase = login["phase"]
    action = params.get("action")
    if action is not None and (phase not in {"code", "registration"} or action not in {"edit_phone", "resend"}
                               or set(params) - {"action", "code"}):
        raise Invalid("invalid action")
    if not store.claim(key, row["csrfHash"], now):
        return recover(hint)
    def save(next_login, message=""):
        return state(store, key, row, next_login, message)
    def limited():
        # No provider call after a refused budget. The existing step remains usable.
        store.save(key, row)
        return response(429, {"error": "rate_limited"})
    if action == "edit_phone":
        return save({"phase": "phone"})
    if phase == "phone":
        try:
            number = phone(params)
        except Invalid:
            return save({"phase": "phone"}, "Check the number and try again.")
        if not budget(store, event, number, now, True):
            return limited()
        started = provider.start(number)
        if started.get("ChallengeParameters", {}).get("registered") == "false":
            if provider.registration("request", number, event):
                return save({"phase": "registration", "phone": number})
        else:
            pending = challenge(started, number)
            if pending:
                return save(pending)
        return save({"phase": "phone"}, "Could not start sign-in. Try again.")
    number = login["phone"]
    if action == "resend":
        if not budget(store, event, number, now, True):
            return limited()
        if phase == "registration":
            return save(login, "New code sent." if provider.registration("request", number, event)
                        else "Could not resend the code. Try again.")
        pending = challenge(provider.start(number), number)
        return save(pending, "New code sent.") if pending else save(login, "Could not resend the code. Try again.")
    if set(params) != {"code"} or not re.fullmatch(r"[0-9]{6}", params["code"]):
        return save(login, "Enter the 6-digit code.")
    if not budget(store, event, number, now, False):
        return limited()
    if phase == "registration":
        # Reserve the follow-up send before consuming the registration proof.
        if not budget(store, event, number, now, True):
            return limited()
        if not provider.registration("verify", number, event, params["code"]):
            return save(login, "Code not verified. Try again.")
        pending = challenge(provider.start(number), number)
        return (save(pending, "Account ready. Enter the new code.") if pending
                else save({"phase": "phone"}, "Number verified. Get a new code."))
    if phase != "code":
        raise Invalid("invalid phase")
    result = provider.answer(number, login["session"], params["code"])
    if not result.get("AuthenticationResult"):
        pending = challenge(result, number)
        return (save(pending, "Wrong code. Try again.") if pending
                else save({"phase": "phone"}, "Code expired. Get a new one."))
    values, session_csrf, expires = provider.finish(result["AuthenticationResult"], event)
    values = session_cookies(values)
    if not isinstance(session_csrf, str) or not session_csrf or len(session_csrf) > 256 or type(expires) is not int or expires <= 0:
        raise Unavailable()
    hint_value = quote(json.dumps({"csrfToken": session_csrf, "expiresAt": expires,
                                   "persistent": True}, separators=(",", ":")), safe="")
    return response(200, {"redirect": row["returnPath"]}, values + [
        f"wc_customer_session_hint={hint_value}; Secure; SameSite=Lax; Path=/; Max-Age=1800",
        cookie("", 0)])

def route(event, store, provider, now):
    path, method = event.get("rawPath"), http(event).get("method", "").upper()
    if path not in {"/auth/state", "/auth/step"}:
        return response(404, {"error": "not_found"})
    if (path, method) not in {("/auth/state", "GET"), ("/auth/step", "POST")}:
        return response(405, {"error": "method_not_allowed"})
    try:
        return get_state(event, store, now) if path == "/auth/state" else step(event, store, provider, now)
    except (ValueError, TypeError):
        return response(400, {"error": "invalid_request"})
    except Exception as exc:
        print(json.dumps({"event": "website_auth_failed", "category": type(exc).__name__}))
        return response(503, {"error": "temporarily_unavailable"})

class Store:
    def __init__(self):
        import boto3
        self.table = boto3.resource("dynamodb").Table(os.environ["WEBSITE_AUTH_TABLE"])
        self.kms = boto3.client("kms")
        self.key = os.environ["WEBSITE_AUTH_KMS_KEY_ID"]

    def context(self, key):
        return {"purpose": "wecare-website-auth-pending", "record": key}

    def read(self, key, now):
        item = self.table.get_item(Key={"pk": key}, ConsistentRead=True).get("Item")
        if not item or item["expiresAt"] <= now:
            return None
        plain = self.kms.decrypt(KeyId=self.key,
            CiphertextBlob=base64.b64decode(item["cipher"], validate=True),
            EncryptionContext=self.context(key))["Plaintext"]
        return {"expiresAt": int(item["expiresAt"]), "returnPath": item["returnPath"],
                "csrfHash": item["csrfHash"], "message": item.get("message", ""),
                "login": json.loads(plain)}

    def save(self, key, row):
        cipher = self.kms.encrypt(KeyId=self.key,
            Plaintext=json.dumps(row["login"], separators=(",", ":")).encode(),
            EncryptionContext=self.context(key))["CiphertextBlob"]
        item = {k: v for k, v in row.items() if k != "login"}
        self.table.put_item(Item={**item, "pk": key, "cipher": base64.b64encode(cipher).decode()},
                            ConditionExpression="attribute_not_exists(pk)")

    def claim(self, key, csrf_hash, now):
        try:
            self.table.delete_item(Key={"pk": key},
                ConditionExpression="csrfHash = :csrf AND expiresAt > :now",
                ExpressionAttributeValues={":csrf": csrf_hash, ":now": now})
            return True
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            return False

    def consume(self, axis, subject, limit, now):
        bucket = now // 3600
        key = f"rate#{axis}#{digest(subject)}#{bucket}"
        try:
            self.table.update_item(Key={"pk": key},
                UpdateExpression="SET expiresAt = :expiry ADD attempts :one",
                ConditionExpression="attribute_not_exists(attempts) OR attempts < :limit",
                ExpressionAttributeValues={":expiry": (bucket + 2) * 3600, ":one": 1, ":limit": limit})
            return True
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            return False

class Provider:
    def __init__(self):
        import boto3
        self.cognito = boto3.client("cognito-idp")
        self.lambdas = boto3.client("lambda")

    def start(self, number):
        return self.cognito.initiate_auth(ClientId=CLIENT, AuthFlow="CUSTOM_AUTH",
                                          AuthParameters={"USERNAME": number})

    def answer(self, number, session, code):
        return self.cognito.respond_to_auth_challenge(ClientId=CLIENT, ChallengeName="CUSTOM_CHALLENGE",
            Session=session, ChallengeResponses={"USERNAME": number, "ANSWER": code})

    def invoke(self, name, path, body, event, access=None):
        hdrs = {"origin": ORIGIN, "content-type": "application/json"}
        if access:
            hdrs["authorization"] = "Bearer " + access
        payload = {"rawPath": path, "httpMethod": "POST",
                   "requestContext": {"http": {"method": "POST", "sourceIp": str(http(event).get("sourceIp", ""))}},
                   "headers": hdrs, "body": json.dumps(body)}
        result = self.lambdas.invoke(FunctionName=name + ":live",
            InvocationType="RequestResponse", Payload=json.dumps(payload).encode())
        if result.get("FunctionError"):
            raise Unavailable()
        reply = json.loads(result["Payload"].read())
        if not isinstance(reply.get("statusCode"), int):
            raise Unavailable()
        return reply

    def registration(self, action, number, event, code=""):
        if os.environ.get("CUSTOMER_REGISTRATION_ENABLED") != "true":
            return False
        payload = {"action": action, "phone": number}
        if code:
            payload["code"] = code
        result = self.invoke("wecare-customer-registration", "/auth/customer-registration", payload, event)
        return 200 <= result["statusCode"] < 300

    def finish(self, result, event):
        access, refresh = result.get("AccessToken"), result.get("RefreshToken")
        if not isinstance(access, str) or not access or not isinstance(refresh, str) or not refresh:
            raise Unavailable()
        # Cognito validates the signed token before we examine issuer/client/subject.
        user = self.cognito.get_user(AccessToken=access)
        part = access.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
        attrs = {item["Name"]: item["Value"] for item in user.get("UserAttributes", [])}
        if (claims.get("iss") != f"https://cognito-idp.us-east-1.amazonaws.com/{POOL}"
                or claims.get("client_id") != CLIENT or claims.get("token_use") != "access"
                or not attrs.get("sub") or claims.get("sub") != attrs["sub"]):
            raise Unavailable()
        # Customer session verifies the same subject across both tokens and issues
        # the existing opaque session cookie; this adapter never creates one.
        reply = self.invoke("wecare-customer-session", "/ecommerce/customer-session",
            {"action": "exchange", "refreshToken": refresh, "persistent": True}, event, access)
        if not 200 <= reply["statusCode"] < 300:
            raise Unavailable()
        body = json.loads(reply.get("body") or "{}")
        values = session_cookies(reply.get("cookies"))
        try:
            self.invoke("wecare-customer-profile", "/customer/profile", {}, event, access)
        except Exception:
            pass
        return values, body.get("csrfToken"), body.get("expiresAt")

def handler(event, context):
    try:
        return route(event, Store(), Provider(), int(time.time()))
    except Exception as exc:
        print(json.dumps({"event": "website_auth_failed", "category": type(exc).__name__}))
        return response(503, {"error": "temporarily_unavailable"})
