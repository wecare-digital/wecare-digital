// Behavioural contract for src/lib/overlayStack.ts, the one stack behind Modal, Popover and the
// Workspace Profile menu. Runs in plain Node against a minimal fake DOM.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { has } = createRequire(import.meta.url)('./lib/source_match.cjs');

// ── fake DOM ──────────────────────────────────────────────────────────────────────────────
const listeners = { add: 0, remove: 0, handlers: new Set() };
const body = { style: {}, tag: 'body' };
const doc = {
  body, documentElement: { style: {} }, activeElement: body,
  addEventListener(type, fn) { if (type === 'keydown') { listeners.add++; listeners.handlers.add(fn); } },
  removeEventListener(type, fn) { if (type === 'keydown') { listeners.remove++; listeners.handlers.delete(fn); } },
};
globalThis.document = doc;
function el(name, { parent = null, ariaModal = false, popover = false } = {}) {
  const node = {
    name, isConnected: true, parent, ariaModal, popover, children: [], stops: [],
    focus() { if (this.isConnected) doc.activeElement = this; },
    contains(other) { for (let n = other; n; n = n.parent) if (n === this) return true; return false; },
    closest(selector) {
      for (let n = this; n; n = n.parent) {
        if (selector === '[aria-modal="true"]' && n.ariaModal) return n;
        if (selector === '[data-ui-popover]' && n.popover) return n;
      }
      return null;
    },
    querySelectorAll() { return []; },
    remove() { this.isConnected = false; if (doc.activeElement === this) doc.activeElement = body; },
  };
  return node;
}
function key(k, target, extra = {}) {
  return {
    key: k, target, defaultPrevented: false, isComposing: false, shiftKey: false, stopped: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...extra,
  };
}
const press = event => { for (const handler of [...listeners.handlers]) handler(event); return event; };

const { registerOverlay, dismissOverlaysForRoute, isTopOverlay, isOverlayElement, overlayDepth } = await import('../src/lib/overlayStack.ts');

const log = [];
function overlay(name, kind, options = {}) {
  const element = options.element ?? el(name, { ariaModal: kind === 'modal' });
  const release = registerOverlay({
    kind, element: () => element, onDismiss: reason => log.push(name + ':' + reason), ...options,
  });
  return { element, release };
}
const reset = () => { log.length = 0; doc.activeElement = body; body.style = {}; doc.documentElement.style = {}; };

