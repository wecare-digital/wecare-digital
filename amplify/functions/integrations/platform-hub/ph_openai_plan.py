"""Plan (never apply) the GTM change that leaves the site as the single OpenAI pixel installer.

Given the published container version, build the exact approval-gated write calls and SIMULATE the result with the
same audit the MCP uses, so the plan proves it ends with zero errors before anything is approved or published.

Decision: the site loader in src/pages/_document.tsx stays the one installer (first-party, debug off, deferred, no
dependency on GTM). GTM stops initialising pixels: its base-pixel and combined-init tags are PAUSED (not deleted, so
rollback is a republish) and the page_viewed tag is set to fire once, on the Page View trigger only.
"""
import copy
from typing import Any, Dict, List

import ph_core as core
import ph_tracking_audit as audit

WS_DEFAULT = "workspaces/15"


def _html(tag: Dict[str, Any]) -> str:
    return next((p.get("value", "") for p in tag.get("parameter", []) if p.get("key") == "html"), "")


def classify(version: Dict[str, Any]) -> Dict[str, List[Dict[str, Any]]]:
    out = {"initializers": [], "events": []}
    for t in version.get("tag", []):
        if t.get("type") != "html" or t.get("paused"):
            continue
        h = _html(t)
        if audit._INIT.search(h) or audit._LOADER.search(h):
            out["initializers"].append(t)
        elif audit._MEASURE.search(h):
            out["events"].append(t)
    return out


def build_plan(version: Dict[str, Any], container_path: str, site_pixels: List[str], page_view_trigger: str = "") -> Dict[str, Any]:
    ws = "%s/%s" % (container_path, WS_DEFAULT)
    groups = classify(version)
    steps: List[Dict[str, Any]] = []
    sim = copy.deepcopy(version)
    by_id = {t["tagId"]: t for t in sim.get("tag", [])}
    for t in groups["initializers"]:
        steps.append({"tool": "gtm_set_tag_paused", "risk": core.WRITE, "why": "site installs the pixel; GTM must not initialise it again",
                      "args": {"tag_path": "%s/tags/%s" % (ws, t["tagId"]), "paused": True, "dry_run": False}, "tag": t.get("name")})
        by_id[t["tagId"]]["paused"] = True
    pageviews = [x for x in version.get("trigger", []) if x.get("type") == "pageview"]
    named = next((x for x in pageviews if x.get("name") == "Page View"), pageviews[0] if pageviews else {})
    for t in groups["events"]:
        trig = page_view_trigger or named.get("triggerId", "")
        if trig and sorted(t.get("firingTriggerId") or []) != [trig]:
            steps.append({"tool": "gtm_update_entity", "risk": core.WRITE, "why": "fire the event once per page, not once per trigger",
                          "args": {"workspace_path": ws, "kind": "tags", "id": t["tagId"], "patch": {"firingTriggerId": [trig]}, "dry_run": False}, "tag": t.get("name")})
            by_id[t["tagId"]]["firingTriggerId"] = [trig]
    steps.append({"tool": "gtm_create_version", "risk": core.WRITE, "why": "freeze the workspace as a reviewable version (not live)",
                  "args": {"workspace_path": ws, "name": "OpenAI pixel: single installer (site)", "notes": "Pause GTM OpenAI initialisers; site installs the pixel.", "dry_run": False}})
    steps.append({"tool": "gtm_publish_version", "risk": core.DEPLOY, "why": "go live. Needs the version path returned by the previous step",
                  "args": {"version_path": "<versionPath from gtm_create_version>", "dry_run": False},
                  "rollback": {"tool": "gtm_rollback", "args": {"container_path": container_path, "version_id": str(version.get("containerVersionId")), "dry_run": False}}})
    site = {"openai_pixels": sorted(site_pixels), "gtm_containers": [version.get("container", {}).get("publicId", "")], "openai_debug_on_site": []}
    before = audit.analyze_version(version, site)
    after = audit.analyze_version(sim, site)
    bad = [f for f in after if f["severity"] in ("error", "warning")]
    return {"container": container_path, "liveVersion": version.get("containerVersionId"), "steps": steps,
            "findingsBefore": [f["code"] for f in before if f["severity"] != "info"],
            "findingsAfter": [f["code"] for f in after], "cleanAfter": not bad, "remaining": bad}
