/**
 * One overlay stack for every layered surface: Modal, Popover and the Workspace Profile menu.
 *
 * Before this module each surface owned its own Escape listener, its own focus capture and its
 * own route listener, and the surfaces coordinated by sniffing each other's DOM (Modal skipped
 * Escape when `[data-ui-popover]` existed anywhere). Registering here replaces that with one
 * rule: the TOP entry owns Escape, Tab trapping, focus restoration and scroll locking, and a
 * route change dismisses what is meant to be dismissed.
 *
 * What this does NOT own: ARIA semantics (the surface declares dialog, menu, listbox, drawer or
 * tooltip itself), geometry, outside-press handling, and tooltips (a tooltip is hover/focus
 * content that never traps and is not a layer).
 *
 * The module is DOM-optional and router-free so a plain Node contract can drive it. The React
 * hook in src/hooks/useOverlay.ts connects Next's router events to `dismissOverlaysForRoute`.
 */
import { lockScroll, unlockScroll } from './scrollLock.ts';
import { trapDialogTab } from './dialogKeyboard.ts';

export type OverlayKind = 'modal' | 'drawer' | 'popover' | 'menu';
export type OverlayDismissReason = 'escape' | 'route';
/** 'any' dismisses on every route change event (shallow too). 'path' only when the pathname changes. */
export type OverlayRouteScope = 'any' | 'path' | 'never';
export type OverlayFocusRestore = 'always' | 'if-lost' | 'never';

export interface OverlayOptions {
  kind: OverlayKind;
  /** The surface root. Read lazily because portals mount after registration. */
  element: () => HTMLElement | null;
  onDismiss: (reason: OverlayDismissReason) => void;
  /** Where focus returns. Defaults to the element that was focused at registration. */
  restoreFocusTo?: () => HTMLElement | null;
  /** Modal and drawer restore whenever they were on top; popover and menu only when focus was lost. */
  restoreFocus?: OverlayFocusRestore;
  /** Modal and drawer lock page scroll. A menu or popover does not. */
  lockScroll?: boolean;
  /** Modal and drawer trap Tab inside `element()`. */
  trapFocus?: boolean;
  /** Return false to make the surface ignore Escape (Modal closeOnEsc={false}). Escape still stops here. */
  closeOnEscape?: () => boolean;
  /** Called for Tab with the stack's top entry, before any trapping. Popover reports 'tab' dismissal here. */
  onTab?: (event: KeyboardEvent) => void;
  routeScope?: OverlayRouteScope;
}

interface Entry extends OverlayOptions {
  previous: HTMLElement | null;
  locked: boolean;
}

const stack: Entry[] = [];
let listening = false;

const isFocusable = (value: unknown): value is HTMLElement =>
  !!value && typeof (value as HTMLElement).focus === 'function' && (value as HTMLElement).isConnected !== false;

function ownedDialogs(): Set<Element> {
  const owned = new Set<Element>();
  for (const entry of stack) {
    const element = entry.element();
    if (element) owned.add(element);
  }
  return owned;
}

