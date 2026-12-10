# Accessibility acceptance

Target: WCAG 2.1 AA. Repeat every check on each viewport and in both directions.

## Viewports

- [ ] Desktop (1280px and wider)
- [ ] Mobile (360px and 390px portrait, plus landscape)
- [ ] Foldable: narrow cover display (about 280px to 320px) and unfolded (about 700px to 900px); content reflows without loss at the fold width change
- [ ] Zoom 200% and text-only enlargement

## RTL

- [ ] Set `dir="rtl"` (the public gallery has a direction control). Layout mirrors; icons that imply direction flip.
- [ ] Popover and menu panels align to the correct edge.
- [ ] Tabs, pagination and breadcrumbs order correctly. Arrow keys follow visual direction.
- [ ] Text with mixed LTR content (numbers, emails) stays readable.

## Keyboard

- [ ] Every control is reachable with Tab in a logical order and has a visible focus ring.
- [ ] Alt+Shift+M moves focus to the main landmark. There is no standalone skip link.
- [ ] Tabs: arrow keys move between tabs; Home and End work; the tab panel is reachable.
- [ ] Switch, checkbox and radio: Space toggles; radio groups use arrows.
- [ ] Modal: focus moves in on open, is trapped, Escape closes, focus returns to the trigger.
- [ ] Popover and InfoTooltip: Escape closes and returns focus to the trigger.
- [ ] Native links stay links; actions stay buttons.

## Screen reader

Test with VoiceOver (iOS or macOS), TalkBack, and NVDA or JAWS.

- [ ] Roles, names and states are announced for tabs (selected), switch (on/off), checkbox, radio.
- [ ] Modal has a name, and its description is announced when provided.
- [ ] InfoTooltip content is exposed through `aria-describedby`.
- [ ] Spinner label is announced; EmptyState uses `role="status"` or `role="alert"` as set by its tone.
- [ ] Error text stays meaningful when read alone, and success is announced only after the outcome is confirmed.

## Other

- [ ] Text contrast at least 4.5:1, non-text boundaries at least 3:1.
- [ ] Targets at least 44px.
- [ ] `prefers-reduced-motion` is honoured.

## Last run (head bc0bc4349)

No screen reader, keyboard-only walk, forced-colours or axe run was performed in this pass. Only the scripted Chromium scenarios ran (83 of 83), which check layout, selectors and aria-pressed state.
