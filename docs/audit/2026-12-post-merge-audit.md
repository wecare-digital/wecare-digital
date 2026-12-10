# Post-merge audit, 2026-12 (refreshed)
Base: `origin/wecare.digital` at `186f7c624` (#3108). Method: static inspection (grep, file listing, git, AWS read-only calls). No browser or screenshot verification was done, so nothing here claims rendered behaviour.
## Pull request state
| PR | State |
|---|---|
| #3099 to #3103 | Merged |
| #3104 Orders on shared Table, V13 legal acceptance | Merged (`047bdd34d`) |
| #3105 V8-V12 foundations, design reference | Merged (`29dc4a4cc`) |
| #3106 reference controls and gallery | Merged (`6ea3795b3`) |
| #3108 contextual feedback reference | Merged (`186f7c624`) |
Amplify builds 1293, 1294 and 1295 succeeded for #3105, #3104 and #3106.
## Reference match (source level)
| Area | Status |
|---|---|
| Buttons: 54px height, 13px radius, 44px touch target, circular glyph, neutral destructive | Matches |
| Contextual feedback card: two lines, trailing 32px lime circle, `#f3f9e0` | Matches |
| Confirm and destructive dialogs: neutral charcoal bar, lime for confirm | Matches |
| Switch: 56x32, grey `#909d92` off thumb, dark-green on thumb, grey disabled thumb | Matches (Workspace `.ui-switch` aligned to the public switch in this change) |
| Checkbox and radio: lime selected, olive resting border | Matches |
## Remaining migration debt (counts at the base commit)
| Item | Count |
|---|---|
| `<button>` not using shared `Button` | 792 in 177 files (122 `data-ui-raw` opt-outs) |
| Raw `<input>` | 452 in 114 files |
| Raw `<select>` / `<textarea>` | 17 / 32 files |
| Raw `<table>` | 46 files; shared `<Table>` used in 5 |
| `useToastContext` adapter users | 42 files |
## Not verified
Browser checks (desktop, mobile, foldable, RTL), keyboard and screen-reader checks, forced colours, per-page SEO and canonical checks, real screenshots, and a live V13 payment test.

## Branch tracker: feat/foundation-legacy-migration
Static changes only. No browser, device or live service was used.
| Item | State |
|---|---|
| Legal acceptance: separate Terms agreement and Privacy acknowledgement, request privacy notices, aligned legal versions | Implemented in source (commit d974babbc), unit and contract checks only |
| Reference archive: five references documented, concepts moved to `docs/design/foundation/concepts/` | Done. Raster originals are not in the repository |
| Dead CSS and duplicate icon removal | None proven unused, nothing removed |
| Device acceptance (desktop, mobile, foldable, RTL) | Pending |
| Screen-reader acceptance | Pending |
| SEO acceptance (canonical, metadata per page) | Pending |
| Search Console acceptance | Pending |

## Update (head bc0bc4349)

Verified: 83 of 83 Chromium scenarios, build, release contracts, ratchet (rawButtonTags 359 to 229, localToggleClasses 9 to 7), legal, action UI and feedback contracts, static SEO and blog checks. Not verified: live AWS, real devices, screen readers, other browsers, authenticated Workspace in a browser, Search Console. Details in [cleanup verification](2026-12-cleanup-verification.md).
