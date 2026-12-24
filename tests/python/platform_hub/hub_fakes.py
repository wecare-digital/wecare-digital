"""Test doubles for the platform hub."""


class FakeHttp:
    """Records requests; replies from a route table keyed by (METHOD, url-prefix) -> (status, body)."""

    def __init__(self, routes=None):
        self.routes = routes or {}
        self.calls = []

    def request(self, method, url, headers=None, json_body=None, form=None, timeout=20):
        self.calls.append({"method": method, "url": url, "headers": headers or {}, "json": json_body})
        hits = [(len(prefix), reply) for (m, prefix), reply in self.routes.items() if m == method and url.startswith(prefix)]
        if not hits:
            return 404, None
        reply = max(hits, key=lambda h: h[0])[1]  # longest matching prefix wins
        return reply(url, json_body) if callable(reply) else reply
class FakeKms:
    """Stands in for the KMS asymmetric key. sign() is the operator side, verify() the Lambda side.
    The 'signature' is an HMAC under a secret the Lambda-side object never exposes."""
    class KMSInvalidSignatureException(Exception):
        pass
    def __init__(self, secret=b"fake-kms-private-key", fail_with=None):
        self._secret, self.fail_with = secret, fail_with
        self.sign_calls, self.verify_calls = [], []
    def sign(self, KeyId, Message, MessageType, SigningAlgorithm):
        import hashlib, hmac
        assert MessageType == "RAW" and SigningAlgorithm == "ECDSA_SHA_256"
        self.sign_calls.append(KeyId)
        return {"Signature": hmac.new(self._secret, Message, hashlib.sha256).digest()}
    def verify(self, KeyId, Message, MessageType, Signature, SigningAlgorithm):
        import hashlib, hmac
        assert MessageType == "RAW" and SigningAlgorithm == "ECDSA_SHA_256"
        self.verify_calls.append(KeyId)
        if self.fail_with:
            raise self.fail_with
        if not hmac.compare_digest(hmac.new(self._secret, Message, hashlib.sha256).digest(), Signature):
            raise self.KMSInvalidSignatureException("invalid")
        return {"SignatureValid": True}
HUB_ENV = "prod"
_KMS = FakeKms()
def approval_kwargs():
    """build_gateway kwargs that turn on signed, one-use write approvals with the fake KMS key."""
    import ph_core as core
    return {"verifier": core.KmsVerifier(_KMS, "alias/test"), "nonce_store": core.NonceStore()}
def approve(tool, args, owner, env=HUB_ENV):
    """Operator-side approval for exactly this tool, args, actor and environment."""
    import ph_core as core
    return core.mint_approval(core.KmsSigner(_KMS, "alias/test"), tool, args, "approver", owner, env)
