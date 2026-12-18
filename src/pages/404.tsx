import { buildPageTitle } from '../lib/page-title';
import React, { useEffect } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import BrandBadge from '../components/BrandBadge';

const NotFound: React.FC = () => {
  useEffect( () => {
    // Most missing public pages hand visitors back to Home. The retired
    // Elsewhere product and missing Shop detail URLs remain real 404s with no browser redirect.
    // Use a full document navigation: a static 404 may have no matching Next route.
    // The root guard avoids a redirect loop if the homepage itself ever fails.
    const pathname = window.location.pathname.replace( /\/+$/, '' ) || '/';
    if ( pathname !== '/' && pathname !== '/elsewhere/air' && pathname !== '/relay-os' && pathname !== '/sutra' && !pathname.startsWith( '/shop/' ) ) window.location.replace( '/' );
  }, [] );

  // Amplify still serves this document with HTTP 404 for missing URLs.
  // Keep the noindex and a working link for clients without JavaScript.
  return (
    <>
      <Head>
        <title>{ buildPageTitle( 'Page not found' ) }</title>
        <meta name="robots" content="noindex, follow" />
      </Head>
      <main style={ { maxWidth: 680, margin: '80px auto', padding: '24px' } }>
        <BrandBadge label="Page not found" publisher />
        <h1>Page not found</h1>
        <p>This page is no longer available.</p>
        <Link href="/">Visit WECARE.DIGITAL</Link>
      </main>
    </>
  );
};

export default NotFound;
