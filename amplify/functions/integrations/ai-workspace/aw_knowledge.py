"""Retrieval for the AI Workspace: keyword (BM25) search over a corpus bundled in the Lambda package.
The corpus (`aw_corpus.json`) is built from the repository's platform-hub documents by scripts/build_ws_ai_corpus.py. It is
read-only, needs no database, no embedding model and no IAM, and every passage returned carries its source file and heading so a
reader can check it. Passages are untrusted text for the model (the pipeline wraps tool output in the safety envelope)."""
import json
import math
import os
import re
from typing import Any, Dict, List
_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "aw_corpus.json")
_TOKEN = re.compile(r"[a-z0-9_]{2,}")
_STOP = frozenset("the of and for to in is on at by an or as it be this that with from are was not you can has have how do does what which who why when where there will should we our my me".split())
MAX_QUERY = 200
_cache: Dict[str, Any] = {}
def _tokens(text: str) -> List[str]:
    return [t for t in _TOKEN.findall(text.lower()) if t not in _STOP]
def _load() -> Dict[str, Any]:
    if "idx" not in _cache:
        with open(_PATH, "r", encoding="utf-8") as fh:
            docs = json.load(fh)["passages"]
        toks = [_tokens(d["title"] + " " + d["title"] + " " + d["text"]) for d in docs]   # heading counts double
        df: Dict[str, int] = {}
        for ts in toks:
            for t in set(ts):
                df[t] = df.get(t, 0) + 1
        _cache["idx"] = {"docs": docs, "toks": toks, "df": df, "avg": (sum(len(t) for t in toks) / len(toks)) if toks else 1.0}
    return _cache["idx"]
def corpus_info() -> Dict[str, Any]:
    idx = _load()
    return {"passages": len(idx["docs"]), "sources": len({d["source"] for d in idx["docs"]})}
def search(query: str, limit: int = 5) -> Dict[str, Any]:
    q = _tokens(query[:MAX_QUERY])
    idx = _load()
    n, k1, b = len(idx["docs"]), 1.4, 0.75
    scored = []
    for i, ts in enumerate(idx["toks"]):
        if not ts:
            continue
        tf: Dict[str, int] = {}
        for t in ts:
            tf[t] = tf.get(t, 0) + 1
        s = 0.0
        for t in set(q):
            f = tf.get(t, 0)
            if f:
                d = idx["df"][t]
                s += math.log(1 + (n - d + 0.5) / (d + 0.5)) * f * (k1 + 1) / (f + k1 * (1 - b + b * len(ts) / idx["avg"]))
        if s > 0:
            scored.append((s, i))
    scored.sort(key=lambda x: -x[0])
    out = []
    for s, i in scored[:limit]:
        d = idx["docs"][i]
        out.append({"source": d["source"], "heading": d["title"], "score": round(s, 3), "text": d["text"][:900]})
    return {"query": query[:MAX_QUERY], "results": out, "corpus": corpus_info(),
            "note": "Keyword search over the bundled platform-hub documents (generated from the repository, not live data). Cite the source file."}
