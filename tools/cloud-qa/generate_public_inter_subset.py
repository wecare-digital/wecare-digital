#!/usr/bin/env python3
"""Derive the public Latin face from the repository's unmodified Inter v4.1."""
import base64, hashlib, json, sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen

src, dest, metadata = map(Path, sys.argv[1:4])
full = TTFont(src, recalcTimestamp=False)
all_codes = set(full.getBestCmap())
ranges = [(0x20, 0x024F), (0x02B0, 0x036F), (0x1E00, 0x1EFF),
          (0x2000, 0x206F), (0x2070, 0x209F), (0x20A0, 0x20CF),
          (0x2100, 0x214F), (0x2190, 0x21FF), (0x2212, 0x2212),
          (0x25A0, 0x25FF), (0xFB00, 0xFB06), (0xFEFF, 0xFEFF)]
codes = {c for c in all_codes if any(lo <= c <= hi for lo, hi in ranges)}
assert all(ord(c) in codes for c in "Everyday AI, built for Bharat")
opts = subset.Options()
opts.layout_features = ["*"]
opts.name_IDs = ["*"]
opts.name_languages = ["*"]
opts.name_legacy = True
opts.glyph_names = True
opts.hinting = True
opts.recalc_timestamp = False
opts.notdef_outline = True
font = TTFont(src, recalcTimestamp=False)
sub = subset.Subsetter(options=opts)
sub.populate(unicodes=codes)
sub.subset(font)
font.flavor = "woff2"
font.save(dest, reorderTables=True)
small = TTFont(dest)
assert set(small.getBestCmap()) == codes
assert [a.axisTag for a in full["fvar"].axes] == [a.axisTag for a in small["fvar"].axes]
assert [(a.minValue,a.defaultValue,a.maxValue) for a in full["fvar"].axes] == [(a.minValue,a.defaultValue,a.maxValue) for a in small["fvar"].axes]
# Compare all retained codepoints' outline and horizontal advance at representative
# variable-axis coordinates. This is glyph parity, not an assertion about all shaping.
axes = full["fvar"].axes
for point in ("minValue", "defaultValue", "maxValue"):
    loc = {a.axisTag: getattr(a, point) for a in axes}
    a = instantiateVariableFont(full, loc, inplace=False)
    b = instantiateVariableFont(small, loc, inplace=False)
    ac, bc = a.getBestCmap(), b.getBestCmap()
    ag, bg = a.getGlyphSet(), b.getGlyphSet()
    for c in codes:
        assert a["hmtx"][ac[c]] == b["hmtx"][bc[c]], (point, c, "metrics")
        ap, bp = DecomposingRecordingPen(ag), DecomposingRecordingPen(bg)
        ag[ac[c]].draw(ap)
        bg[bc[c]].draw(bp)
        assert ap.value == bp.value, (point, c, "outline")

def css_ranges(codes):
    result=[]
    for n in sorted(codes):
        if result and n == result[-1][1]+1:
            result[-1][1]=n
        else:
            result.append([n,n])
    return ",".join(f"U+{a:X}" if a==b else f"U+{a:X}-{b:X}" for a,b in result)

data=dest.read_bytes()
assert len(data) < src.stat().st_size*.65, "Subset must reduce initial transfer substantially"
m={"source_bytes":src.stat().st_size,"source_sha256":hashlib.sha256(src.read_bytes()).hexdigest(),
   "subset_bytes":len(data),"subset_sha256":hashlib.sha256(data).hexdigest(),
   "subset_range":css_ranges(codes),"fallback_range":css_ranges(all_codes-codes),
   "subset_codepoints":len(codes),"fallback_codepoints":len(all_codes-codes),
   "axis_outline_metric_checks":3*len(codes)}
metadata.write_text(json.dumps(m,indent=2)+"\n")
