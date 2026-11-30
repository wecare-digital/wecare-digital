"""Isolated synthetic Lambda acceptance; no AWS, payment or customer access."""
from io import BytesIO

import drop_docs_content as content


def handler(event, context):
    if event != {"probe": "F003-parser-v1"}:
        raise ValueError("INVALID_PROBE")
    pdf, generic, image = content._libraries()

    def sample(*, encrypted=False, active=False):
        writer = pdf.PdfWriter()
        writer.add_blank_page(width=595, height=842)
        if encrypted:
            writer.encrypt("synthetic-only")
        if active:
            writer.root_object[generic.NameObject("/OpenAction")] = generic.DictionaryObject({
                generic.NameObject("/S"): generic.NameObject("/JavaScript"),
                generic.NameObject("/JS"): generic.TextStringObject("app.alert('synthetic test')"),
            })
        out = BytesIO()
        writer.write(out)
        return out.getvalue()

    plain = sample()
    checks = {
        "validPdf": content.validate_content("application/pdf", plain),
        "encryptedRejected": not content.validate_content("application/pdf", sample(encrypted=True)),
        "activeRejected": not content.validate_content("application/pdf", sample(active=True)),
        "malformedRejected": not content.validate_content("application/pdf", b"%PDF-1.7\ncorrupt\n%%EOF"),
        "truncatedPdfRejected": not content.validate_content("application/pdf", plain[:len(plain)//2]),
    }
    for fmt, mime in (("PNG", "image/png"), ("JPEG", "image/jpeg")):
        out = BytesIO()
        with image.new("RGB", (24, 32), (10, 20, 30)) as im:
            im.save(out, format=fmt)
        data = out.getvalue()
        checks[fmt + "Valid"] = content.validate_content(mime, data)
        checks[fmt + "TruncatedRejected"] = not content.validate_content(mime, data[:len(data)//2])
        checks[fmt + "ArchiveRejected"] = not content.validate_content(mime, b"PK\x03\x04synthetic archive")
        checks[fmt + "WrongMimeRejected"] = not content.validate_content("application/pdf", data)
    return {"contract": "F003-parser-v1", "pypdf": pdf.__version__,
            "pillow": image.__version__, "checks": checks, "passed": all(checks.values())}