// ── one listener for any number of overlays, removed when the last closes ─────────────────
{
  reset();
  const a = overlay('a', 'modal'), b = overlay('b', 'popover');
  assert.equal(listeners.handlers.size, 1, 'one shared keydown listener');
  b.release(); a.release();
  assert.equal(listeners.handlers.size, 0, 'listener removed with the last overlay');
  assert.equal(overlayDepth(), 0);
}
// ── Escape goes to the top overlay only, and the layer below stays open ───────────────────
{
  reset();
  const modal = overlay('modal', 'modal');
  const pop = overlay('pop', 'popover');
  const first = press(key('Escape', modal.element));
  assert.deepEqual(log, ['pop:escape'], 'popover above a modal receives Escape first');
  assert.equal(first.defaultPrevented, true);
  assert.equal(first.stopped, true, 'window-level listeners do not also react');
  pop.release();
  press(key('Escape', modal.element));
  assert.deepEqual(log, ['pop:escape', 'modal:escape']);
  modal.release();
}
// ── a modal that declines Escape still shields the layer below, and leaves the key unprevented ─
{
  reset();
  const lower = overlay('lower', 'modal');
  const sticky = overlay('sticky', 'modal', { closeOnEscape: () => false });
  const event = press(key('Escape', sticky.element));
  assert.deepEqual(log, []);
  assert.equal(event.defaultPrevented, false);
  sticky.release(); lower.release();
}
// ── composing, already-handled and non-Escape keys are ignored ────────────────────────────
{
  reset();
  const m = overlay('m', 'modal');
  press(key('Escape', m.element, { isComposing: true }));
  press(key('Escape', m.element, { defaultPrevented: true }));
  press(key('Enter', m.element));
  assert.deepEqual(log, []);
  m.release();
}
// ── a modal this stack does not manage (Confirm) keeps its own Escape; a popover does not defer ─
{
  reset();
  const confirm = el('confirm', { ariaModal: true });
  const anchor = el('anchor', { parent: confirm });
  const m = overlay('m', 'modal');
  press(key('Escape', anchor));
  assert.deepEqual(log, [], 'Escape inside an unmanaged dialog is left to that dialog');
  const p = overlay('p', 'popover', { restoreFocusTo: () => anchor });
  press(key('Escape', anchor));
  assert.deepEqual(log, ['p:escape'], 'a picker opened inside any dialog still closes on Escape');
  p.release(); m.release();
}
// ── focus: popover and menu return to their anchor on Escape; modal restores on release ───
{
  reset();
  const opener = el('opener'); opener.focus();
  const m = overlay('m', 'modal');
  const anchor = el('anchor'); anchor.focus();
  const menu = overlay('menu', 'menu', { restoreFocusTo: () => opener });
  const inside = el('inside', { parent: menu.element }); inside.focus();
  press(key('Escape', inside));
  assert.equal(doc.activeElement, opener, 'menu returns focus to its trigger on Escape');
  menu.release();
  m.release();
  assert.equal(doc.activeElement, opener, 'modal restores the element focused when it opened');
}
{
  // Modal restoration only when it was on top: a lower modal closing under a higher one must not steal focus.
  reset();
  const opener = el('opener'); opener.focus();
  const lower = overlay('lower', 'modal');
  const upperOpener = el('upperOpener'); upperOpener.focus();
  const upper = overlay('upper', 'modal');
  const inUpper = el('inUpper', { parent: upper.element }); inUpper.focus();
  lower.release();
  assert.equal(doc.activeElement, inUpper, 'closing a lower modal leaves focus in the top one');
  upper.release();
  assert.equal(doc.activeElement, upperOpener);
}
{
  // 'if-lost': an outside click that moved focus elsewhere keeps it there; lost focus is restored.
  reset();
  const anchor = el('anchor'); anchor.focus();
  const p = overlay('p', 'popover', { restoreFocusTo: () => anchor });
  const next = el('next'); next.focus();
  p.release();
  assert.equal(doc.activeElement, next, 'focus the user moved is not taken back');
  const q = overlay('q', 'popover', { restoreFocusTo: () => anchor });
  const inQ = el('inQ', { parent: q.element }); inQ.focus();
  q.element.remove();
  q.release();
  assert.equal(doc.activeElement, anchor, 'focus lost with the panel returns to the anchor');
}
// ── scroll lock is shared and released exactly once per modal; menus and popovers do not lock ─
{
  reset();
  doc.documentElement.style.overflow = 'clip';
  const a = overlay('a', 'modal'), b = overlay('b', 'drawer'), pop = overlay('pop', 'popover'), menu = overlay('menu', 'menu');
  assert.equal(doc.documentElement.style.overflow, 'hidden');
  pop.release(); menu.release();
  assert.equal(doc.documentElement.style.overflow, 'hidden', 'popover and menu release do not unlock a modal');
  a.release(); a.release();
  assert.equal(doc.documentElement.style.overflow, 'hidden', 'double release does not unlock the drawer early');
  b.release();
  assert.equal(doc.documentElement.style.overflow, 'clip', 'original inline overflow restored');
  const only = overlay('only', 'popover');
  assert.equal(doc.documentElement.style.overflow, 'clip');
  only.release();
}
// ── route changes ─────────────────────────────────────────────────────────────────────────
{
  reset();
  const modal = overlay('modal', 'modal');
  const pinned = overlay('pinned', 'modal', { routeScope: 'never' });
  const pop = overlay('pop', 'popover');
  const menu = overlay('menu', 'menu');
  dismissOverlaysForRoute('/workspace/customers?step=2', '/workspace/customers');
  assert.deepEqual(log, ['menu:route', 'pop:route'], 'query-only change closes popover and menu, not modals');
  log.length = 0;
  dismissOverlaysForRoute('/workspace/orders', '/workspace/customers');
  assert.deepEqual(log, ['menu:route', 'pop:route', 'modal:route'], 'a new path closes every overlay except a pinned one, top first');
  log.length = 0;
  dismissOverlaysForRoute(undefined, undefined);
  assert.deepEqual(log, ['menu:route', 'pop:route', 'modal:route'], 'unknown route cannot preserve a stale overlay or crash');
  assert.equal(pinned.element.isConnected, true);
  [menu, pop, pinned, modal].forEach(o => o.release());
}
// ── Tab: the top overlay is told, and a dialog under a picker is still trapped ────────────
{
  reset();
  const m = overlay('m', 'modal');
  const trigger = el('trigger', { parent: m.element }); trigger.focus();
  let tabs = 0;
  const p = overlay('p', 'popover', { onTab: () => { tabs++; } });
  const event = press(key('Tab', trigger));
  assert.equal(tabs, 1);
  assert.equal(event.defaultPrevented, true, 'empty dialog traps Tab (no tab stops)');
  const panelEvent = press(key('Tab', el('opt', { parent: p.element, popover: true })));
  assert.equal(panelEvent.defaultPrevented, false, 'focus inside a portalled picker is not pulled into the dialog');
  p.release(); m.release();
}
// ── introspection used by Modal ───────────────────────────────────────────────────────────
{
  reset();
  const a = overlay('a', 'modal'), b = overlay('b', 'modal');
  assert.equal(isTopOverlay(b.element), true);
  assert.equal(isTopOverlay(a.element), false);
  assert.equal(isOverlayElement(a.element), true);
  assert.equal(isOverlayElement(el('x')), false);
  b.release(); a.release();
}
assert.equal(overlayDepth(), 0);
delete globalThis.document;

