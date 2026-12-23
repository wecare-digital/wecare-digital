"""Outbound HTTP in the Google MCP and the platform hub must be HTTPS-only and never follow a redirect."""
import io
import urllib.error
import urllib.request
import pytest
import gm_common
import ph_core


def _redirect_opener(module, seen):
    """Replace the module opener with one whose open() behaves like a server answering 302."""
    class Fake:
        def open(self, req, timeout=None):
            seen.append(req.full_url)
            # What the real opener raises once _NoRedirect.redirect_request returns None.
            raise urllib.error.HTTPError(req.full_url, 302, "Found", {"Location": "https://evil.example/"}, io.BytesIO(b""))
    module._OPENER = Fake()


@pytest.mark.parametrize("module", [gm_common, ph_core])
def test_redirect_handler_refuses_every_redirect(module):
    h = module._NoRedirect()
    req = urllib.request.Request("https://www.googleapis.com/x", headers={"Authorization": "Bearer t"})
    for code in (301, 302, 303, 307, 308):
        assert h.redirect_request(req, None, code, "", {}, "https://evil.example/") is None
    assert any(isinstance(x, module._NoRedirect) for x in module._OPENER.handlers)


def test_gm_common_returns_3xx_status_and_never_reaches_target(monkeypatch):
    seen = []
    monkeypatch.setattr(gm_common, "_OPENER", None)
    _redirect_opener(gm_common, seen)
    status, _ = gm_common.http_request("GET", "https://www.googleapis.com/x")
    assert status == 302 and seen == ["https://www.googleapis.com/x"]


def test_ph_core_returns_3xx_status(monkeypatch):
    seen = []
    monkeypatch.setattr(ph_core, "_OPENER", None)
    _redirect_opener(ph_core, seen)
    status, body = ph_core.Http().request("GET", "https://api.openai.com/v1/models")
    assert status == 302 and body is None and len(seen) == 1


@pytest.mark.parametrize("url", ["http://www.googleapis.com/x", "file:///etc/passwd", "ftp://x/y"])
def test_non_https_is_refused(url):
    with pytest.raises(ValueError):
        gm_common.http_request("GET", url)
    with pytest.raises(ph_core.HubError):
        ph_core.Http().request("GET", url)


@pytest.mark.parametrize("url,expected", [
    ("https://wecare.digital/visa", "https://wecare.digital/visa/"),
    ("https://wecare.digital/visa/", "https://wecare.digital/visa/"),
    ("https://wecare.digital/", "https://wecare.digital/"),
    ("https://wecare.digital", "https://wecare.digital"),
    ("https://wecare.digital/index.html", "https://wecare.digital/index.html"),
    ("https://wecare.digital/blog?x=1", "https://wecare.digital/blog/?x=1"),
])
def test_site_fetch_asks_for_canonical_trailing_slash(url, expected):
    import gm_hub
    assert gm_hub._site_url(url) == expected
