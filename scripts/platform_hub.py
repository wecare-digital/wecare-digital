#!/usr/bin/env python3
"""Platform hub operator CLI: live probes, capability matrix, approval tokens.

  platform_hub.py probe  [--service ID ...] [--profile wecare-prod]   run LIVE read-only probes, record evidence
  platform_hub.py matrix [--run-unit]                                  render docs/platform-hub/CAPABILITY_MATRIX.md
  platform_hub.py approve --tool NAME --args '{...}' --approver NAME --owner EMAIL --env prod
                                                                      mint a one-use approval (kms:Sign, operator SSO credentials only)

Evidence is the only thing that moves a service past "registered". Secret VALUES are never printed.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HUB = ROOT / "amplify" / "functions" / "integrations" / "platform-hub"
DOCS = ROOT / "docs" / "platform-hub"
EVIDENCE = DOCS / "evidence.json"
sys.path.insert(0, str(HUB))

import ph_capability as cap  # noqa: E402
import ph_core as core  # noqa: E402
import ph_google_auth as ga  # noqa: E402
import ph_probes as probes  # noqa: E402
import ph_provider_probes  # noqa: E402
probes.PROBES.update(ph_provider_probes.PROBES)
import ph_registry as reg  # noqa: E402


def load_evidence():
    if not EVIDENCE.exists():
        return []
    return [cap.Evidence(**e) for e in json.loads(EVIDENCE.read_text())]


def save_evidence(items):
    latest = {}
    for e in sorted(items, key=lambda e: e.at):  # keep only the newest result per (service, stage, probe)
        latest[(e.service, e.stage, e.probe)] = e
    DOCS.mkdir(parents=True, exist_ok=True)
    EVIDENCE.write_text(json.dumps([e.to_json() for e in latest.values()], indent=1, sort_keys=True) + "\n")


def aws_session(profile):
    import boto3
    return boto3.Session(profile_name=profile, region_name="us-east-1")


def secret_fn(session):
    sm = session.client("secretsmanager")

    def get(name):
        try:
            raw = sm.get_secret_value(SecretId=name).get("SecretString") or ""
        except sm.exceptions.ResourceNotFoundException:
            return None
        try:
            data = json.loads(raw)
            return data if isinstance(data, dict) else {}
        except ValueError:
            # Some provider secrets are a bare key string (e.g. Amadeus). Callers always get a dict;
            # the string is under "_raw" for the probe that needs it. Never printed.
            return {"_raw": raw.strip()} if raw.strip() else {}
    return get


def cmd_probe(a):
    session = aws_session(a.profile)
    get = secret_fn(session)
    # No long-lived service-account key is ever loaded. Google probes use the caller's own gcloud ADC / WIF credentials.
    tokens = ga.GcloudCallerTokenProvider() if a.google_auth == "local" else None
    ctx = probes.ProbeContext(get, tokens, session)
    new = []
    for d in reg.DESCRIPTORS:
        if a.service and d.id not in a.service:
            continue
        cfg = probes.probe_configured(d, ctx)
        if cfg:
            new.append(cfg)
        if d.id in probes.PROBES:
            if d.id == "google-tag-manager" and tokens is None:
                new.append(cap.Evidence(d.id, "tested", False, ctx.now, "live", "list_containers", "no Google credentials: run `gcloud auth application-default login --scopes=https://www.googleapis.com/auth/tagmanager.readonly,https://www.googleapis.com/auth/cloud-platform` and use --google-auth local"))
                continue
            new += probes.PROBES[d.id](ctx)
    save_evidence(load_evidence() + new)
    for e in new:
        print("%-22s %-13s %-4s %-22s %s" % (e.service, e.stage, "ok" if e.ok else "FAIL", e.probe, e.detail))


def unit_results():
    xml = Path("/tmp/platform-hub-junit.xml")
    subprocess.run([sys.executable, "-m", "pytest", str(ROOT / "tests/python/platform_hub"), "-q", "--junitxml=" + str(xml)], cwd=ROOT, capture_output=True)
    out = {}
    if not xml.exists():
        return out
    counts = {}
    for tc in ET.parse(xml).getroot().iter("testcase"):
        m = re.search(r"test_platform_hub_\w+?(?=\.|$)", tc.get("classname", ""))
        mod = m.group(0) if m else ""
        bad = tc.find("failure") is not None or tc.find("error") is not None
        c = counts.setdefault(mod, [0, 0])
        c[1 if bad else 0] += 1
    for mod, (ok, bad) in counts.items():
        for svc in reg.UNIT_TEST_MODULES.get(mod, ()):
            prev = out.get(svc, [0, 0])
            out[svc] = [prev[0] + ok, prev[1] + bad]
    return {k: ("pass (%d offline)" % v[0] if not v[1] else "FAIL (%d failed)" % v[1]) for k, v in out.items()}


def cmd_matrix(a):
    offline = unit_results() if a.run_unit else {}
    now = int(time.time())
    rows = cap.build_matrix(reg.DESCRIPTORS, load_evidence(), offline, now)
    DOCS.mkdir(parents=True, exist_ok=True)
    (DOCS / "CAPABILITY_MATRIX.md").write_text(cap.render_markdown(rows, now))
    (DOCS / "capability-matrix.json").write_text(json.dumps(rows, indent=1, sort_keys=True) + "\n")
    print((DOCS / "CAPABILITY_MATRIX.md").read_text())


def registered_tools():
    """Every tool the hub can register (writes and extra services on), by name -> ToolSpec. Offline, no secrets."""
    import ph_hub
    class _Unused:
        def verify(self, *_a, **_k):  # pragma: no cover - never called
            raise core.HubError("unused")
    gw = ph_hub.build_gateway({"PLATFORM_HUB_WRITES": "enabled", "PLATFORM_HUB_ENV": "cli"}, secrets=ph_hub.SecretCache(client=object()),
                              reader_tokens=ga.StaticTokenProvider("x"), writer_tokens=ga.StaticTokenProvider("x"),
                              verifier=_Unused(), nonce_store=core.NonceStore(), extra_services=True)
    return gw.tools
def check_approval_request(tools, tool, args):
    """Validate what the operator is about to sign. Returns the ToolSpec; raises HubError otherwise."""
    spec = tools.get(tool)
    if spec is None:
        raise core.HubError("unknown tool %r; refusing to mint" % tool)
    if spec.risk == core.READ:
        raise core.HubError("%s is a READ tool and needs no approval; refusing to mint" % tool)
    if not isinstance(args, dict):
        raise core.HubError("--args must be a JSON object")
    if "dry_run" in spec.input_schema.get("properties", {}) and args.get("dry_run") is not False:
        raise core.HubError("%s supports dry_run: args must include \"dry_run\": false, otherwise the approved call would run as a dry run" % tool)
    return spec
def cmd_approve(a):
    """Mint an approval with kms:Sign. Only the operator's SSO administrator role can sign; the Lambda cannot."""
    try:
        args = json.loads(a.args)
        spec = check_approval_request(registered_tools(), a.tool, args)
    except (ValueError, core.HubError) as e:
        sys.exit("approve: %s" % e)
    if not a.kms_key.startswith("arn:"):
        sys.exit("approve: --kms-key must be the key ARN (stack output ApprovalSigningKeyArn), not an alias")
    print("Tool   : %s (risk: %s)" % (spec.name, spec.risk), file=sys.stderr)
    print("Owner  : %s   Env: %s   TTL: %ss   Approver: %s" % (a.owner, a.env, a.ttl, a.approver), file=sys.stderr)
    print("Args   : %s" % core.canonical(args), file=sys.stderr)
    typed = input("Type the tool name to sign this approval: ")
    if typed.strip() != spec.name:
        sys.exit("approve: confirmation did not match the tool name; nothing signed")
    signer = core.KmsSigner(aws_session(a.profile).client("kms"), a.kms_key)
    print(core.mint_approval(signer, a.tool, args, a.approver, a.owner, a.env, a.ttl))
