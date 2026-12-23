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
