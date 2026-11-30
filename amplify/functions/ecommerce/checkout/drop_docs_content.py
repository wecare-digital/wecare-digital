"""Isolated native F003 structural content validation.

This is a second gate AFTER version-specific clean malware evidence, not a
malware scanner or a promise that rendering arbitrary PDFs is safe. Run with
bounded memory/time; do not parse customer documents in the WhatsApp receiver.
The PDF reader must be supplied by an explicitly reviewed runtime layer.
"""
from __future__ import annotations

import importlib
from io import BytesIO
import warnings

MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 20_000_000
MAX_PAGES = 200
MAX_PDF_OBJECTS = 5000
MAX_PDF_NODES = 20000
MAX_PDF_DEPTH = 40
# Matches the repo's requirements-dev pin. A reviewed layer is required.
PDF_VERSION = "7.2.0"
DENIED_KEYS = {"/AA", "/OpenAction", "/JavaScript", "/JS", "/Launch",
               "/EmbeddedFiles", "/EF", "/RichMedia", "/XFA", "/SubmitForm",
               "/ImportData", "/GoToR"}
DENIED_TYPES = {"/Filespec", "/EmbeddedFile", "/FileAttachment", "/RichMedia", "/3D"}
DENIED_ACTIONS = {"/JavaScript", "/Launch", "/SubmitForm", "/ImportData", "/GoToR",
                  "/RichMediaExecute", "/Rendition"}


def _libraries():
    # Explicit readiness probe, not optional fallback to magic bytes.
    pdf = importlib.import_module("pypdf")
    generic = importlib.import_module("pypdf.generic")
    image = importlib.import_module("PIL.Image")
    if getattr(pdf, "__version__", None) != PDF_VERSION:
        raise RuntimeError("F003_PDF_READER_VERSION_UNVERIFIED")
    return pdf, generic, image


def parser_available():
    try:
        _libraries()
        return True
    except Exception:
        return False


def _image(data, mime, image):
    expected = "PNG" if mime == "image/png" else "JPEG"
    with warnings.catch_warnings():
        warnings.simplefilter("error", image.DecompressionBombWarning)
        with image.open(BytesIO(data), formats=[expected]) as opened:
            if (opened.format != expected or opened.width <= 0 or opened.height <= 0
                    or opened.width * opened.height > MAX_PIXELS
                    or getattr(opened, "n_frames", 1) != 1):
                return False
            opened.verify()
        # verify() alone does not decode all JPEG pixel data. Reopen and load.
        with image.open(BytesIO(data), formats=[expected]) as decoded:
            if decoded.width * decoded.height > MAX_PIXELS or getattr(decoded, "n_frames", 1) != 1:
                return False
            decoded.load()
    return True


def _pdf(data, pdf, generic):
    if not data.startswith(b"%PDF-") or not data.rstrip().endswith(b"%%EOF"):
        return False
    reader = pdf.PdfReader(BytesIO(data), strict=True)
    try:
        if reader.is_encrypted:
            return False
        xref = reader.xref
        compressed = reader.xref_objStm
        if not isinstance(xref, dict) or not isinstance(compressed, dict):
            return False
        count = sum(len(rows) for rows in xref.values()) + len(compressed)
        if not 1 <= count <= MAX_PDF_OBJECTS:
            return False
        # Traverse reachable metadata/objects with cycle and depth limits;
        # deliberately do not decompress arbitrary page content or embedded
        # streams. This is structural validation, not full render validation.
        stack = [(reader.trailer, 0)]
        seen_refs = set()
        seen_containers = set()
        nodes = 0
        while stack:
            obj, depth = stack.pop()
            nodes += 1
            if nodes > MAX_PDF_NODES or depth > MAX_PDF_DEPTH:
                return False
            if isinstance(obj, generic.IndirectObject):
                identity = (obj.idnum, obj.generation)
                if identity in seen_refs:
                    continue
                if len(seen_refs) >= MAX_PDF_OBJECTS:
                    return False
                seen_refs.add(identity)
                stack.append((obj.get_object(), depth + 1))
            elif isinstance(obj, generic.DictionaryObject):
                if id(obj) in seen_containers:
                    continue
                seen_containers.add(id(obj))
                keys = {str(k) for k in obj.keys()}
                if keys & DENIED_KEYS:
                    return False
                for name in ("/Type", "/Subtype", "/S"):
                    if name in obj:
                        # raw_get avoids accidental dereference while inspecting types.
                        value = obj.raw_get(name)
                        if str(value) in DENIED_TYPES | DENIED_ACTIONS:
                            return False
                        if isinstance(value, generic.IndirectObject):
                            if str(value.get_object()) in DENIED_TYPES | DENIED_ACTIONS:
                                return False
                if nodes + len(stack) + len(obj) > MAX_PDF_NODES:
                    return False
                stack.extend((obj.raw_get(k), depth + 1) for k in obj.keys())
            elif isinstance(obj, generic.ArrayObject):
                if id(obj) in seen_containers:
                    continue
                seen_containers.add(id(obj))
                if nodes + len(stack) + len(obj) > MAX_PDF_NODES:
                    return False
                stack.extend((value, depth + 1) for value in obj)
        if not 1 <= len(reader.pages) <= MAX_PAGES:
            return False
        for page in reader.pages:
            if str(page.get("/Type")) != "/Page":
                return False
            # A valid, bounded page box must exist; no text extraction or rendering.
            box = page.mediabox
            if not 0 < float(box.width) <= 20000 or not 0 < float(box.height) <= 20000:
                return False
        return True
    finally:
        close = getattr(reader, "close", None)
        if callable(close):
            close()


def validate_content(mime, data):
    if (not isinstance(data, bytes) or not 1 <= len(data) <= MAX_BYTES
            or mime not in ("application/pdf", "image/png", "image/jpeg")):
        return False
    try:
        pdf, generic, image = _libraries()
        return _pdf(data, pdf, generic) if mime == "application/pdf" else _image(data, mime, image)
    except Exception:
        # Do not log parser exceptions: they may quote the customer's file.
        return False
