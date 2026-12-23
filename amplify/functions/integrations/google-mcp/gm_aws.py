"""Lazy AWS clients, DynamoDB store, KMS envelope and secrets access."""
import base64
import json

import gm_common as c

_clients = {}
_secret_cache = {}


def set_clients(table=None, kms=None, secrets=None):
    """Inject fakes (tests) and reset caches."""
    _clients.clear()
    _secret_cache.clear()
    if table is not None:
        _clients["table"] = table
    if kms is not None:
        _clients["kms"] = kms
    if secrets is not None:
        _clients["secrets"] = secrets


def table():
    if "table" not in _clients:
        import boto3
        _clients["table"] = boto3.resource("dynamodb").Table(c.env("TABLE_NAME", "wecare-google-mcp"))
    return _clients["table"]


def approvals_table():
    """One-use approval nonces live in their own table. None when unset, which keeps hub writes off."""
    name = c.env("PLATFORM_HUB_APPROVALS_TABLE")
    if not name:
        return None
    key = "approvals:" + name
    if key not in _clients:
        import boto3
        _clients[key] = boto3.resource("dynamodb").Table(name)
    return _clients[key]
def kms():
    if "kms" not in _clients:
        import boto3
        _clients["kms"] = boto3.client("kms")
    return _clients["kms"]


def secrets_client():
    if "secrets" not in _clients:
        import boto3
        _clients["secrets"] = boto3.client("secretsmanager")
    return _clients["secrets"]


def secret_json(name):
    if name not in _secret_cache:
        raw = secrets_client().get_secret_value(SecretId=name).get("SecretString") or "{}"
        _secret_cache[name] = json.loads(raw)
    return _secret_cache[name]


def google_client_secret():
    return secret_json(c.env("GOOGLE_OAUTH_SECRET", "wecare/google/mcp-oauth"))["client_secret"]


def ads_secret():
    try:
        return secret_json(c.env("GOOGLE_ADS_SECRET", "wecare/google/ads"))
    except Exception:  # noqa: BLE001 - ads secret is optional until ads tools are used
        return {}


# ---- store -----------------------------------------------------------------

def put(item):
    table().put_item(Item=item)


def get(pk):
    item = table().get_item(Key={"pk": pk}).get("Item")
    if item and int(item.get("expiresAt", c.now() + 1)) <= c.now():
        return None
    return item


def take(pk):
    """One-use read: atomically delete and return the old item (None if absent/expired)."""
    old = table().delete_item(Key={"pk": pk}, ReturnValues="ALL_OLD").get("Attributes")
    if old and int(old.get("expiresAt", c.now() + 1)) <= c.now():
        return None
    return old


def mark_used(pk):
    """Atomically flip used false->true. False if already used or missing."""
    try:
        table().update_item(
            Key={"pk": pk},
            UpdateExpression="SET used = :t, usedAt = :at",
            ConditionExpression="attribute_exists(pk) AND used = :f",
            ExpressionAttributeValues={":t": True, ":f": False, ":at": c.now()},
        )
        return True
    except Exception as e:  # noqa: BLE001
        code = getattr(e, "response", {}).get("Error", {}).get("Code") if hasattr(e, "response") else None
        if code == "ConditionalCheckFailedException" or type(e).__name__ == "ConditionalCheckFailedException":
            return False
        raise


def revoke_family(family):
    table().put_item(Item={"pk": "family#" + family, "revoked": True,
                           "expiresAt": c.now() + 31 * 86400})


def family_revoked(family):
    item = table().get_item(Key={"pk": "family#" + family}).get("Item")
    return bool(item and item.get("revoked"))


# ---- KMS -------------------------------------------------------------------

def _ctx(owner):
    return {"purpose": "google-refresh-token", "owner": owner}


def encrypt_refresh(token, owner):
    out = kms().encrypt(KeyId=c.env("KMS_KEY_ID", "alias/wecare-google-mcp"),
                        Plaintext=token.encode(), EncryptionContext=_ctx(owner))
    return base64.b64encode(out["CiphertextBlob"]).decode()


def decrypt_refresh(blob, owner):
    out = kms().decrypt(CiphertextBlob=base64.b64decode(blob), EncryptionContext=_ctx(owner))
    return out["Plaintext"].decode()
