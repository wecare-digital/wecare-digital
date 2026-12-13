"""Persistent staff login. Separate custody, not an alternate authentication rail.

The staff Cognito client's ordinary access token, live GetUser, current staff role
and matching refresh family are required. Never return a refresh token. A new
cookie cannot extend the original authentication timestamp. Existing APIs continue
to verify the normal staff bearer token and their own Admin/MFA requirements.
"""
import base64
import hashlib
import json
import os
import re
import secrets
import time
from decimal import Decimal

from botocore.exceptions import ClientError
from lambda_utils import middleware, customer_session

ORIGIN = "https://wecare.digital"
COOKIE = "__Host-wd_staff"
TABLE = "stack-wecare-digital-StaffSessionsTable"
KEY = "alias/wecare-staff-session"
CLIENT = middleware.STAFF_APP_CLIENT_ID
POOL = "us-east-1_cSx0RHCIR"
CONTEXT = {"purpose": "wecare-staff-refresh", "clientId": CLIENT}
ABSOLUTE_SECONDS = 7 * 24 * 60 * 60
IDLE_SECONDS = 24 * 60 * 60
SESSION_ID = re.compile(r"[A-Za-z0-9_-]{43}")
REFRESH_TOKEN = re.compile(r"[A-Za-z0-9_=.-]{1,4096}")
ROLES = frozenset(("Admin", "Operator", "Viewer"))
ACTIONS = frozenset(("staff-session-exchange", "staff-session-refresh", "staff-session-logout"))


class Invalid(Exception):
    pass


class Unavailable(Exception):
    pass


def claims(token):
    try:
        if not isinstance(token, str) or len(token) > 16000:
            raise Invalid()
        parts = token.split(".")
        if len(parts) != 3 or not all(parts):
            raise Invalid()
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
        if not isinstance(payload, dict):
            raise Invalid()
        return payload
    except (ValueError, TypeError, IndexError):
        raise Invalid() from None


def cookie_from(event):
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    raw = "; ".join(event.get("cookies") or []) or str(headers.get("cookie") or "")
    found = []
    for segment in raw.split(";"):
        name, sep, value = segment.strip().partition("=")
        if sep and name == COOKIE:
            found.append(value)
    return found[0] if len(found) == 1 and SESSION_ID.fullmatch(found[0]) else ""


def cookie_value(sid="", age=0):
    return f"{COOKIE}={sid}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={max(0, int(age))}"


def hash_id(sid):
    return hashlib.sha256(sid.encode()).hexdigest()


def _integer(value):
    if isinstance(value, Decimal) and value.is_finite() and value == value.to_integral_value():
        return int(value)
    return value if type(value) is int else 0


def _not_authorized(error):
    return error.response.get("Error", {}).get("Code") in ("NotAuthorizedException", "UserNotFoundException")


def prove(cognito, access, now):
    data = claims(access)
    auth = _integer(data.get("auth_time"))
    if (data.get("iss") != f"https://cognito-idp.us-east-1.amazonaws.com/{POOL}"
            or data.get("client_id") != CLIENT or data.get("token_use") != "access"
            or _integer(data.get("exp")) <= now or not 0 < auth <= now + 30
            or auth + ABSOLUTE_SECONDS <= now
            or not isinstance(data.get("sub"), str) or not data["sub"]
            or not isinstance(data.get("origin_jti"), str) or not data["origin_jti"]):
        raise Invalid()
    try:
        user = cognito.get_user(AccessToken=access)
        name = user.get("Username")
        attrs = {a["Name"]: a["Value"] for a in user.get("UserAttributes", [])}
        if not name or attrs.get("sub") != data["sub"] or data.get("username") != name:
            raise Invalid()
        groups = cognito.admin_list_groups_for_user(UserPoolId=POOL, Username=name)
        current = {g.get("GroupName") for g in groups.get("Groups", [])}
        if not current & ROLES:
            raise Invalid()
        if "Admin" in current:
            # Preserve the privileged endpoint's actual enrolled-MFA gate.
            enrolled = cognito.admin_get_user(UserPoolId=POOL, Username=name)
            if not enrolled.get("Enabled") or not enrolled.get("UserMFASettingList"):
                raise Invalid()
        return dict(subject=data["sub"], username=name, family=data["origin_jti"], authTime=auth)
    except ClientError as error:
        if _not_authorized(error):
            raise Invalid() from None
        raise Unavailable() from None


