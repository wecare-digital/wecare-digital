import React, { useEffect, useState } from 'react';
import { fetchNanoClimateReading } from './NanoClimateReadingClient';
import { parsePollenForecast } from './NanoClimateLive.helpers';
import type { PlaceState, PollenDay } from './NanoClimateLive.types';

type Status = 'idle' | 'loading' | 'ready' | 'unavailable';

function dayLabel( iso: string, index: number ): string {
  if ( index === 0 ) return 'Today';
  const [ y, m, d ] = iso.split( '-' ).map( Number );
  return new Date( Date.UTC( y, m - 1, d ) ).toLocaleDateString( 'en-IN', { weekday: 'short', day: 'numeric', timeZone: 'UTC' } );
}

/**
 * Pollen forecast strip. Loads only when `active` (the Forecast tab is visible), queues
 * through fetchNanoClimateReading, and treats every non-data outcome (unsupported region,
 * 4xx/5xx, rate limit, network) as a neutral "not available" state without console errors.
 */
const NanoClimatePollen: React.FC<{ place: PlaceState; active: boolean }> = ( { place, active } ) => {
  const [ state, setState ] = useState<{ key: string; status: Status; days: PollenDay[] }>( { key: '', status: 'idle', days: [] } );
  const isIndia = place.regionCode?.toUpperCase() === 'IN';
  const key = `${ place.lat },${ place.lng }`;

  useEffect( () => {
    // The pollen provider returns HTTP 400 INVALID_ARGUMENT for India (Pro SKU, unsupported region).
    // Skipping prevents wasted billable calls and preserves the visitor's daily gateway budget.
    if ( !active || isIndia || state.key === key ) return;
    const ac = new AbortController();
    queueMicrotask( () => { if ( !ac.signal.aborted ) setState( { key, status: 'loading', days: [] } ); } );
    void fetchNanoClimateReading( 'pollen_forecast', place, ac.signal )
      .then( async res => res.ok ? parsePollenForecast( await res.json() ) : [] )
      .then( days => { if ( !ac.signal.aborted ) setState( { key, status: days.length ? 'ready' : 'unavailable', days } ); } )
      .catch( () => { if ( !ac.signal.aborted ) setState( { key, status: 'unavailable', days: [] } ); } );
    return () => {
      ac.abort();
      // An aborted request never settles; reset so returning to the tab refetches.
      setState( prev => prev.key === key && prev.status === 'loading' ? { key: '', status: 'idle', days: [] } : prev );
    };
    // place is covered by key; state.key guards repeat loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ active, isIndia, key ] );

  const today = state.days[ 0 ];
  // Collapse the whole section when the provider has no data for this location.
  if ( isIndia || state.status === 'unavailable' ) return null;
  const advice = today?.types.find( t => t.advice.length )?.advice[ 0 ];
  return (
    <section className="vl-live-section nc-pollen" aria-labelledby="nc-pollen-title" aria-busy={ state.status === 'loading' }>
      <h2 id="nc-pollen-title" className="vl-live-section-title">Pollen</h2>
      { state.status === 'ready' && today ? <>
        <div className="nc-pollen-days" role="list">
          { state.days.map( ( day, i ) => <div className="nc-pollen-day" role="listitem" key={ day.date }>
            <strong>{ dayLabel( day.date, i ) }</strong>
            { day.types.map( t => <span key={ t.kind }>{ t.label } <b>{ t.value ?? '–' }</b> <small>{ t.category }</small></span> ) }
          </div> ) }
        </div>
        { advice && <p className="nc-pollen-note">{ advice }</p> }
      </> : <p role="status">{ state.status === 'loading' ? 'Loading pollen…' : '' }</p> }
      <style jsx>{`
        .nc-pollen-days{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px}
        .nc-pollen-day{display:flex;flex-direction:column;gap:4px;padding:12px;border:1px solid var(--public-border,#e8eed9);border-radius:12px;min-width:0}
        .nc-pollen-day span{display:flex;flex-wrap:wrap;gap:4px;font-size:max(14px,var(--public-phone-text-floor))}
        .nc-pollen-note{margin:10px 0 0;font-size:max(14px,var(--public-phone-text-floor))}
      `}</style>
    </section>
  );
};

export default NanoClimatePollen;