def cmd_record(a):
    """Operator-attested evidence for a connection that is not probed by code (e.g. the aws-mcp server)."""
    at = a.at if a.at else int(time.time())
    if at > time.time() + 60:
        raise SystemExit("--at is in the future")
    e = cap.Evidence(a.service, a.stage, True, at, "live", a.probe, ("attested: " + a.detail)[:160], a.path)
    save_evidence(load_evidence() + [e])
    print("recorded", e.to_json())


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--profile", default=os.environ.get("AWS_PROFILE", "wecare-prod"))
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("probe"); s.add_argument("--service", action="append"); s.add_argument("--google-auth", choices=("local", "none"), default="local"); s.set_defaults(fn=cmd_probe)
    s = sub.add_parser("matrix"); s.add_argument("--run-unit", action="store_true"); s.set_defaults(fn=cmd_matrix)
    s = sub.add_parser("approve"); s.add_argument("--tool", required=True); s.add_argument("--args", required=True)
    s.add_argument("--approver", required=True); s.add_argument("--ttl", type=int, default=300)
    s.add_argument("--owner", required=True, help="authenticated MCP user (email) the approval is valid for")
    s.add_argument("--env", required=True, help="must equal PLATFORM_HUB_ENV on the function, e.g. prod")
    s.add_argument("--kms-key", default=os.environ.get("PLATFORM_HUB_APPROVAL_KMS_KEY_ID", ""), help="key ARN (stack output ApprovalSigningKeyArn)")
    s.set_defaults(fn=cmd_approve)
    s = sub.add_parser("record"); s.add_argument("--service", required=True); s.add_argument("--stage", required=True, choices=("configured", "authenticated", "tested"))
    s.add_argument("--probe", default=""); s.add_argument("--detail", required=True)
    s.add_argument("--path", choices=("operator", "production"), default="operator",
                   help="production = observed from the deployed runtime identity (e.g. an ai.providerProbes record)")
    s.add_argument("--at", type=int, default=0, help="unix time of the observed call (default now)"); s.set_defaults(fn=cmd_record)
    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
