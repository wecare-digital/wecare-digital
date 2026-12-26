/**
 * The brand mouse pointer: one flat lime piece with a thin dark green edge, meeting at the hotspot.
 * Over anything clickable it parts into its two arms, and a ring pulses on press.
 *
 * It only ever replaces a real mouse pointer, and only once that mouse has moved, so touch screens,
 * forced-colours users and anyone without this script keep the system cursor. Text fields, disabled
 * controls, frames and modal dialogs keep the system cursor too.
 */
const HOST = 'wc-cursor';
const ON = 'wc-cursor-on';
const CLICKABLE = 'a[href],button:not(:disabled),summary,label[for],select,[role="button"],[role="link"],[role="tab"],[role="option"],[role="menuitem"]';
const NATIVE = 'input,textarea,select,iframe,dialog,[contenteditable]:not([contenteditable="false"]),:disabled,[aria-disabled="true"]';

const TOP = 'M8 8H70A19 19 0 0 1 70 46H46Z';
const SIDE = 'M8 8L46 46V70A19 19 0 0 1 8 70Z';
// Both edges are drawn under both fills, so the two arms read as one piece until they part.
const arms = (layer: string) => `<path class="wc-top ${layer}" d="${TOP}"/><path class="wc-side ${layer}" d="${SIDE}"/>`;
const SVG = `<svg width="24" height="24" viewBox="0 0 96 96" focusable="false">
<circle class="wc-ring" cx="8" cy="8" r="40" fill="none" stroke-width="6"/>${arms('wc-edge')}${arms('wc-fill')}</svg>`;

const CSS = `
html.${ON},html.${ON} *{cursor:none!important}
html.${ON} :is(input,textarea,[contenteditable]:not([contenteditable="false"])){cursor:text!important}
html.${ON} :is(input[type="button"],input[type="submit"],input[type="checkbox"],input[type="radio"],input[type="range"],input[type="file"],select,iframe,dialog,dialog *){cursor:auto!important}
html.${ON} :is(:disabled,[aria-disabled="true"]){cursor:not-allowed!important}
#${HOST}{position:fixed;left:0;top:0;width:24px;height:24px;pointer-events:none;z-index:2147483647;display:none}
#${HOST} svg{display:block;overflow:visible;margin:-2px 0 0 -2px}
#${HOST} path{stroke-linejoin:round}
#${HOST} .wc-edge{fill:#1a3a2a;stroke:#1a3a2a;stroke-width:12}
#${HOST} .wc-fill{fill:#d1f470;stroke:#d1f470;stroke-width:1}
#${HOST} .wc-ring{opacity:0;stroke:#1a3a2a;transform-origin:8px 8px}
#${HOST}[data-open] .wc-top{transform:translateX(14px)}
#${HOST}[data-open] .wc-side{transform:translateY(14px)}
@media(prefers-reduced-motion:no-preference){
#${HOST} .wc-top,#${HOST} .wc-side{transition:transform .2s ease}
#${HOST}[data-press] .wc-ring{animation:wc-ring .5s ease-out}
}
@keyframes wc-ring{from{opacity:1;transform:scale(.2)}to{opacity:0;transform:scale(1.2)}}`;

export function initBrandCursor(): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mouse = window.matchMedia('(hover: hover) and (pointer: fine) and (forced-colors: none)');
  const root = document.documentElement;
  const style = document.createElement('style');
  style.textContent = CSS;
  const host = document.createElement('div');
  host.id = HOST;
  host.setAttribute('aria-hidden', 'true');
  host.innerHTML = SVG;
  document.head.appendChild(style);
  document.body.appendChild(host);

  const hide = () => { host.style.display = 'none'; root.classList.remove(ON); };
  const move = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || !mouse.matches) { hide(); return; }
    const target = event.target instanceof Element ? event.target : null;
    root.classList.add(ON);
    if (target?.closest(NATIVE)) { host.style.display = 'none'; return; }
    host.style.display = 'block';
    host.style.transform = `translate3d(${event.clientX}px,${event.clientY}px,0)`;
    host.toggleAttribute('data-open', Boolean(target?.closest(CLICKABLE)));
  };
  const down = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') { hide(); return; }
    host.removeAttribute('data-press');
    void host.offsetWidth; // restart the ring on a quick second press
    host.setAttribute('data-press', '');
  };
  // Leaving the window, or entering a frame, sends no further moves here.
  const out = (event: PointerEvent) => {
    if (!event.relatedTarget || event.relatedTarget instanceof HTMLIFrameElement) host.style.display = 'none';
  };
  document.addEventListener('pointermove', move, { passive: true });
  document.addEventListener('pointerdown', down, { passive: true });
  document.addEventListener('pointerout', out, { passive: true });
  mouse.addEventListener('change', hide);
  return () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerdown', down);
    document.removeEventListener('pointerout', out);
    mouse.removeEventListener('change', hide);
    hide();
    host.remove();
    style.remove();
  };
}
