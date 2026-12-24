import React, { useEffect, useId, useRef, useState } from 'react';
import type { AirState } from './NanoClimateLive.types';
import Button from './ui/Button';

export default function NanoClimatePollutantInfo( { pollutant }: { pollutant: AirState['pollutants'][number] } ) {
  const id = useId();
  const root = useRef<HTMLSpanElement>( null );
  const [ open, setOpen ] = useState( false );
  const [ hovered, setHovered ] = useState( false );
  const visible = open || hovered;
  useEffect( () => {
    if ( !visible ) return;
    const outside = ( event: PointerEvent ) => { if ( !root.current?.contains( event.target as Node ) ) { setOpen( false ); setHovered( false ); } };
    const escape = ( event: KeyboardEvent ) => { if ( event.key === 'Escape' ) { setOpen( false ); setHovered( false ); } };
    document.addEventListener( 'pointerdown', outside );
    document.addEventListener( 'keydown', escape );
    return () => { document.removeEventListener( 'pointerdown', outside ); document.removeEventListener( 'keydown', escape ); };
  }, [ visible ] );
  return (
    <span className="vl-pinfo" ref={ root } onPointerEnter={ e => { if ( e.pointerType === 'mouse' ) setHovered( true ); } } onPointerLeave={ () => setHovered( false ) }>
      <Button data-wcs="components-nanoclimatepollutantinfo" variant="bare" aria-label={ 'About ' + pollutant.label } aria-expanded={ visible } aria-controls={ id } onClick={ () => { setOpen( !open ); setHovered( false ); } }><span aria-hidden="true">i</span></Button>
      <span id={ id } className={ visible ? 'vl-ptip is-open' : 'vl-ptip' } role="region" aria-label={ pollutant.label + ' information' }>
        <strong>{ pollutant.fullName || pollutant.label }</strong>
        { pollutant.sources && <span><b>Sources: </b>{ pollutant.sources }</span> }
        { pollutant.effects && <span><b>Health effects: </b>{ pollutant.effects }</span> }
        { !pollutant.sources && !pollutant.effects && <span>No additional data</span> }
      </span>
      <style jsx>{`
        .vl-pinfo{position:relative;grid-area:info;justify-self:end;display:inline-flex;min-width:44px;min-height:44px}
        .vl-pinfo button{border:0;border-radius:50%;background:transparent;min-width:44px;min-height:44px;color:var(--green);display:grid;place-items:center;padding:0;cursor:pointer} .vl-pinfo :global(button[data-wcs="components-nanoclimatepollutantinfo"]){border:0;border-radius:50%;background:transparent;min-width:44px;min-height:44px;color:var(--green);display:grid;place-items:center;padding:0;cursor:pointer}
        .vl-pinfo button>span{display:grid;place-items:center;border:0;background:var(--lime);border-radius:50%;width:20px;height:20px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600} .vl-pinfo :global(button[data-wcs="components-nanoclimatepollutantinfo"])>span{display:grid;place-items:center;border:0;background:var(--lime);border-radius:50%;width:20px;height:20px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600}
        .vl-pinfo button:hover>span,.vl-pinfo button:focus-visible>span,.vl-pinfo button[aria-expanded=true]>span{background:var(--lime);border-color:var(--lime)} .vl-pinfo :global(button[data-wcs="components-nanoclimatepollutantinfo"]:hover)>span, .vl-pinfo :global(button[data-wcs="components-nanoclimatepollutantinfo"]:focus-visible)>span, .vl-pinfo :global(button[data-wcs="components-nanoclimatepollutantinfo"][aria-expanded=true])>span{background:var(--lime);border-color:var(--lime)}
        .vl-pinfo button:focus-visible{outline:2px solid var(--green);outline-offset:1px} .vl-pinfo :global(button[data-wcs="components-nanoclimatepollutantinfo"]:focus-visible){outline:2px solid var(--green);outline-offset:1px}
        .vl-ptip{box-sizing:border-box;display:none;position:absolute;inset-inline-end:0;top:100%;z-index:40;width:min(220px,calc(100vw - 36px));max-height:50vh;overflow:auto;border-radius:var(--radius-lg);padding:14px;background:var(--public-bg,#fff);color:var(--public-body);box-shadow:0 6px 18px rgba(26,26,26,.16);font-size:max(var(--public-meta-size),var(--public-phone-text-floor));line-height:1.45;overflow-wrap:anywhere;text-align:start}
        .vl-ptip>strong{display:block;color:var(--public-brand-green);font-weight:600;margin-bottom:6px}
        .vl-ptip>span{display:block;margin-top:6px}
        .vl-ptip.is-open{display:block}
        @media(max-width:1100px){.vl-pinfo .vl-ptip{position:fixed;inset:auto max(16px,var(--safe-right,0px)) max(16px,var(--safe-bottom,0px)) max(16px,var(--safe-left,0px));width:auto;max-width:360px;z-index:2000}}
        @media(min-width:1101px){:global(.vl-live-environment-details .vl-live-air-pollutant-row:first-child) .vl-ptip{inset-inline-end:auto;inset-inline-start:0}}
      `}</style>
    </span>
  );
}
