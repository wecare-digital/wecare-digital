# Reference image archive

The five approved original PNGs live in [originals/](originals/) (moved there by #3121). This folder holds the editable SVG references next to them. None is a live screenshot. Do not delete or overwrite an original; add a new file instead.

## Raster originals

Each original is `originals/reference-N.png`, where N is the reference number in the table below. Checksums are in [originals/SHA256SUMS](originals/SHA256SUMS) (verify with `sha256sum -c SHA256SUMS` or `shasum -a 256 -c SHA256SUMS`). SVG equivalents are identified separately. Verified renders belong in [../screenshots/](../screenshots/).

## The five references

| # | Reference content | Original and SVG | Provenance | Status |
| --- | --- | --- | --- | --- |
| 1 | Primary, secondary, quiet, processing and disabled actions, plus icon actions | [reference-1.png](originals/reference-1.png); [v6-buttons.svg](v6-buttons.svg) (upper and lower rows) | User-supplied buuton.svg, geometry retained, chat renderer metadata removed | Original asset |
| 2 | Feedback cards (saved, processing, retry, copied) | [reference-2.png](originals/reference-2.png); [v7-action-feedback.svg](v7-action-feedback.svg) | Reconstructed chat concept | Concept |
| 3 | Buttons including the neutral destructive action: 54px height, 13px radius, circular action glyph | [reference-3.png](originals/reference-3.png); [v6-buttons.svg](v6-buttons.svg) (button rows) | Same file as 1. The 54px height, 13px radius and circular glyph are the geometry of its rectangles and circles. The neutral destructive variant is not drawn in the SVG. It is specified in the shared Button source and shown in the live reference specimens | Original asset (geometry), destructive variant from source |
| 4 | Labelled icon row: Refresh, Add, Copy, Download, Edit, Close | [reference-4.png](originals/reference-4.png); [v6-buttons.svg](v6-buttons.svg) (ICON ACTIONS row) | Same file as 1. The SVG draws the glyphs without text labels. The labels come from the live reference specimens | Original asset (glyphs), labels from source |
| 5 | Tabs, switch, checkbox, radio | [reference-5.png](originals/reference-5.png); [v8-selection-controls.svg](v8-selection-controls.svg) | Reconstructed chat concept, implemented in the V8 CSS commit | Concept |

References 1, 3 and 4 share one SVG because the supplied artwork is one sheet. Splitting it into three files would alter the original, so it has not been done.

## Concepts kept outside this folder

[../concepts/](../concepts/) holds [v6-more-products.svg](../concepts/v6-more-products.svg) and [v13-account-legal-review.svg](../concepts/v13-account-legal-review.svg). Both are reconstructed concepts, not references and not evidence of implementation.

Related: [Nano Climate V11 mockup](../../nano-climate-v11-mockup.html) (HTML, kept in place).
V4 forms and V5 search have no standalone images. Their reference is the live gallery.