def provider_refresh(cognito, refresh):
    # The live client is non-rotating, ALLOW_REFRESH_TOKEN_AUTH, revocable.
    # A later client-policy change fails closed rather than changing the pool.
    try:
        result = cognito.initiate_auth(ClientId=CLIENT, AuthFlow="REFRESH_TOKEN_AUTH",
                                       AuthParameters={"REFRESH_TOKEN": refresh})["AuthenticationResult"]
    except ClientError as error:
        if _not_authorized(error):
            raise Invalid() from None
        raise Unavailable() from None
    if result.get("RefreshToken"):
        raise Unavailable()
    return result


def verify_result(cognito, result, expected, now):
    access = result.get("AccessToken")
    identity = prove(cognito, access, now)
    if identity != expected:
        raise Invalid()
    id_token = result.get("IdToken")
    data = claims(id_token)
    if (data.get("iss") != f"https://cognito-idp.us-east-1.amazonaws.com/{POOL}"
            or data.get("aud") != CLIENT or data.get("token_use") != "id"
            or data.get("sub") != identity["subject"] or data.get("cognito:username") != identity["username"]
            or data.get("origin_jti") != identity["family"]
            or _integer(data.get("auth_time")) != identity["authTime"]
            or _integer(data.get("exp")) <= now):
        raise Invalid()
    # This result comes from the authenticated Cognito refresh response, not the browser.
    return {"accessToken": access, "idToken": id_token, "expiresAt": min(
        _integer(claims(access)["exp"]), _integer(data["exp"])) * 1000}


class Custody:
    def __init__(self, table, kms, cognito):
        self.table, self.kms, self.cognito = table, kms, cognito

    def read(self, sid):
        if not sid:
            return None
        return self.table.get_item(Key={"sidHash": hash_id(sid)}, ConsistentRead=True).get("Item")

    def seal(self, token):
        return base64.b64encode(self.kms.encrypt(KeyId=KEY, Plaintext=token.encode(),
                                  EncryptionContext=CONTEXT)["CiphertextBlob"]).decode()

    def unseal(self, row):
        return self.kms.decrypt(KeyId=KEY, CiphertextBlob=base64.b64decode(row["refreshRef"], validate=True),
                                EncryptionContext=CONTEXT)["Plaintext"].decode()

    def retire(self, row, now, *, revoke_provider=True):
        if not row:
            return
        key = {"sidHash": row["sidHash"]}
        # Refuse future restores before making the potentially slow provider call.
        self.table.update_item(Key=key, UpdateExpression="SET revokedAt = if_not_exists(revokedAt, :now)",
                               ConditionExpression="attribute_exists(sidHash)",
                               ExpressionAttributeValues={":now": now})
        if not row.get("refreshRef"):
            return
        if revoke_provider:
            try:
                self.cognito.revoke_token(ClientId=CLIENT, Token=self.unseal(row))
            except ClientError as error:
                if not _not_authorized(error):
                    # Keep encrypted custody for an idempotent logout retry. The
                    # revoked row can never issue another access token.
                    raise Unavailable() from None
        self.table.update_item(Key=key, UpdateExpression="REMOVE refreshRef",
                               ConditionExpression="attribute_exists(revokedAt)")

    def exchange(self, access, refresh, old_sid, now):
        if not isinstance(refresh, str) or not REFRESH_TOKEN.fullmatch(refresh):
            raise Invalid()
        identity = prove(self.cognito, access, now)
        fresh = verify_result(self.cognito, provider_refresh(self.cognito, refresh), identity, now)
        absolute = identity["authTime"] + ABSOLUTE_SECONDS
        if absolute <= now:
            raise Invalid()
        old = self.read(old_sid)
        if old:
            # Replacing the same Cognito family must not revoke the new session.
            self.retire(old, now, revoke_provider=old.get("family") != identity["family"])
        sid = secrets.token_urlsafe(32)
        self.table.put_item(Item={"sidHash": hash_id(sid), **identity,
                            "refreshRef": self.seal(refresh), "absoluteExpiresAt": absolute,
                            "idleExpiresAt": min(absolute, now + IDLE_SECONDS), "createdAt": now,
                            "lastSeenAt": now}, ConditionExpression="attribute_not_exists(sidHash)")
        return fresh, cookie_value(sid, absolute - now)

    def refresh(self, sid, now):
        row = self.read(sid)
        if (not row or row.get("revokedAt") or not row.get("refreshRef")
                or min(_integer(row.get("absoluteExpiresAt")), _integer(row.get("idleExpiresAt"))) <= now):
            raise Invalid()
        identity = {k: row[k] for k in ("subject", "username", "family", "authTime")}
        try:
            fresh = verify_result(self.cognito, provider_refresh(self.cognito, self.unseal(row)), identity, now)
        except Invalid:
            self.retire(row, now)
            raise
        # A logout racing refresh cannot issue a session after the revoked marker.
        try:
            self.table.update_item(Key={"sidHash": row["sidHash"]},
                UpdateExpression="SET lastSeenAt = :now, idleExpiresAt = :idle",
                ConditionExpression="attribute_not_exists(revokedAt) AND absoluteExpiresAt > :now AND idleExpiresAt > :now AND refreshRef = :ref",
                ExpressionAttributeValues={":now": now, ":idle": min(_integer(row["absoluteExpiresAt"]), now + IDLE_SECONDS),
                                           ":ref": row["refreshRef"]})
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                raise Invalid() from None
            raise
        return fresh

    def logout(self, sid, now):
        self.retire(self.read(sid), now)


