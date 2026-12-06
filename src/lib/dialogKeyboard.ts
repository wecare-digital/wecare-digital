/** Shared modal keyboard boundaries. Keep native activation of buttons and fields. */
const CANDIDATES = 'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable="true"]';

export function dialogTabStops(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(CANDIDATES)).filter(element =>
    element.tabIndex >= 0 && !element.matches(':disabled, [aria-disabled="true"], input[type="hidden"]') &&
    !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
  ).sort((a, b) => (a.tabIndex || Number.MAX_SAFE_INTEGER) - (b.tabIndex || Number.MAX_SAFE_INTEGER));
}

export function trapDialogTab(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>, panel: HTMLElement) {
  if (event.key !== 'Tab') return;
  const stops = dialogTabStops(panel), active = document.activeElement;
  if (!stops.length) { event.preventDefault(); panel.focus({ preventScroll: true }); return; }
  const first = stops[0], last = stops[stops.length - 1];
  if (!active || !stops.includes(active as HTMLElement) || (event.shiftKey ? active === first : active === last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

/** Only the explicit single-line confirmation field may use Enter as a shortcut.
 * Buttons, links, textarea, composition and repeats retain native behavior.
 */
export function isConfirmFieldEnter(event: { key: string; defaultPrevented: boolean; shiftKey: boolean; repeat: boolean; isComposing: boolean }, target: EventTarget | null): boolean {
  return event.key === 'Enter' && !event.defaultPrevented && !event.shiftKey && !event.repeat && !event.isComposing &&
    target instanceof HTMLInputElement && target.type === 'text' && target.hasAttribute('data-confirm-single-line');
}
