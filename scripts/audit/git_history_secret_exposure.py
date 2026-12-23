#!/usr/bin/env python3
"""Check whether CURRENT secret values stored in Secrets Manager appear anywhere in this repository's git
history (all refs, added lines only). Values are held in memory and compared in-process: nothing is printed
except secret NAME, field NAME, and whether/where (short commit hash + path) the value was found.
Read-only. Output: <out>/git_exposure.json
Scope: scalar fields of >=12 chars in the watch list below (names and ids are skipped)."""
import json, subprocess, re
from audit_common import *

WATCH = {  # secret -> fields to test
    "wecare/razorpay-webhook": ["webhook_secret"],
    "wecare/razorpay/api": ["key_secret"],
    "wecare/ai/openai": ["OPENAI_API_KEY"],
    "wecare/ai/anthropic": ["api_key"],
    "wecare/meta-system-user-token": ["access_token", "access_token_waba2", "app_secret", "app_secret_waba2", "waba_t_verify_token", "waba_t_sip_password"],
    "wecare/plivo/api": ["auth_token"],
    "wecare/plivo-answer": ["token"],
    "wecare/agent-connector-token": ["token"],
    "wecare/otp/pepper": ["pepper"],
    "wecare/sinch/rcs": ["password"],
    "wecare/sinch/sms": ["pass"],
    "wecare/bing/api": ["api_key"],
    "wecare/google/mcp-oauth": ["client_secret"],
}

def main():
    p = parser(__doc__); p.add_argument("--repo", default=".")
    a = p.parse_args(); sm = client(session(a.profile), "secretsmanager")
    labels = [(n, f) for n, fs in WATCH.items() for f in fs]  # constants only, never derived from values
    needles = {}  # value -> index into labels
    for name, fields in WATCH.items():
        try: d = json.loads(sm.get_secret_value(SecretId=name)["SecretString"])
        except Exception: continue
        for f in fields:
            v = d.get(f) if isinstance(d, dict) else None
            if isinstance(v, str) and len(v) >= 12:
                needles[v] = labels.index((name, f))
    found = {}
    proc = subprocess.Popen(["git", "-C", a.repo, "log", "--all", "-p", "-U0", "--no-color", "--format=@@C %h"],
                            stdout=subprocess.PIPE, text=True, errors="ignore")
    commit = path = None
    for line in proc.stdout:
        if line.startswith("@@C "): commit = line[4:].strip(); continue
        if line.startswith("+++ "): path = line[6:].strip(); continue
        if not line.startswith("+"): continue
        for v, idx in needles.items():
            if v in line and idx not in found:
                found[idx] = {"commit": commit, "path": path}
    proc.wait()
    rows = [{"secret": n, "field": f, "in_git_history": i in found, **found.get(i, {})}
            for i, (n, f) in enumerate(labels) if any(x == i for x in needles.values())]
    save(a.out, "git_exposure.json", {"date": today(), "checked": len(rows), "results": rows})
    # Console shows counts only; per-secret detail is in git_exposure.json.
    print("checked:", len(rows), "| found in history:", sum(1 for r in rows if r["in_git_history"]))
main()
