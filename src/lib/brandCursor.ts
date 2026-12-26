/**
 * The brand mouse pointer: two rounded arms meeting at the hotspot, coloured by the five Shop card
 * slots in turn, inside a lime border with a thin dark green edge so it also reads on white. The arms open over anything clickable and a ring pulses on press.
 *
 * It only ever replaces a real mouse pointer, and only once that mouse has moved, so touch screens,
 * forced-colours users and anyone without this script keep the system cursor. Text fields, disabled
 * controls, frames and modal dialogs keep the system cursor too.
 */
const HOST = 'wc-cursor';
const ON = 'wc-cursor-on';
const CLICKABLE = 'a[href],button:not(:disabled),summary,label[for],select,[role="button"],[role="link"],[role="tab"],[role="option"],[role="menuitem"]';
const NATIVE = 'input,textarea,select,iframe,dialog,[contenteditable]:not([contenteditable="false"]),:disabled,[aria-disabled="true"]';

const SVG = `<svg width="34" height="34" viewBox="0 0 96 96" focusable="false">
<circle class="wc-ring" cx="8" cy="8" r="40" fill="none" stroke-width="6"/>
<path class="wc-top" d="M8 8H70A19 19 0 0 1 70 46H46Z"/>
<path class="wc-side" d="M8 8L46 46V70A19 19 0 0 1 8 70Z"/></svg>`;

// [light arm, strong arm] per Shop card slot: amber, purple, green, blue, lime.
const SLOTS = [['#f8d477', '#dba32b'], ['#d8b8f7', '#a97de2'], ['#acdf9e', '#65ac71'], ['#93c5fd', '#6ba1e6'], ['#d1f470', '#97bc37']];
const cycle = (name: string, arm: number) => `@keyframes ${name}{${SLOTS.map((c, i) => `${i * 20}%,${i * 20 + 14}%{fill:${c[arm]}}`).join('')}100%{fill:${SLOTS[0][arm]}}}`;

const CSS = `
html.${ON},html.${ON} *{cursor:none!important}
html.${ON} :is(input,textarea,[contenteditable]:not([contenteditable="false"])){cursor:text!important}
html.${ON} :is(input[type="button"],input[type="submit"],input[type="checkbox"],input[type="radio"],input[type="range"],input[type="file"],select,iframe,dialog,dialog *){cursor:auto!important}
html.${ON} :is(:disabled,[aria-disabled="true"]){cursor:not-allowed!important}
#${HOST}{position:fixed;left:0;top:0;width:34px;height:34px;pointer-events:none;z-index:2147483647;display:none}
#${HOST} svg{display:block;overflow:visible;margin:-3px 0 0 -3px;filter:drop-shadow(0 0 1px #1a3a2a) drop-shadow(0 0 1px #1a3a2a)}
#${HOST} path{stroke:#d1f470;stroke-width:12;stroke-linejoin:round;paint-order:stroke}
#${HOST} .wc-top{fill:${SLOTS[0][0]}}
#${HOST} .wc-side{fill:${SLOTS[0][1]}}
#${HOST} .wc-ring{opacity:0;stroke:${SLOTS[1][1]};transform-origin:8px 8px}
#${HOST}[data-open] .wc-top{transform:translateX(14px)}
#${HOST}[data-open] .wc-side{transform:translateY(14px)}
@media(prefers-reduced-motion:no-preference){
#${HOST} .wc-top{animation:wc-top 10s ease-in-out infinite;transition:transform .2s ease}
#${HOST} .wc-side{animation:wc-side 10s ease-in-out infinite;transition:transform .2s ease}
#${HOST}[data-press] .wc-ring{animation:wc-ring .5s ease-out}
}
${cycle('wc-top', 0)}
${cycle('wc-side', 1)}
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
