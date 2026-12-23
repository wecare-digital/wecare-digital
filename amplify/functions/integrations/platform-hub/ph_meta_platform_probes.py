"""Read-only live probes for the Meta platform services in ph_meta_platform. GET calls only; no CAPI event, no template
create, no campaign change, no message. Results are counts and status words, never ids' secrets or token values."""
import datetime
from typing import List
import ph_core as core
import ph_meta_platform as mp
from ph_capability import Evidence
from ph_probes import ProbeContext, _ev, _need, _run


def _adapter(ctx: ProbeContext) -> mp.MetaPlatformAdapter:
    return mp.MetaPlatformAdapter(lambda: ctx.secret("wecare/meta-system-user-token") or {}, ctx.http,
                                  lambda: ctx.secret("wecare/meta/payments") or {})


def _window():
    today = datetime.date.today()
    return {"since": (today - datetime.timedelta(days=7)).isoformat(), "until": today.isoformat()}


def _suite(ctx, svc, steps) -> List[Evidence]:
    out: List[Evidence] = []
    try:
        a = _adapter(ctx)
        a._creds()
    except core.HubError as e:
        return [_ev(ctx, svc, "tested", False, steps[0][0], str(e))]
    done = 0
    for name, fn in steps:
        if _run(ctx, svc, name, lambda fn=fn: fn(a), out) is not None:
            done += 1
    if done:
        out.append(_ev(ctx, svc, "authenticated", True, "", "%d/%d read probes passed" % (done, len(steps))))
    return out


def _first(a, listing, key, arg):
    rows = listing()["rows"]
    return _need(rows[0][key] if rows else None, "nothing found to inspect")


def probe_marketing(ctx):
    acct = lambda a: {"ad_account_id": a.allowed_accounts()[0]}
    return _suite(ctx, "meta-marketing", [
        ("campaigns", lambda a: _need(a.campaigns(dict(acct(a), limit=5)) is not None, "no response")),
        ("insights", lambda a: a.insights(dict(acct(a), level="account", limit=5, **_window()))),
    ])


def probe_business(ctx):
    return _suite(ctx, "meta-business-portfolio", [("businesses", lambda a: _need(a._businesses(), "no business derivable from the allow-listed accounts"))])


def probe_pages(ctx):
    return _suite(ctx, "meta-pages-instagram", [("pages", lambda a: _need(a.pages({})["rows"], "no managed page"))])


def probe_pixel(ctx):
    acct = lambda a: {"ad_account_id": a.allowed_accounts()[0]}
    return _suite(ctx, "meta-pixel-capi", [
        ("pixels", lambda a: _need(a.pixels(acct(a))["rows"], "no pixel on the ad account")),
        ("pixel_diagnostics", lambda a: a.pixel_diagnostics({"pixel_id": _need(a._pixels(), "no pixel")[0]})),
    ])


def probe_catalogs(ctx):
    return _suite(ctx, "meta-catalogs", [
        ("catalogs", lambda a: _need(a._catalogs() is not None, "no response")),
    ])


def probe_wa_management(ctx):
    w = lambda a: {"waba_id": _need(a.allowed_wabas(), "no allow-listed WABA")[0]}
    return _suite(ctx, "whatsapp-management", [
        ("wabas", lambda a: _need([r for r in a.wabas({})["rows"] if "error" not in r], "no WABA readable")),
        ("phone_numbers", lambda a: _need(a.wa_phones(w(a))["rows"], "no phone numbers")),
        ("templates", lambda a: a.wa_templates(dict(w(a), limit=5))),
        ("flows", lambda a: a.wa_flows(dict(w(a), limit=5))),
        ("onboarding_status", lambda a: a.wa_onboarding(w(a))),
    ])


def probe_ctwa(ctx):
    return _suite(ctx, "meta-ctwa", [
        ("ctwa_report", lambda a: a.ctwa(dict(ad_account_id=a.allowed_accounts()[0], level="campaign", limit=25, **_window()))),
    ])


PROBES = {"meta-marketing": probe_marketing, "meta-business-portfolio": probe_business, "meta-pages-instagram": probe_pages,
          "meta-pixel-capi": probe_pixel, "meta-catalogs": probe_catalogs, "whatsapp-management": probe_wa_management,
          "meta-ctwa": probe_ctwa}
