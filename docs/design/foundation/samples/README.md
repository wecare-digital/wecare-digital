# Reference image archive

This folder holds the five approved reference images, as editable SVG. None is a live screenshot. Do not delete or overwrite an original; add a new file instead.

## Raster originals

The original raster images supplied in chat are not in this repository, and none has been recreated or converted here. The SVG files are the only archived equivalents. Their provenance is below. Real renders come from the design gallery and are kept in [../screenshots/](../screenshots/).

## The five references

| # | Reference content | File | Provenance | Status |
| --- | --- | --- | --- | --- |
| 1 | Primary, secondary, quiet, processing and disabled actions, plus icon actions | [v6-buttons.svg](v6-buttons.svg) (upper and lower rows) | User-supplied buuton.svg, geometry retained, chat renderer metadata removed | Original asset |
| 2 | Feedback cards (saved, processing, retry, copied) | [v7-action-feedback.svg](v7-action-feedback.svg) | Reconstructed chat concept | Concept |
| 3 | Buttons including the neutral destructive action: 54px height, 13px radius, circular action glyph | [v6-buttons.svg](v6-buttons.svg) (button rows) | Same file as 1. The 54px height, 13px radius and circular glyph are the geometry of its rectangles and circles. The neutral destructive variant is not drawn in the SVG. It is specified in the shared Button source and shown in the live reference specimens | Original asset (geometry), destructive variant from source |
| 4 | Labelled icon row: Refresh, Add, Copy, Download, Edit, Close | [v6-buttons.svg](v6-buttons.svg) (ICON ACTIONS row) | Same file as 1. The SVG draws the glyphs without text labels. The labels come from the live reference specimens | Original asset (glyphs), labels from source |
| 5 | Tabs, switch, checkbox, radio | [v8-selection-controls.svg](v8-selection-controls.svg) | Reconstructed chat concept, implemented in the V8 CSS commit | Concept |

References 1, 3 and 4 share one SVG because the supplied artwork is one sheet. Splitting it into three files would alter the original, so it has not been done.

## Concepts kept outside this folder

[../concepts/](../concepts/) holds [v6-more-products.svg](../concepts/v6-more-products.svg) and [v13-account-legal-review.svg](../concepts/v13-account-legal-review.svg). Both are reconstructed concepts, not references and not evidence of implementation.

Related: [Nano Climate V11 mockup](../../nano-climate-v11-mockup.html) (HTML, kept in place).
V4 forms and V5 search have no standalone images. Their reference is the live gallery.