def handle(event, body, custody_factory, now=None):
    """Exact operation, same-origin non-simple POST, no-store, no secret logs."""
    moment = int(time.time()) if now is None else int(now)
    headers = {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()}
    action = body.get("action")
    def respond(code, data, cookie=None):
        result = {"statusCode": code, "headers": customer_session.harden_session_headers(
                  {"Content-Type": "application/json", "Vary": "Origin"}), "body": json.dumps(data)}
        if cookie is not None:
            result["cookies"] = [cookie]
        return result
    if (headers.get("origin") != ORIGIN or headers.get("x-wecare-staff-session") != "v1"
            or headers.get("sec-fetch-site", "same-origin") != "same-origin"
            or headers.get("content-type", "").split(";")[0].strip().lower() != "application/json"
            or event.get("requestContext", {}).get("http", {}).get("method") != "POST"):
        return respond(403, {"error": "STAFF_SESSION_ORIGIN_REQUIRED"})
    sid = cookie_from(event)
    try:
        if action == "staff-session-exchange":
            if set(body) != {"action", "refreshToken"}:
                raise Invalid()
            authorization = headers.get("authorization", "")
            if not authorization.startswith("Bearer "):
                raise Invalid()
            result, cookie = custody_factory().exchange(authorization[7:], body["refreshToken"], sid, moment)
            return respond(200, result, cookie)
        if action == "staff-session-refresh":
            if set(body) != {"action"} or not sid:
                raise Invalid()
            return respond(200, custody_factory().refresh(sid, moment))
        if action == "staff-session-logout":
            if set(body) != {"action"}:
                raise Invalid()
            if sid:
                custody_factory().logout(sid, moment)
            return respond(200, {"signedOut": True}, cookie_value())
        return respond(400, {"error": "INVALID_STAFF_SESSION_ACTION"})
    except Invalid:
        return respond(401, {"error": "STAFF_SIGN_IN_REQUIRED"}, cookie_value())
    except Exception:
        # No raw exception, bearer, refresh token, cookie or KMS capsule in a log.
        return respond(503, {"error": "STAFF_SESSION_TEMPORARILY_UNAVAILABLE"})


def live_custody():
    import boto3
    return Custody(boto3.resource("dynamodb").Table(TABLE), boto3.client("kms"),
                   boto3.client("cognito-idp", region_name="us-east-1"))
