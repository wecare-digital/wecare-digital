"""Service capability model: registered -> configured -> authenticated -> tested -> operational.

A stage is reached only by LIVE, successful evidence recorded by `scripts/platform_hub.py probe`.
Offline (mocked) unit tests never raise a stage. They are reported in their own column.

  registered     the service is declared here (code or reuse of an existing connection).
  configured     required secrets/config exist in this account (checked by name, never by value).
  authenticated  a real credential exchange or identity call succeeded.
  tested         every required read-only functional probe succeeded against the real service.
  operational    tested, evidence is fresh (<= MAX_AGE_DAYS) and no newer failure exists.
"""
import time
from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Optional, Tuple

STAGES = ("registered", "configured", "authenticated", "tested", "operational")
MAX_AGE_DAYS = 7


@dataclass(frozen=True)
class Descriptor:
    id: str
    name: str
    group: str
    priority: int                       # 1 = build and prove first
    auth_mode: str                      # how the hub authenticates (short-lived preferred)
    reuse: str = ""                     # existing connection/module reused instead of rebuilt
    implemented: bool = False           # adapter code exists in this package (or reuse is complete)
    required_tests: Tuple[str, ...] = ()  # probe names that must all pass for "tested"
    next_step: str = ""
    secrets: Tuple[Tuple[str, Tuple[str, ...]], ...] = ()  # (secret id, required JSON keys)
    # Where "operational" must be proven. "operator" = the existing connection an operator uses (aws-mcp, gh).
    # "production" = the deployed hub Lambda; operator-laptop probes then prove "tested" only.
    operational_path: str = "operator"


@dataclass
class Evidence:
    service: str
    stage: str          # configured | authenticated | tested
    ok: bool
    at: int             # unix seconds
    kind: str = "live"  # only "live" counts toward a stage
    probe: str = ""
    detail: str = ""
    path: str = "operator"  # operator | production

    def to_json(self) -> Dict[str, Any]:
        return self.__dict__.copy()


def derive_stage(desc: Descriptor, evidence: Iterable[Evidence], now: Optional[int] = None) -> Tuple[str, List[str]]:
    """Return (stage, reasons). Never reports more than the live evidence supports."""
    now = int(time.time()) if now is None else now
    mine = sorted((e for e in evidence if e.service == desc.id and e.kind == "live"), key=lambda e: e.at)
    reasons: List[str] = []
    if not mine:
        return "registered", ["no live evidence recorded"]

    def latest_ok(stage: str, probe: Optional[str] = None) -> Optional[Evidence]:
        hits = [e for e in mine if e.stage == stage and (probe is None or e.probe == probe)]
        return hits[-1] if hits and hits[-1].ok else None

    cfg, auth = latest_ok("configured"), latest_ok("authenticated")
    tests = {p: latest_ok("tested", p) for p in desc.required_tests}
    tested = bool(desc.required_tests) and all(tests.values())
    # A higher successful stage implies the lower ones (you cannot authenticate without config).
    if not (cfg or auth or tested):
        failing = [e for e in mine if not e.ok]
        return "registered", ["latest probe failed: " + (failing[-1].detail or failing[-1].stage)] if failing else ["not configured"]
    stage = "configured"
    if auth or tested:
        stage = "authenticated"
    else:
        reasons.append("authentication not proven")
    if tested:
        stage = "tested"
        newest = max(e.at for e in tests.values() if e)
        newest_fail = [e for e in mine if not e.ok and e.at >= newest]
        on_path = desc.operational_path == "operator" or all(e.path == "production" for e in tests.values() if e)
        if now - newest <= MAX_AGE_DAYS * 86400 and not newest_fail and desc.implemented and on_path:
            stage = "operational"
        else:
            if now - newest > MAX_AGE_DAYS * 86400:
                reasons.append("evidence older than %d days" % MAX_AGE_DAYS)
            if newest_fail:
                reasons.append("a newer probe failed")
            if not desc.implemented:
                reasons.append("adapter not implemented")
            if not on_path:
                reasons.append("proven from an operator machine only; deployed hub (production path) not yet probed")
    elif desc.required_tests:
        missing = [p for p, e in tests.items() if not e]
        if missing:
            reasons.append("functional probes not passed: " + ", ".join(missing))
    else:
        reasons.append("no functional probes defined")
    return stage, reasons


def build_matrix(descs: Iterable[Descriptor], evidence: List[Evidence], offline: Dict[str, str],
                 now: Optional[int] = None) -> List[Dict[str, Any]]:
    rows = []
    for d in descs:
        stage, reasons = derive_stage(d, evidence, now)
        rank = STAGES.index(stage)
        last = max((e.at for e in evidence if e.service == d.id and e.kind == "live"), default=0)
        rows.append({
            "id": d.id, "name": d.name, "group": d.group, "priority": d.priority, "stage": stage,
            "flags": {s: rank >= i for i, s in enumerate(STAGES)},
            "auth_mode": d.auth_mode, "reuse": d.reuse, "implemented": d.implemented,
            "unit_tests": offline.get(d.id, "none"),
            "last_live_evidence": last, "passing_probes": sorted(
                {e.probe for e in evidence if e.service == d.id and e.kind == "live" and e.stage == "tested" and e.ok}),
            "blockers": reasons, "next_step": d.next_step,
        })
    return sorted(rows, key=lambda r: (r["priority"], r["group"], r["id"]))


def render_markdown(rows: List[Dict[str, Any]], generated_at: int) -> str:
    mark = lambda b: "yes" if b else "-"  # noqa: E731
    out = ["# Service capability matrix", "",
           "Generated %s UTC by `scripts/platform_hub.py matrix`. A stage counts only with live, successful, "
           "authenticated evidence. `unit tests` are offline and never raise a stage." %
           time.strftime("%Y-%m-%d %H:%M", time.gmtime(generated_at)), "",
           "| P | Service | Registered | Configured | Authenticated | Tested | Operational | Unit tests | Auth mode | Blocker / next step |",
           "|---|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        f = r["flags"]
        note = "; ".join(r["blockers"][:2]) if r["stage"] != "operational" else ""
        if r["stage"] != "operational" and r["passing_probes"]:
            note = "passing live probes: %s; %s" % (", ".join(r["passing_probes"]), note)
        if r["stage"] != "operational" and r["next_step"]:
            note = (note + " | " if note else "") + r["next_step"]
        out.append("| %d | %s | %s | %s | %s | %s | %s | %s | %s | %s |" % (
            r["priority"], r["name"], mark(f["registered"]), mark(f["configured"]),
            mark(f["authenticated"]), mark(f["tested"]), mark(f["operational"]),
            r["unit_tests"], r["auth_mode"], note.replace("|", "/")))
    return "\n".join(out) + "\n"
