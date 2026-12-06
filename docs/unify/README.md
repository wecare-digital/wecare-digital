# WECARE.DIGITAL — Unify

This folder is the single reference for the requested Home-led design unification across the existing website and Workspace. It records the target rules agreed in the design discussion; it does not assert that production already conforms.

- [DESIGN-STANDARD.md](DESIGN-STANDARD.md) — canonical target for palette, typography, rotation, spacing, buttons, fields, header/footer and exceptions.
- [BASELINE-AUDIT.md](BASELINE-AUDIT.md) — exact inspected source and export, deviations and existing CI results.
- [IMPLEMENTATION-AND-ACCEPTANCE.md](IMPLEMENTATION-AND-ACCEPTANCE.md) — migration sequence, ownership, checks and completion criteria.

**Rule precedence:** preserve Home's actual design and copy, with the explicitly requested removal of forest/dark-forest general UI ink, unnecessary grey UI surfaces, and field focus borders. Home owns hero, typography, shell and spacing; its button is the only ordinary public CTA shape exception. The existing Submit Request theme owns other public labelled actions and ordinary fields. The four existing Home hero colour pairs are the only rotation palette. Existing functional exceptions are not new palettes.

Older [public presentation](../public-presentation-foundation.md) and [control foundation](../public-control-foundation.md) documents remain historical implementation references. Where their earlier colour or field-focus decisions conflict, use this folder as the target for the unification change; retain non-conflicting behavior, accessibility and release constraints. Do not silently rewrite historical evidence or declare implementation complete.

No new product, font, visible button, copy, route, icon library, provider, dependency, or design framework. No global CSS reset that changes unrelated component behavior. Changes to functional capabilities, payments, authentication, scientific semantics, or native system accessibility are outside this presentation task.

## Implementation status — 2026-12-06

The target specification and initial [palette foundation #2863](https://github.com/wecare-digital/wecare-digital/pull/2863) are merged. Subsequent scoped increments include [four-slot hero rotation #2871](https://github.com/wecare-digital/wecare-digital/pull/2871), [ordinary field focus #2875](https://github.com/wecare-digital/wecare-digital/pull/2875), [shared shells #2878](https://github.com/wecare-digital/wecare-digital/pull/2878), [owned controls #2882](https://github.com/wecare-digital/wecare-digital/pull/2882), and [shared hero geometry #2883](https://github.com/wecare-digital/wecare-digital/pull/2883). [Workspace data presentation #2866](https://github.com/wecare-digital/wecare-digital/pull/2866) and [dialogs #2870](https://github.com/wecare-digital/wecare-digital/pull/2870) are also merged. The baseline audit remains historical evidence, not the current implementation inventory.

[Acceptance run 47638852353](https://github.com/wecare-digital/wecare-digital/actions/runs/47638852353) passed gallery, static SEO, synthetic checkout, desktop, phone, landscape, folded, unfolded and hinge jobs. Both live observation jobs failed on Nano Climate provider tile readiness. [Map loader and readiness recovery #2897](https://github.com/wecare-digital/wecare-digital/pull/2897) is merged; [its release regression check](https://github.com/wecare-digital/wecare-digital/actions/runs/47642789572) passed. The [separate acceptance audit](https://github.com/wecare-digital/wecare-digital/actions/runs/47642789692) was still running at this readback. A successful build or a fallback is not provider-ready evidence.

**Full unification is not certified.** Complete the current exact-revision acceptance matrix, resolve any real provider readiness failures, and verify the remaining site-wide palette, generated-route rotation census, geometry, custom field states, authenticated Workspace surfaces and physical device coverage against the unchanged [acceptance criteria](IMPLEMENTATION-AND-ACCEPTANCE.md). Do not interpret the scoped merged increments as full visual parity or production acceptance.
