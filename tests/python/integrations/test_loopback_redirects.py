"""RFC 8252 loopback redirects are opt-in and tightly shaped."""
import pytest
import gm_common as c

GOOD = ["http://127.0.0.1:33418/callback", "http://localhost:6274/oauth/callback", "http://[::1]:8080/cb",
        "http://localhost:54321/"]
BAD = ["http://evil.example:8080/cb", "http://127.0.0.1/callback", "http://127.0.0.1:80/cb", "http://127.0.0.1:99999/cb",
       "http://localhost.evil.example:8080/cb", "http://127.0.0.1:8080/cb?x=1", "http://127.0.0.1:8080/cb#f",
       "http://user@127.0.0.1:8080/cb", "http://127.0.0.1:8080/../x", "http://127.0.0.1:8080/%2e%2e",
       "http://127.0.0.2:8080/cb", "http://0.0.0.0:8080/cb", "https://127.0.0.1:8080/cb", "javascript:alert(1)",
       "HTTP://127.0.0.1:8080/cb", "http://127.0.0.1:08080/cb", "http://127.0.0.1:1023/cb", "http://127.0.0.1:8080/cb\n",
       "http://[::ffff:127.0.0.1]:8080/cb", "http://127.0.0.1:65536/cb"]


def test_loopback_off_by_default(monkeypatch):
    monkeypatch.delenv("ALLOWED_CLIENT_REDIRECTS", raising=False)
    assert not any(c.redirect_allowed(u) for u in GOOD)
    assert c.redirect_allowed("https://chatgpt.com/connector_platform_oauth_redirect")


@pytest.mark.parametrize("uri", GOOD)
def test_loopback_allowed_when_enabled(monkeypatch, uri):
    monkeypatch.setenv("ALLOWED_CLIENT_REDIRECTS", "https://chatgpt.com/connector_platform_oauth_redirect,loopback")
    assert c.redirect_allowed(uri)


@pytest.mark.parametrize("uri", BAD)
def test_non_loopback_or_malformed_refused_even_when_enabled(monkeypatch, uri):
    monkeypatch.setenv("ALLOWED_CLIENT_REDIRECTS", "https://chatgpt.com/connector_platform_oauth_redirect,loopback")
    assert not c.redirect_allowed(uri)


def test_enabling_loopback_keeps_https_entries_exact(monkeypatch):
    monkeypatch.setenv("ALLOWED_CLIENT_REDIRECTS", "https://chatgpt.com/connector_platform_oauth_redirect,loopback")
    assert c.redirect_allowed("https://chatgpt.com/connector_platform_oauth_redirect")
    assert not c.redirect_allowed("https://chatgpt.com/other")
    assert not c.redirect_allowed("https://loopback")
