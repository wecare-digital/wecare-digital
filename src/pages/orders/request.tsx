import Head from 'next/head';
import Link from 'next/link';
import React, { useEffect } from 'react';
import PageMeta from '../../components/PageMeta';
import { selectedOrderNumberFromHash, paidOrderCheckoutHref, paidOrderServiceFromHash } from '../../lib/orderRequestSelection';

/** Compatibility only: the authenticated form now lives inside /checkout/. */
export default function LegacyOrderRequestPage (): React.ReactElement {
  useEffect( () => {
    const number = selectedOrderNumberFromHash( window.location.hash );
    window.location.replace( number ? paidOrderCheckoutHref( number, paidOrderServiceFromHash( window.location.hash ) ) : '/orders/' );
  }, [] );
  return <>
    <PageMeta title="Submit Request" description="Submit a request for your order." path="/orders/request/" />
    <Head><meta name="robots" content="noindex, nofollow" key="robots" /></Head>
    <main style={ { padding: 'calc(156px + var(--safe-top,0px)) 16px 32px' } }>
      <h1>Submit Request</h1>
      <p role="status">Opening checkout…</p>
      <Link href="/orders/">Back to orders</Link>
    </main>
  </>;
}
