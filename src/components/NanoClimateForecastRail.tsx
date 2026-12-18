import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PublicProgressSlider } from './PublicProgress';

/** Scroll the forecast independently of its selected reading. The native range is
 * both keyboard-accessible and draggable, and replaces redundant arrow controls. */
export default function NanoClimateForecastRail( { label, selected, children }: {
  label: string;
  selected: number | string | null;
  children: React.ReactNode;
} ) {
  const viewport = useRef<HTMLDivElement>( null );
  const [ progress, setProgress ] = useState( 0 );
  const [ canScroll, setCanScroll ] = useState( false );
  const measure = useCallback( () => {
    const el = viewport.current;
    if ( !el ) return;
    const travel = Math.max( 0, el.scrollWidth - el.clientWidth );
    setCanScroll( travel > 1 );
    setProgress( travel > 1 ? Math.max( 0, Math.min( 100, Math.abs( el.scrollLeft ) / travel * 100 ) ) : 100 );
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
  const scroll = ( value: number ) => {
    const el = viewport.current;
    if ( !el ) return;
    const sign = getComputedStyle( el ).direction === 'rtl' ? -1 : 1;
    setProgress( value );
    el.scrollLeft = sign * Math.max( 0, el.scrollWidth - el.clientWidth ) * value / 100;
  };
  return (
    <div className="vl-forecast-rail" role="group" aria-label={ label }>
      <div ref={ viewport } className="vl-forecast-viewport" tabIndex={ 0 } aria-label={ label } onScroll={ measure }>{ children }</div>
      <PublicProgressSlider className="vl-forecast-progress" value={ Math.round( progress ) } disabled={ !canScroll } hideWhenDisabled onChange={ scroll } aria-label={ 'Scroll ' + label.toLowerCase() } valueText={ Math.round( progress ) + '%' } />
      <style jsx>{`
        .vl-forecast-rail{display:flex;flex-direction:column;gap:0;min-width:0;max-width:100%;margin:8px 0 0}
        .vl-forecast-viewport{min-width:0;width:100%;max-width:100%;overflow-x:auto;overflow-y:hidden;scroll-snap-type:none;scrollbar-width:none;overscroll-behavior-inline:contain;padding:4px 2px 6px}
        .vl-forecast-viewport::-webkit-scrollbar{display:none}
        .vl-forecast-viewport:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
      `}</style>
    </div>
  );
}
