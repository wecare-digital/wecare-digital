"""Shared WECARE.DIGITAL document entry point. Leave invoices with receipt_layout.py.

Install the Node dependencies and Playwright Chromium as described in README.md.
The renderer receives UTF-8 JSON via stdin and returns local A4 PDF bytes.
"""
import argparse
import json
from pathlib import Path
import subprocess

_ROOT = Path(__file__).resolve().parent


def render(document: dict) -> bytes:
    """Render text, blank questions or structured sections using the website layout."""
    if not isinstance(document, dict):
        raise ValueError("A document object is required")
    allowed = {"category", "title", "notice", "text", "questions", "heading", "sections"}
    if document.keys() - allowed:
        raise ValueError("Unexpected document fields")
    payload = dict(document)
    payload.setdefault("notice", "")
    for key in ("title", "category", "notice"):
        value = payload.get(key)
        if not isinstance(value, str) or (key != "notice" and not value.strip()):
            raise ValueError("Supply a title, category and optional text notice")
    if any(word in payload["category"].lower() for word in ("invoice", "receipt")):
        raise ValueError("Use the existing invoice engine for receipts")
    if sum(key in payload for key in ("text", "questions", "sections")) != 1:
        raise ValueError("Choose one of text, questions or sections")
    if "text" in payload:
        if not isinstance(payload["text"], str) or not payload["text"].strip():
            raise ValueError("Empty document text")
    elif "questions" in payload:
        questions = payload["questions"]
        if not isinstance(questions, list) or not questions:
            raise ValueError("Supply at least one question")
        payload.setdefault("heading", "Questions")
        if not isinstance(payload["heading"], str):
            raise ValueError("Invalid heading")
        for q in questions:
            if (not isinstance(q, dict) or q.keys() - {"label", "required"}
                    or not isinstance(q.get("label"), str) or not q["label"].strip()
                    or not isinstance(q.get("required", False), bool)):
                raise ValueError("Blank questions accept only label and required")
    else:
        sections = payload["sections"]
        if not isinstance(sections, list) or not sections:
            raise ValueError("Supply at least one section")
        for s in sections:
            if (not isinstance(s, dict) or s.keys() - {"heading", "lines", "newPage"}
                    or not isinstance(s.get("heading"), str) or not s["heading"].strip()
                    or not isinstance(s.get("lines"), list)
                    or not all(isinstance(line, str) for line in s["lines"])
                    or not isinstance(s.get("newPage", False), bool)):
                raise ValueError("Invalid section")
    pdf = subprocess.run(
        ["node", str(_ROOT / "scripts" / "render-document.cjs")],
        cwd=_ROOT, input=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        stdout=subprocess.PIPE, check=True, timeout=90,
    ).stdout
    if not pdf.startswith(b"%PDF-") or not pdf.rstrip().endswith(b"%%EOF"):
        raise RuntimeError("Incomplete PDF output")
    return pdf


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("input", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    result = render(json.loads(args.input.read_text(encoding="utf-8")))
    with args.output.open("xb") as stream:
        stream.write(result)
