# WECARE.DIGITAL — Unify

This folder is the single reference for the requested Home-led design unification across the existing website and Workspace. It records the target rules agreed in the design discussion; it does not assert that production already conforms.

- [DESIGN-STANDARD.md](DESIGN-STANDARD.md) — canonical target for palette, typography, rotation, spacing, buttons, fields, header/footer and exceptions.
- [BASELINE-AUDIT.md](BASELINE-AUDIT.md) — exact inspected source and export, deviations and existing CI results.
- [IMPLEMENTATION-AND-ACCEPTANCE.md](IMPLEMENTATION-AND-ACCEPTANCE.md) — migration sequence, ownership, checks and completion criteria.

**Rule precedence:** preserve Home's actual design and copy, with the explicitly requested removal of forest/dark-forest general UI ink, unnecessary grey UI surfaces, and field focus borders. Home owns hero, typography, shell and spacing; its button is the only ordinary public CTA shape exception. The existing Submit Request theme owns other public labelled actions and ordinary fields. The four existing Home hero colour pairs are the only rotation palette. Existing functional exceptions are not new palettes.

Older [public presentation](../public-presentation-foundation.md) and [control foundation](../public-control-foundation.md) documents remain historical implementation references. Where their earlier colour or field-focus decisions conflict, use this folder as the target for the unification change; retain non-conflicting behavior, accessibility and release constraints. Do not silently rewrite historical evidence or declare implementation complete.

No new product, font, visible button, copy, route, icon library, provider, dependency, or design framework. No global CSS reset that changes unrelated component behavior. Changes to functional capabilities, payments, authentication, scientific semantics, or native system accessibility are outside this presentation task.

Status: target specification recorded 2026-12-06; implementation incomplete. The separate [palette foundation draft #2863](https://github.com/wecare-digital/wecare-digital/pull/2863) must not be merged as a complete reset until the acceptance criteria here are met.
