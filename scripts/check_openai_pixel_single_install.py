#!/usr/bin/env python3
"""Fail when the OpenAI pixel could be installed twice.

Static source check (always): src/pages/_document.tsx must contain at most ONE oaiq loader (zero when GTM is the installer), every
`oaiq("init", ...)` must resolve to a distinct pixel id, and debug must be false. A second loader
snippet is inert (`if(w.oaiq)return`) but its init would still fire, so duplicates double-count.

Also fails on a non-canonical pixel id (SeJnm9pfoyex1LyNkDzsbM only) and on any committed env/config file that
assigns NEXT_PUBLIC_OPENAI_PIXEL_ID (it would override the code default at build time).
Live cross-check (optional): pass the JSON printed by the MCP tool `gtm_audit_tracking`
(`--gtm-audit audit.json`). Any OPENAI_SITE_AND_GTM_BOTH / OPENAI_DUPLICATE_INIT error fails the
check, because the same pixel is then installed in the site AND in the published GTM container.
Remove it from exactly one place, only after the GTM container has been validated.

Usage: check_openai_pixel_single_install.py [--document PATH] [--gtm-audit FILE]
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOADER = re.compile(r"""["']https://[^"']*oaiq\.min\.js["']""")  # the quoted script URL, not comments
INIT = re.compile(r"""oaiq\(\s*["']init["']\s*,\s*\{(?P<body>(?:\$\{\w+\}|[^}])*)\}""", re.S)
PIXEL = re.compile(r"""pixelId\s*:\s*(?:["'](?P<v>[^"']+)["']|(?P<ident>[A-Za-z_]\w*))""")  # or a bare constant name  # ids are quoted; ${CONST} template refs allowed
CONST = re.compile(r"""const\s+(?P<name>OPENAI_PIXEL_ID\w*)\s*=\s*[^;]*?\?\?\s*['"](?P<id>[A-Za-z0-9_-]*)['"]\s*;""")
GTM_ERRORS = {"OPENAI_SITE_AND_GTM_BOTH", "OPENAI_DUPLICATE_INIT", "OPENAI_DEBUG_ENABLED",
              "OPENAI_DEBUG_ENABLED_SITE", "OPENAI_PIXEL_NOT_CANONICAL"}
CANONICAL_PIXEL = "SeJnm9pfoyex1LyNkDzsbM"
OVERRIDE = re.compile(r"NEXT_PUBLIC_OPENAI_PIXEL_ID\s*[=:]")  # an assignment; reads such as process.env.X do not match
_CONFIG_FILE = re.compile(r"(^|/)(\.env[^/]*|[^/]*\.ya?ml|amplify\.jsonc?|next\.config\.[cm]?[jt]s|vercel\.json|[^/]*\.toml|Dockerfile)$")
def committed_files(root: Path = ROOT) -> list:
    try:
        out = subprocess.run(["git", "-C", str(root), "ls-files"], capture_output=True, text=True, check=True).stdout
        return [root / f for f in out.splitlines() if f]
    except (OSError, subprocess.CalledProcessError):
        return [p for p in root.rglob("*") if p.is_file() and "node_modules" not in p.parts and ".git" not in p.parts]
def check_env_overrides(files) -> list:
    """The pixel id is fixed in code. A committed env/config assignment of NEXT_PUBLIC_OPENAI_PIXEL_ID would override it at build time."""
    problems = []
    for f in files:
        f = Path(f)
        if not _CONFIG_FILE.search(f.as_posix()) or not f.is_file():
            continue
        try:
            text = f.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        if OVERRIDE.search(text):
            problems.append("%s sets NEXT_PUBLIC_OPENAI_PIXEL_ID; the pixel id must come from the code default only" % f.name)
    return problems
def check_source(text: str, canonical: str = CANONICAL_PIXEL) -> list:
    problems = []
    loaders = len(LOADER.findall(text))
    if loaders > 1:  # 0 is valid once GTM is the single installer (docs/platform-hub/OPENAI-TRACKING-MIGRATION.md)
        problems.append("expected at most one OpenAI loader (oaiq.min.js) in the site source, found %d" % loaders)
    if loaders == 0 and INIT.search(text):
        problems.append("oaiq init without a loader in the site source")
    consts = {m.group("name"): m.group("id") for m in CONST.finditer(text)}
    resolved = []
    for m in INIT.finditer(text):
        body = m.group("body")
        pm = PIXEL.search(body)
        if not pm:
            problems.append("oaiq init without a pixelId")
            continue
        v = pm.group("v") or "${%s}" % pm.group("ident")
        ref = re.fullmatch(r"\$\{(\w+)\}", v)
        resolved.append(consts.get(ref.group(1), "") if ref else v)
        if ref and ref.group(1) not in consts:
            problems.append("init uses ${%s} but no default id constant was found" % ref.group(1))
        if re.search(r"debug\s*:\s*true", body):
            problems.append("OpenAI pixel debug must be false")
    ids = [r for r in resolved if r]
    if canonical:
        for pid in sorted({i for i in ids if i != canonical}):
            problems.append("pixel %s is not the canonical pixel %s" % (pid, canonical))
        if not ids and (loaders or INIT.search(text)):  # no pixel code at all is valid once GTM is the single installer
            problems.append("no OpenAI pixel id resolved; expected %s" % canonical)
    for pid in sorted({i for i in ids if ids.count(i) > 1}):
        problems.append("pixel %s is initialised more than once in the site source" % pid)
    return problems


def check_gtm_audit(audit: dict) -> list:
    return ["GTM container %s: %s (%s)" % (audit.get("container"), f["code"], f["message"])
            for f in audit.get("findings", []) if f.get("code") in GTM_ERRORS]


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--document", default=str(ROOT / "src" / "pages" / "_document.tsx"))
    p.add_argument("--loader", default=str(ROOT / "src" / "lib" / "consent.ts"),
                   help="consent-gated loader; the document and this file together must hold one install")
    p.add_argument("--gtm-audit")
    a = p.parse_args(argv)
    text = Path(a.document).read_text(encoding="utf-8")
    if Path(a.loader).exists():
        text += "\n" + Path(a.loader).read_text(encoding="utf-8")
    problems = check_source(text)
    problems += check_env_overrides(committed_files())
    if a.gtm_audit:
        problems += check_gtm_audit(json.loads(Path(a.gtm_audit).read_text()))
    for line in problems:
        print("FAIL:", line)
    if not problems:
        print("OpenAI pixel: single install OK")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
