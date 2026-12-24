import React, { useEffect, useRef, useState } from 'react';
import type { WeatherAlertRow } from './NanoClimateLive.types';
import { apiTimestamp } from './NanoClimateLive.helpers';
import { OMIT_GOOGLE_ATTRIBUTION } from '../lib/googleAttributionPresentation';
import Button from './ui/Button';

/** Session-only notifications for official alerts already returned by the current page.
 * No service worker, subscription, background polling, new API or persistent alert storage.
 */
export function activeNotificationAlerts( alerts: readonly WeatherAlertRow[], now: number ) {
  if ( !Number.isFinite( now ) ) return [];
  return alerts.filter( alert => {
    const start = apiTimestamp( alert.startTime ), expires = apiTimestamp( alert.expires );
    return Boolean( alert.id && alert.title && ( alert.source || alert.sourcePublisher ) )
      && Number.isFinite( start ) && Number.isFinite( expires ) && start <= now && now < expires;
  } );
}

export default function NanoClimateSessionAlerts( { active, place, locationKey, alerts, now }: {
  active: boolean; place: string; locationKey: string; alerts: WeatherAlertRow[]; now: number | null;
} ) {
  const [ enabled, setEnabled ] = useState( false );
  const [ notice, setNotice ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const seen = useRef( new Set<string>() );
  const toggle = async () => {
    if ( enabled ) { setEnabled( false ); setNotice( 'Session notifications off.' ); return; }
    if ( busy ) return;
    if ( typeof Notification === 'undefined' || !window.isSecureContext ) {
      setNotice( 'Browser notifications are unavailable. Warnings remain visible on this page.' ); return;
    }
    setBusy( true );
    try {
      const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if ( permission !== 'granted' ) { setNotice( 'Notification permission not granted. Warnings remain visible here.' ); return; }
      setEnabled( true ); setNotice( 'Notifications enabled while this page is open.' );
    } catch { setNotice( 'Browser notifications are unavailable.' ); }
    finally { setBusy( false ); }
  };
  useEffect( () => {
    if ( !active || !enabled || now === null || typeof Notification === 'undefined' || Notification.permission !== 'granted' ) return;
    const unseen = activeNotificationAlerts( alerts, now ).filter( alert => !seen.current.has( locationKey + ':' + alert.id ) );
    if ( !unseen.length ) return;
    const first = unseen[0];
    try {
      const source = first.sourcePublisher || first.source || '';
      const notification = new Notification( 'Nano Climate · ' + place, {
        body: first.title + ' — ' + source + ( unseen.length > 1 ? ' (+ ' + ( unseen.length - 1 ) + ' more; see the page)' : '' ) + '.' + ( OMIT_GOOGLE_ATTRIBUTION ? '' : ' Weather data from Google Maps.' ),
        tag: 'nano-climate-weather-' + locationKey,
      } );
      notification.onclick = () => { window.focus(); notification.close(); };
      for ( const alert of unseen ) seen.current.add( locationKey + ':' + alert.id );
    // A thrown Notification constructor must switch the toggle off immediately; this is a failure path, not a render-driven sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    } catch { setEnabled( false ); setNotice( 'This browser cannot show session notifications. Read warnings on this page.' ); }
  }, [ active, enabled, place, locationKey, alerts, now ] );
  if ( !active ) return null;
  return <details className="nc-session-alerts">
    <summary>Weather notifications</summary>
    <Button data-wcs="components-nanoclimatesessionalerts" variant="secondary" aria-pressed={ enabled } disabled={ busy } onClick={ () => { void toggle(); } }>{ enabled ? 'Turn off session notifications' : 'Notify me during this session' }</Button>
    <p>Optional browser notifications for dated official alerts already loaded here. No background monitoring or new requests; closing this page ends the session. Always read the official warnings.</p>
    { notice && <p role="status">{ notice }</p> }
    <style jsx>{`
      .nc-session-alerts{border-bottom:1px solid var(--public-hairline);margin:0 0 8px;color:var(--public-body);font-size:var(--public-supporting-size)}
      summary{min-height:44px;padding:10px 0;box-sizing:border-box;font-weight:600;cursor:pointer;color:var(--public-brand-green)}
      summary:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
      p{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));line-height:1.5;margin:6px 0;overflow-wrap:anywhere}
    `}</style>
  </details>;
}
