"""Run against the exact reviewed parser runtime, not a mocked reader.

Explicit release gate: PYTHONPATH=amplify/functions/ecommerce/checkout python -m pytest
-q tests/python/ecommerce/test_drop_docs_parser_runtime.py
Requires the exact pypdf pin and the production Pillow layer build.
No network, AWS or customer data.
"""
from io import BytesIO

import pytest

import drop_docs_content as content


@pytest.fixture(scope="module")
def libraries():
    assert content.parser_available(), "The approved PDF/Pillow parser runtime is missing"
    return content._libraries()


def make_pdf(pdf, *, encrypted=False, javascript=False):
    writer = pdf.PdfWriter()
    writer.add_blank_page(width=595, height=842)
    if encrypted:
        writer.encrypt("synthetic-password")
    if javascript:
        writer.add_js("app.alert('synthetic test')")
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def test_real_pdf_reader(libraries):
    pdf, _, _ = libraries
    data = make_pdf(pdf)
    assert content.validate_content("application/pdf", data)
    assert not content.validate_content("application/pdf", make_pdf(pdf, encrypted=True))
    assert not content.validate_content("application/pdf", make_pdf(pdf, javascript=True))
    assert not content.validate_content("application/pdf", b"%PDF-1.7\ncorrupt\n%%EOF")
    assert not content.validate_content("application/pdf", data[:len(data)//2])


@pytest.mark.parametrize("fmt,mime", [("PNG", "image/png"), ("JPEG", "image/jpeg")])
def test_real_image_decode(libraries, fmt, mime):
    _, _, image = libraries
    output = BytesIO()
    with image.new("RGB", (24, 32), (10, 20, 30)) as im:
        im.save(output, format=fmt)
    data = output.getvalue()
    assert content.validate_content(mime, data)
    assert not content.validate_content(mime, data[:len(data)//2])
    assert not content.validate_content(mime, b"PK\x03\x04synthetic archive")
    assert not content.validate_content("application/pdf", data)


def test_missing_parser_fails_closed(monkeypatch):
    def missing():
        raise ImportError("missing parser")
    monkeypatch.setattr(content, "_libraries", missing)
    assert not content.parser_available()
    assert not content.validate_content("application/pdf", b"%PDF-1.7\n%%EOF")
