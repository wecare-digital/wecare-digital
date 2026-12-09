# Component inventory and migration tracker

Status as of the V6/V7 foundation PR. "Done" means shipped in source; it does not mean visually accepted on devices (see acceptance/checklist.md).

| Family | Canonical component | Status | Remaining |
| --- | --- | --- | --- |
| V6 actions | `ui/Button`, `ui/IconButton`, `PillButton`, `[data-wc-action]` CSS in `styles/public-button-theme.css` | Partial | Shop product "Open", checkout profile Edit/Cancel, auth retry/recovery, legacy Workspace native buttons |
| V6 sizes | `data-wc-action-size` sm/md/lg (44/54/58 px labeled; 44/44/52 px icons) | Done in CSS, set by Button and IconButton | Use `size="sm"` in dense tables |
| V6 icon set | `IconButton`: refresh, add, copy, download, edit, close, settings; `Button` icon: also copy, download, delete | Done | |
| V6 icon tones | `data-wc-icon-tone` quiet / danger | Done | Adopt in Workspace tables |
| V6 loading | `ActionGlyph busy` (FieldGlyph "checking") for Button and IconButton | Done | `Spinner` still used outside buttons (V11) |
| V7 card | In-flow feedback region (PR #3098) | Merged | Continue per-operation feedback migration and device verification |
| V7 feedback | `hooks/useActionStatus` + `Button status/statusLabels` | Primitive done; `CorsSettings` migrated | About 110 `useToastContext` call sites and public copy/quick-send hooks. Keep errors readable; legacy notifications now use the in-flow host until each caller is migrated |
| V8 | `ui/Tabs` (`data-wc-tabs`), `.public-switch` (56x32), `.wc-check` native checkbox/radio | Styles done to the 9 Dec reference; Tabs and public switch adopted | Move Workspace native checkboxes/radios and switches to `.wc-check`/shared switch (27 files) |
| V9 | Modal, Popover, InfoTooltip | Not started | Confirmation layout, panel surface |
| V10 | Table, Pagination | Not started | Orders table onto `Table.tsx`; replace text arrows |
| V11 | Spinner, FieldGlyph, EmptyState | Not started | Common progress vocabulary |
| V12 | Landmarks, Alt+Shift+M | Done in source | Keyboard verification on devices |
| V13 | Legal acceptance | Not implemented | Needs owner decisions, see acceptance/v13-legal-acceptance.md |

Rules: extend these components, do not create new ones. Never remove an error notification without an inline replacement that stays visible.
