import React, { useCallback, useEffect, useRef, useState } from 'react';

/** Scrolling only: all selected data and chart inspection remain owned by the caller. */
export default function VayuLokForecastRail( { label, selected, children }: {
  label: string;
  selected: number | string | null;
  children: React.ReactNode;
} ) {
  const viewport = useRef<HTMLDivElement>( null );
  const [ edges, setEdges ] = useState( { previous: false, next: false } );
  const [ progress, setProgress ] = useState( 0 );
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
    const travel = el.scrollWidth - el.clientWidth;
    setProgress( travel > 0 ? Math.max( 0, Math.min( 100, Math.abs( el.scrollLeft ) / travel * 100 ) ) : 100 );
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
      <div className="vl-forecast-nav">
        <button type="button" className="vl-forecast-arrow" aria-label={ 'Previous ' + label.toLowerCase() } disabled={ !edges.previous } onClick={ () => scroll( -1 ) }><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg></button>
        <button type="button" className="vl-forecast-arrow" aria-label={ 'Next ' + label.toLowerCase() } disabled={ !edges.next } onClick={ () => scroll( 1 ) }><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg></button>
      </div>
      <div ref={ viewport } className="vl-forecast-viewport" tabIndex={ 0 } aria-label={ label } onScroll={ measure }>{ children }</div>
      <div className="vl-forecast-progress" aria-hidden="true"><span style={ { width: progress + '%' } } /></div>
      <style jsx>{`
        .vl-forecast-rail{display:flex;flex-direction:column;gap:8px;min-width:0;max-width:100%;margin:8px 0 0}
        .vl-forecast-nav{display:flex;justify-content:flex-end;gap:8px}
        .vl-forecast-viewport{min-width:0;width:100%;max-width:100%;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scrollbar-color:var(--public-brand-lime) white;scrollbar-width:thin;overscroll-behavior-inline:contain;padding:4px 2px 12px}
        .vl-forecast-arrow{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:var(--public-brand-lime);color:var(--public-brand-green);flex:none}
        .vl-forecast-arrow:disabled{opacity:.6;cursor:default}
        .vl-forecast-arrow:not(:disabled):hover{background:var(--public-lime-tint)}
        .vl-forecast-arrow svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
        :global([dir=rtl]) .vl-forecast-arrow svg{transform:scaleX(-1)}
        .vl-forecast-progress{height:6px;border-radius:99px;background:var(--public-lime-tint);overflow:hidden}
        .vl-forecast-progress>span{display:block;height:100%;background:var(--public-brand-lime);border-radius:99px}
        .vl-forecast-viewport:focus-visible,.vl-forecast-arrow:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
      `}</style>
    </div>
  );
}
