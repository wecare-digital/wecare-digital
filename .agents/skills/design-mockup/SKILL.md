---
name: design-mockup
description: Make a mockup of a WECARE.DIGITAL design change ONLY when the owner explicitly asks for one in the current conversation. Not for normal design or UI changes, which are edited directly in src/.
---
# Design mockup (on request only)
Normal design and UI changes are made in the real files under `src/`. Never edit or create mockup files in their place.
Make a mockup only when the owner asks for one:
- Show only the section being changed, Current and Changed side by side.
- Match the live look: Inter, the real logo from `src/components/BrandMark.tsx`, colors and sizes from `src/styles/tokens.css`.
- Share it as a local file or a screenshot. Do not commit a `mockups/` folder, add a GitHub Pages workflow, or add preview routes to the site.
- Apply the change to `src/` only after the owner approves.
