import React, { useEffect, useState } from 'react';

/** An offline hint, not a network preflight or a cached transaction fallback. */
export default function PublicOfflineStatus(): React.ReactElement {
  const [ offline, setOffline ] = useState( false );
  useEffect( () => {
    const sync = () => setOffline( navigator.onLine === false );
    sync();
    window.addEventListener( 'online', sync );
    window.addEventListener( 'offline', sync );
    return () => {
      window.removeEventListener( 'online', sync );
      window.removeEventListener( 'offline', sync );
    };
  }, [] );
  return <>
    <div role={ offline ? 'status' : undefined } aria-live="polite" aria-atomic="true" className="public-offline-status">{ offline ? 'You are offline. Reconnect before submitting a request or payment.' : null }</div>
    <style jsx>{`
      .public-offline-status:not(:empty){
        box-sizing:border-box;width:100%;max-width:var(--public-content-max);margin:0 auto;
        padding:8px var(--public-responsive-gutter);
        padding-left:var(--public-safe-gutter-left);padding-right:var(--public-safe-gutter-right);
        font-family:var(--font-sans);font-size:var(--public-supporting-size);
        line-height:1.5;color:var(--public-heading);background:var(--public-home-surface);
        overflow-wrap:anywhere;
      }
    `}</style>
  </>;
}
