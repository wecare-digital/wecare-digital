import React, { useCallback, useEffect, useRef, useState } from 'react';

/** Scrolling only: all selected data and chart inspection remain owned by the caller. */
export default function VayuLokForecastRail( { label, selected, children }: {
  label: string;
  selected: number | string | null;
  children: React.ReactNode;
} ) {
  const viewport = useRef<HTMLDivElement>( null );
  const [ edges, setEdges ] = useState( { previous: false, next: false } );
  const measure = useCallback( () => {
    const el = viewport.current;
    const first = el?.firstElementChild?.firstElementChild;
    const last = el?.firstElementChild?.lastElementChild;
    if ( !el || !first || !last ) return;
    const bounds = el.getBoundingClientRect();
    const a = first.getBoundingClientRect(), b = last.getBoundingClientRect();
    const rtl = getComputedStyle( el ).direction === 'rtl';
    const previous = rtl ? a.right > bounds.right + 2 : a.left < bounds.left - 2;
    const next = rtl ? b.left < bounds.left - 2 : b.right > bounds.right + 2;
    setEdges( old => old.previous === previous && old.next === next ? old : { previous, next } );
  }, [] );
  useEffect( () => {
    const el = viewport.current;
    if ( !el ) return;
    measure();
    if ( typeof ResizeObserver === 'undefined' ) return;
    const observer = new ResizeObserver( measure );
    observer.observe( el );
    if ( el.firstElementChild ) observer.observe( el.firstElementChild );
    return () => observer.disconnect();
  }, [ measure ] );
  useEffect( () => {
    const el = viewport.current;
    const active = el?.querySelector<HTMLElement>( '[aria-pressed="true"]' );
    if ( !el || !active ) return;
    const outer = el.getBoundingClientRect(), inner = active.getBoundingClientRect();
    const delta = inner.left < outer.left ? inner.left - outer.left : inner.right > outer.right ? inner.right - outer.right : 0;
    if ( delta ) el.scrollBy( { left: delta, behavior: 'auto' } );
    measure();
  }, [ selected, measure ] );
  const scroll = ( direction: -1 | 1 ) => {
    const el = viewport.current;
    if ( !el ) return;
    const sign = getComputedStyle( el ).direction === 'rtl' ? -1 : 1;
    el.scrollBy( { left: direction * sign * Math.max( 88, el.clientWidth * .8 ), behavior: window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ? 'auto' : 'smooth' } );
  };
  return (
    <div className="vl-forecast-rail" role="group" aria-label={ label }>
      <button type="button" className="vl-forecast-arrow" aria-label={ 'Previous ' + label.toLowerCase() } disabled={ !edges.previous } onClick={ () => scroll( -1 ) }><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg></button>
      <div ref={ viewport } className="vl-forecast-viewport" onScroll={ measure }>{ children }</div>
      <button type="button" className="vl-forecast-arrow" aria-label={ 'Next ' + label.toLowerCase() } disabled={ !edges.next } onClick={ () => scroll( 1 ) }><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg></button>
      <style jsx>{`
        .vl-forecast-rail{display:grid;grid-template-columns:44px minmax(0,1fr) 44px;gap:4px;align-items:center;min-width:0;max-width:100%}
        .vl-forecast-viewport{min-width:0;max-width:100%;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;scrollbar-width:thin;overscroll-behavior-inline:contain;padding:2px 0 8px}
        .vl-forecast-arrow{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:var(--public-brand-lime);color:var(--public-brand-green)}
        .vl-forecast-arrow:disabled{opacity:.35;cursor:default}
        .vl-forecast-arrow:not(:disabled):hover{background:var(--public-hover-surface)}
        .vl-forecast-arrow svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
        :global([dir=rtl]) .vl-forecast-arrow svg{transform:scaleX(-1)}
        @media(max-width:767px){.vl-forecast-rail{grid-template-columns:44px minmax(0,1fr) 44px}.vl-forecast-viewport{grid-column:1/-1;grid-row:1}.vl-forecast-arrow:first-child{grid-column:1;grid-row:2}.vl-forecast-arrow:last-child{grid-column:3;grid-row:2}}
      `}</style>
    </div>
  );
}
