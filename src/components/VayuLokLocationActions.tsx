import React, { useEffect, useState } from 'react';
import type { PlaceState, SearchResult } from './VayuLokLive.types';
import { bookmarkLabel, climateLocationRef, climateLocationResult, climateShareHash, CLIMATE_FAVOURITES_KEY, CLIMATE_RECENTS_KEY, readClimateBookmarks, writeClimateBookmarks, type ClimateBookmark, type ClimateMode } from './VayuLokLocationLinks';

const FAVOURITES_LIMIT = 8;
const RECENTS_LIMIT = 5;

export default function VayuLokLocationActions( { place, mode, enabled, onSelect }: {
  place: PlaceState; mode: ClimateMode; enabled: boolean; onSelect: ( result: SearchResult ) => void;
} ) {
  const [ ready, setReady ] = useState( false );
  const [ favourites, setFavourites ] = useState<ClimateBookmark[]>( [] );
  const [ recents, setRecents ] = useState<ClimateBookmark[]>( [] );
  const [ names, setNames ] = useState<Record<string, string>>( {} );
  const [ nickname, setNickname ] = useState( '' );
  const [ notice, setNotice ] = useState( '' );
  const [ manualLink, setManualLink ] = useState( '' );
  const ref = enabled ? climateLocationRef( place ) : null;
  useEffect( () => {
    setFavourites( readClimateBookmarks( CLIMATE_FAVOURITES_KEY, FAVOURITES_LIMIT ) );
    setRecents( readClimateBookmarks( CLIMATE_RECENTS_KEY, RECENTS_LIMIT ) );
    // The previous invisible recent list stored returned geocoded coordinates and names.
    // Replace that obsolete location-only key; never touch other site storage.
    try { window.localStorage.removeItem( 'vayulok_recent_places_v2' ); } catch { /* private browsing */ }
    setReady( true );
  }, [] );
  useEffect( () => {
    if ( !ready || !ref ) return;
    setNames( previous => ( { ...previous, [ref]: place.name } ) );
    setRecents( previous => [ { ref, label: '' }, ...previous.filter( item => item.ref !== ref ) ].slice( 0, RECENTS_LIMIT ) );
    setNotice( '' );
    setNickname( '' );
    setManualLink( '' );
  }, [ ready, ref, place.name ] );
  useEffect( () => {
    if ( ready ) writeClimateBookmarks( CLIMATE_RECENTS_KEY, recents );
  }, [ ready, recents ] );

  const saved = Boolean( ref && favourites.some( item => item.ref === ref ) );
  const displayName = ( item: ClimateBookmark, fallback: string ) => item.label || names[item.ref] || bookmarkLabel( item, fallback );
  const updateFavourites = ( next: ClimateBookmark[], message: string ) => {
    setFavourites( next );
    setNotice( writeClimateBookmarks( CLIMATE_FAVOURITES_KEY, next ) ? message : message + ' Storage unavailable; session only.' );
  };
  const toggleFavourite = () => {
    if ( !ref ) return;
    if ( saved ) { updateFavourites( favourites.filter( item => item.ref !== ref ), 'Location removed.' ); return; }
    if ( favourites.length >= FAVOURITES_LIMIT ) { setNotice( 'Remove a saved location before adding another (maximum 8).' ); return; }
    updateFavourites( [ ...favourites, { ref, label: nickname.trim().slice( 0, 80 ) } ], 'Location saved on this device.' );
    setNickname( '' );
  };
  const open = ( item: ClimateBookmark ) => {
    const result = climateLocationResult( item.ref );
    if ( result && item.ref !== ref ) onSelect( result );
  };
  const copyLocation = async () => {
    if ( !ref ) return;
    const hash = climateShareHash( ref, mode );
    if ( !hash ) return;
    const link = window.location.origin + '/atmos/nano-climate/' + hash;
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
      <div className="nc-location-action-row">
        <button type="button" disabled={ !ready || !ref } aria-pressed={ saved } onClick={ toggleFavourite }><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.6 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2-4.6-4.4 6.3-.9Z"/></svg>{ saved ? 'Saved' : 'Save location' }</button>
        <button type="button" disabled={ !ref } onClick={ () => { void copyLocation(); } }><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a4 4 0 0 0 6 1l4-4a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6-1l-4 4a4 4 0 0 0 6 6l2-2"/></svg>Copy location link</button>
      </div>
      <details>
        <summary>Saved &amp; recent locations ({ favourites.length } saved)</summary>
        { !saved && ref && <div className="nc-location-nickname"><label htmlFor="nc-location-nickname">Optional name for saved location</label><div><input id="nc-location-nickname" value={ nickname } maxLength={ 80 } onChange={ event => setNickname( event.target.value ) } placeholder="e.g. Home or office" /><button type="button" disabled={ !ready } onClick={ toggleFavourite }>Save</button></div></div> }
        <h3>Favourites</h3>
        { favourites.length ? <ul>{ favourites.map( ( item, index ) => <li key={ item.ref }><button type="button" aria-current={ item.ref === ref ? 'location' : undefined } disabled={ item.ref === ref } onClick={ () => open( item ) }>{ displayName( item, 'Saved location ' + ( index + 1 ) ) }</button><button className="nc-location-remove" type="button" aria-label={ 'Remove ' + displayName( item, 'saved location ' + ( index + 1 ) ) } onClick={ () => updateFavourites( favourites.filter( entry => entry.ref !== item.ref ), 'Location removed.' ) }>Remove</button></li> ) }</ul> : <p>No saved locations yet.</p> }
        <h3>Recent</h3>
        { recents.length ? <ul>{ recents.map( ( item, index ) => <li key={ item.ref }><button type="button" aria-current={ item.ref === ref ? 'location' : undefined } disabled={ item.ref === ref } onClick={ () => open( item ) }>{ displayName( item, 'Recent location ' + ( index + 1 ) ) }</button></li> ) }</ul> : <p>No recent locations yet.</p> }
        { recents.length > 0 && <button type="button" onClick={ () => { setRecents( [] ); setNotice( 'Recent locations cleared.' ); } }>Clear recent locations</button> }
        <p>Saved on this device only. Named Google places are reopened using their place IDs; a provider request may be needed to resolve them again.</p>
      </details>
      { notice && <p role="status">{ notice }</p> }
      { manualLink && <label className="nc-manual-link">Location link<input readOnly value={ manualLink } onFocus={ event => event.currentTarget.select() } /></label> }
      <style jsx>{`
        .nc-location-actions{display:grid;gap:4px;margin:0 0 12px;min-width:0;color:var(--public-body);font-size:var(--public-supporting-size)}
        .nc-location-action-row{display:flex;gap:4px 12px;flex-wrap:wrap}
        button,summary,input{font:inherit;max-width:100%;min-height:44px;box-sizing:border-box}
        button{display:inline-flex;gap:6px;align-items:center;justify-content:flex-start;border:0;background:transparent;color:var(--public-brand-green);padding:6px 8px;border-radius:6px;font-weight:600;cursor:pointer;overflow-wrap:anywhere;text-align:start;min-width:44px}
        button:hover:not(:disabled){background:var(--public-hover-surface)}
        button:disabled{cursor:default;color:var(--public-muted)}
        button[aria-pressed=true] svg{fill:var(--public-brand-lime)}
        button:focus-visible,summary:focus-visible,input:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px}
        svg{width:18px;height:18px;flex:0 0 18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
        summary{padding:12px 0;cursor:pointer;color:var(--public-brand-green);font-weight:600}
        details{border-top:1px solid var(--public-hairline)}
        h3{font-size:var(--public-supporting-size);margin:12px 0 4px;color:var(--public-heading)}
        p{margin:4px 0;color:var(--public-body);font-size:var(--public-meta-size);overflow-wrap:anywhere}
        ul{list-style:none;margin:0;padding:0}
        li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 8px;border-bottom:1px solid var(--public-hairline)}
        li>button:first-child{flex:1 1 100px;min-width:0}
        .nc-location-remove{font-size:var(--public-meta-size)}
        .nc-location-nickname,.nc-manual-link{display:grid;gap:4px;min-width:0}
        .nc-location-nickname>div{display:flex;gap:8px;flex-wrap:wrap}
        input{border:1px solid var(--public-hairline);border-radius:6px;padding:8px;color:var(--public-body);background:var(--public-bg);min-width:0;width:100%}
        .nc-location-nickname input{flex:1 1 120px}
        @media(max-width:279px){.nc-location-action-row>button{flex-basis:100%}}
      `}</style>
    </div>
  );
}