function onKeyDown(event: KeyboardEvent) {
  if (!stack.length || event.defaultPrevented) return;
  const top = stack[stack.length - 1];
  if (event.key === 'Escape') {
    if (event.isComposing) return;
    // A modal that this stack does not manage (for example the Confirm dialog) owns its own Escape.
    const target = event.target && typeof (event.target as Element).closest === 'function' ? event.target as Element : null;
    const foreign = top.kind === 'modal' || top.kind === 'drawer' ? target?.closest('[aria-modal="true"]') : null;
    if (foreign && !ownedDialogs().has(foreign)) return;
    // The top layer owns this press even when it declines to close, so a layer below never reacts.
    event.stopPropagation();
    if (top.closeOnEscape && !top.closeOnEscape()) return;
    event.preventDefault();
    top.onDismiss('escape');
    // Popover and menu return focus at once. Modal returns it when it unregisters.
    if (top.kind === 'popover' || top.kind === 'menu') {
      const anchor = top.restoreFocusTo?.() ?? top.previous;
      if (isFocusable(anchor)) anchor.focus();
    }
    return;
  }
  if (event.key === 'Tab') {
    top.onTab?.(event);
    // Focus inside a portal-backed picker is not inside the dialog panel and must not be pulled back.
    const target = event.target && typeof (event.target as Element).closest === 'function' ? event.target as Element : null;
    if (target?.closest('[data-ui-popover]')) return;
    let index = stack.length - 1;
    while (index >= 0 && !stack[index].trapFocus) index--;
    if (index < 0) return;
    // Only a popover or menu may sit above the trapping surface.
    if (stack.slice(index + 1).some(above => above.kind !== 'popover' && above.kind !== 'menu')) return;
    const panel = stack[index].element();
    if (panel) trapDialogTab(event, panel);
  }
}

function ensureListener() {
  if (listening || typeof document === 'undefined') return;
  document.addEventListener('keydown', onKeyDown);
  listening = true;
}

function releaseListener() {
  if (!listening || stack.length || typeof document === 'undefined') return;
  document.removeEventListener('keydown', onKeyDown);
  listening = false;
}

/** Register an open overlay. Call the returned function when it closes or unmounts. */
export function registerOverlay(options: OverlayOptions): () => void {
  const modalLike = options.kind === 'modal' || options.kind === 'drawer';
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  const entry: Entry = {
    ...options,
    lockScroll: options.lockScroll ?? modalLike,
    trapFocus: options.trapFocus ?? modalLike,
    restoreFocus: options.restoreFocus ?? (modalLike ? 'always' : 'if-lost'),
    routeScope: options.routeScope ?? (modalLike ? 'path' : 'any'),
    previous: isFocusable(active) ? active : null,
    locked: false,
  };
  stack.push(entry);
  if (entry.lockScroll) { lockScroll(); entry.locked = true; }
  ensureListener();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const index = stack.indexOf(entry);
    const wasTop = index === stack.length - 1;
    const element = entry.element();
    if (index >= 0) stack.splice(index, 1);
    if (entry.locked) unlockScroll();
    releaseListener();
    if (entry.restoreFocus === 'never') return;
    const target = entry.restoreFocusTo?.() ?? entry.previous;
    if (!isFocusable(target)) return;
    if (entry.restoreFocus === 'always') {
      if (wasTop) target.focus({ preventScroll: true });
      return;
    }
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const lost = !active || active === document.body || !(active as HTMLElement).isConnected
      || !!(element && element.contains(active));
    if (lost) target.focus({ preventScroll: true });
  };
}

/** The element of the top overlay, or null. Lets a surface ask whether it is the active layer. */
export function topOverlayElement(): HTMLElement | null {
  return stack.length ? stack[stack.length - 1].element() : null;
}

export function isTopOverlay(element: HTMLElement | null): boolean {
  return !!element && topOverlayElement() === element;
}

/** True when the element is the root of a registered overlay (used for parent/child dialog focus). */
export function isOverlayElement(element: Element | null): boolean {
  return !!element && stack.some(entry => entry.element() === element);
}

export function overlayDepth(): number {
  return stack.length;
}

const pathOf = (url: string | undefined) => typeof url === 'string' && url ? url.split(/[?#]/)[0] : null;

/**
 * Route change. `from` and `to` are paths or URLs; a modal survives query-only updates such as a
 * wizard step kept in the URL, a popover closes on any route event as it always did.
 */
export function dismissOverlaysForRoute(to: string | undefined, from: string | undefined): void {
  const destination = pathOf(to);
  const samePath = destination !== null && destination === pathOf(from);
  for (const entry of stack.slice().reverse()) {
    if (entry.routeScope === 'never') continue;
    if (entry.routeScope === 'path' && samePath) continue;
    entry.onDismiss('route');
  }
}