// ── source contract: no surface keeps its own Escape listener, and tokens replace literals ─
const read = p => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const modal = read('src/components/ui/Modal.tsx');
const popover = read('src/components/ui/Popover.tsx');
const shell = read('src/components/WorkspaceShell.tsx');
for (const [name, source] of [['Modal', modal], ['Popover', popover], ['WorkspaceShell', shell]]) {
  assert.doesNotMatch(source, /addEventListener\(\s*['"]keydown['"]/, name + ' must not register its own keydown listener');
  assert.doesNotMatch(source, /Router\.events|useRouter\(\)\.events/, name + ' dismisses on route through the shared stack');
  assert.ok(has(source, 'useOverlay('), name + ' registers with the overlay stack');
}
assert.ok(has(shell, "kind: 'menu'") && has(shell, 'restoreFocusTo: () => profileTrigger.current'));
assert.ok(has(popover, "kind: 'popover'") && has(popover, "routeScope: 'any'"));
assert.doesNotMatch(shell, /z-index:\s*1[12]\d\d\s*[;}]/, 'Workspace Profile layers come from --z-menu / --z-menu-scrim');
assert.doesNotMatch(modal + shell, /env\(safe-area-inset/, 'safe areas come from --safe-* tokens');
// semantics stay with the surface
assert.ok(has(modal, 'role="dialog"') && has(modal, 'aria-modal="true"') && has(modal, 'aria-labelledby={titleId}'));
assert.ok(has(shell, 'aria-expanded={ profileOpen }') && has(shell, 'aria-controls={ profileOpen'));
assert.doesNotMatch(popover, /role="dialog"|role="listbox"|role="menu"/, 'Popover declares no role; the consumer does');
// Modal takes an optional initialFocus (ref or selector); SearchModal uses it instead of a 100ms timer.
assert.ok(has(modal, 'initialFocus?: React.RefObject<HTMLElement | null> | string;') && has(modal, "typeof initialFocus === 'string' ? panel.querySelector<HTMLElement>(initialFocus) : initialFocus?.current"), 'Modal supports initialFocus');
const searchModalSrc = read('src/components/SearchModal.tsx');
assert.ok(has(searchModalSrc, 'initialFocus={ inputRef }') && !/setTimeout\([^)]*inputRef\.current\?\.focus/.test(searchModalSrc), 'search input is focused via Modal initialFocus, not a timer');
// Global search shortcuts (/ and Ctrl+K) stand down while another overlay is open.
const shortcutsSrc = read('src/hooks/useKeyboardShortcuts.ts');
assert.ok(has(shortcutsSrc, "if (searchKey && (overlayDepth() > 0 || document.querySelector('dialog[open],[aria-modal=\"true\"]'))) return;"), 'search shortcuts skip when an overlay is open');
const tooltip = read('src/components/ui/InfoTooltip.tsx');
assert.ok(has(tooltip, 'Escape'), 'tooltip keeps its own dismissal; it is not a layer');
// ── migrated surfaces: one stack, no per-surface Escape listener or hand-rolled dialog ────
const surface = path => read(path);
for (const path of [
  'src/components/ws/customers/CustomerList.tsx', 'src/components/ws/customers/CustomerEditor.tsx',
  'src/components/workspace/pay/CollectLog.tsx', 'src/components/ui/KeyboardShortcuts.tsx',
  'src/components/SettingsGear.tsx', 'src/components/orders/OrderActionsMenu.tsx',
]) {
  const source = surface(path);
  const own = source.replace(/\buseKeyboardShortcutsModal[\s\S]*$/, '');
  // CustomerList keeps a window shortcut listener for search focus; it never handles Escape.
  if (!path.endsWith('CustomerList.tsx')) assert.doesNotMatch(own, /addEventListener\(\s*['"]keydown['"]/, path + ' leaves keydown to the overlay stack');
  // The order menu's search field keeps its local Escape-clears-the-query handler.
  if (!path.endsWith('OrderActionsMenu.tsx')) assert.doesNotMatch(own, /key\s*[!=]==\s*['"]Escape['"]/, path + ' leaves Escape to the overlay stack');
}
for (const path of [
  'src/components/ws/customers/CustomerList.tsx', 'src/components/ws/customers/CustomerEditor.tsx',
  'src/components/workspace/pay/CollectLog.tsx', 'src/components/ui/KeyboardShortcuts.tsx',
]) {
  const source = surface(path);
  assert.ok(has(source, "import Modal from '"), path + ' renders through ui/Modal');
  assert.ok(has(source, '<Modal '), path + ' mounts ui/Modal');
  assert.doesNotMatch(source, /aria-modal="true"/, path + ' does not hand-roll a modal dialog');
  assert.doesNotMatch(source, /lockScroll\(|unlockScroll\(/, path + ' leaves the scroll lock to the stack');
}
for (const path of ['src/components/SettingsGear.tsx', 'src/components/orders/OrderActionsMenu.tsx']) {
  const source = surface(path);
  assert.ok(has(source, 'useOverlay( open, {') && has(source, "kind: 'popover'") && has(source, "routeScope: 'any'"), path + ' registers as a popover');
  assert.ok(has(source, 'restoreFocusTo: () =>'), path + ' returns focus to its trigger through the stack');
  assert.ok(has(source, "document.addEventListener( 'mousedown'") || has(source, "document.addEventListener( 'pointerdown'"), path + ' keeps its own outside-press handling');
}
// Escape from an in-panel view backs out first, then closes the panel.
assert.ok(has(surface('src/components/SettingsGear.tsx'), 'if ( view ) setView( null ); else setOpen( false );'));
// An editor save in flight and a resend in flight keep their dialogs open.
assert.ok(has(surface('src/components/ws/customers/CustomerEditor.tsx'), 'closeOnEsc={!saving}'));
assert.ok(has(surface('src/components/workspace/pay/CollectLog.tsx'), 'closeOnEsc={!busy}'));
// The details drawer restyles Modal's own classes instead of owning a backdrop.
const customerCss = readFileSync('src/components/ws/customers/CustomerList.module.css', 'utf8');
assert.match(customerCss, /:global\(\.ui-modal-overlay\):has\(\.detailsRoot\)/);
assert.doesNotMatch(customerCss, /\.detailsBackdrop|\.detailsPanel/);
console.log('Overlay stack: top-only Escape, shared focus restoration, scroll lock, route dismissal, Tab trapping and no per-surface listeners passed.');
