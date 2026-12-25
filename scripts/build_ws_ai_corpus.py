#!/usr/bin/env python3
"""Build the AI Workspace retrieval corpus (aw_corpus.json) from docs/platform-hub/*.md.
Usage: python scripts/build_ws_ai_corpus.py [--check]. Deterministic. Lines that look like credentials are dropped."""
import glob
import json
import os
import re
import sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "amplify/functions/integrations/ai-workspace/aw_corpus.json")
SECRET = re.compile(r"AKIA[0-9A-Z]{16}|-----BEGIN|sk-[A-Za-z0-9]{20,}|Bearer [A-Za-z0-9._-]{20,}|xox[bp]-|ghp_[A-Za-z0-9]{20,}|(?i:password|secret)\s*[:=]\s*\S{8,}")
SKIP = {"TOOL-REGISTRY.md"}   # generated table of 146 rows; the registry has its own tool
MAX = 1100
def chunks(path):
    rel = os.path.relpath(path, ROOT)
    title, buf = os.path.basename(path), []
    def flush():
        text = "\n".join(buf).strip()
        while text:
            yield {"source": rel, "title": title, "text": text[:MAX]}
            text = text[MAX:].strip()
    for line in open(path, encoding="utf-8").read().splitlines():
        if SECRET.search(line):
            continue
        if line.startswith("#"):
            yield from flush()
            title, buf = line.lstrip("# ").strip()[:120] or title, []
        else:
            buf.append(line)
    yield from flush()
def build():
    passages = []
    for p in sorted(glob.glob(os.path.join(ROOT, "docs/platform-hub/*.md"))):
        if os.path.basename(p) in SKIP:
            continue
        passages.extend(c for c in chunks(p) if len(c["text"]) >= 40)
    return {"schema": 1, "passages": passages}
def main():
    text = json.dumps(build(), indent=0, sort_keys=True, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        return 0 if os.path.exists(OUT) and open(OUT, encoding="utf-8").read() == text else (print("stale: aw_corpus.json") or 1)
    open(OUT, "w", encoding="utf-8").write(text)
    print("wrote %d passages" % len(json.loads(text)["passages"]))
    return 0
if __name__ == "__main__":
    sys.exit(main())
