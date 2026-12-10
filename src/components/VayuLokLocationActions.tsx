import React, { useEffect, useState } from 'react';
import type { PlaceState } from './VayuLokLive.types';
import { climateLocationRef, climateShareUrl, CLIMATE_FAVOURITES_KEY, CLIMATE_RECENTS_KEY, type ClimateMode } from './VayuLokLocationLinks';
import Button from './ui/Button';

/** One icon-only copy action. Sharing is explicit and does not save a location. */
export default function VayuLokLocationActions( { place, mode, enabled, showShare = true, children, detail }: {
  place: PlaceState; mode: ClimateMode; enabled: boolean; showShare?: boolean; children: React.ReactNode; detail?: React.ReactNode;
} ) {
  const [ notice, setNotice ] = useState( '' );
  const [ manualLink, setManualLink ] = useState( '' );
  const ref = enabled && showShare ? climateLocationRef( place ) : null;
  useEffect( () => {
    // Retire only the previous Nano Climate location-history features.
    try {
      for ( const key of [ CLIMATE_FAVOURITES_KEY, CLIMATE_RECENTS_KEY, 'vayulok_recent_places_v2' ] ) window.localStorage.removeItem( key );
    } catch { /* private browsing or unavailable storage */ }
  }, [] );
  useEffect( () => () => { setNotice( '' ); setManualLink( '' ); }, [ ref, mode ] );

  const copyLocation = async () => {
    if ( !ref ) return;
    const link = climateShareUrl( ref, mode );
    if ( !link ) return;
    try {
      if ( !navigator.clipboard?.writeText ) throw new Error( 'Clipboard unavailable' );
      await navigator.clipboard.writeText( link );
      setNotice( 'Location link copied.' );
      setManualLink( '' );
    } catch {
      setManualLink( link );
      setNotice( 'Copy the location link below.' );
    }
  };
  return (
    <div className="nc-location-actions">
      <div className="nc-location-title">
        <div className="nc-location-copy">{ children }</div>
        { showShare && <Button data-wcs="components-vayuloklocationactions" variant="bare" className="nc-location-share" aria-label="Copy location link" title="Copy location link" disabled={ !ref } onClick={ () => { void copyLocation(); } }>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10 13a4 4 0 0 0 6 1l4-4a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6-1l-4 4a4 4 0 0 0 6 6l2-2"/></svg>
        </Button> }
      </div>
      { detail && <div className="nc-location-detail">{ detail }</div> }
      { notice && <span className="nc-location-notice" role="status">{ notice }</span> }
      { manualLink && <label className="nc-manual-link">Location link<input readOnly value={ manualLink } onFocus={ event => event.currentTarget.select() } /></label> }
      <style jsx>{`
        .nc-location-actions{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:0;min-width:0;width:fit-content;max-width:100%;color:var(--public-body)}
        .nc-location-title{display:flex;align-items:center;gap:4px;min-width:0;max-width:100%}
        .nc-location-copy,.nc-location-detail{min-width:0;max-width:100%;overflow-wrap:anywhere}
        .nc-location-detail{margin-top:0}
        .nc-location-share{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:0;border-radius:var(--public-hover-radius);background:transparent;color:var(--public-brand-green);cursor:pointer} :global([data-wcs="components-vayuloklocationactions"].nc-location-share){display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:0;border-radius:var(--public-hover-radius);background:transparent;color:var(--public-brand-green);cursor:pointer}
        @media(hover:hover) and (pointer:fine){.nc-location-share:hover:not(:disabled){background:var(--public-hover-surface)}}
        .nc-location-share:disabled{cursor:default;color:var(--public-muted);opacity:.55} :global([data-wcs="components-vayuloklocationactions"].nc-location-share:disabled){cursor:default;color:var(--public-muted);opacity:.55}
        .nc-location-share:focus-visible,input:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px} :global([data-wcs="components-vayuloklocationactions"].nc-location-share:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:-2px}
        svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
        .nc-location-notice,.nc-manual-link{grid-column:1/-1;font-size:var(--public-meta-size);line-height:1.45;overflow-wrap:anywhere;min-width:0;margin:4px 0 0}
        .nc-manual-link{display:grid;gap:4px}
        input{box-sizing:border-box;min-height:44px;width:100%;min-width:0;max-width:100%;border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);font:inherit;padding:6px;background:transparent;color:var(--public-body)}
        @media(max-width:220px){.nc-location-title{flex-wrap:wrap}}
      `}</style>
    </div>
  );
}
