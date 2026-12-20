import React, { useEffect } from 'react';
import Head from 'next/head';
import Link from 'next/link';

// Run before hydration on exported error documents. Never copy an old query
// or fragment to Home, or loop if the host serves this document at the root.
const homeScript = "if (location.pathname !== '/') location.replace('/')";

export default function NotFound() {
  useEffect( () => {
    // Next client-side transitions do not always execute inline head scripts.
    if ( window.location.pathname !== '/' ) window.location.replace( '/' );
  }, [] );

  return (
    <>
      <Head>
        <meta name="robots" content="noindex, follow" />
        <script dangerouslySetInnerHTML={ { __html: homeScript } } />
      </Head>
      <noscript><Link href="/">Visit WECARE.DIGITAL</Link></noscript>
    </>
  );
}
