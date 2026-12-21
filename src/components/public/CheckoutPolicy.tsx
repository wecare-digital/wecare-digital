import React, { createContext, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/router';

type PaymentPolicy = '/checkout/status' | '/checkout/success' | null;
const CurrentPolicy = createContext<PaymentPolicy>( null );
const SetPolicy = createContext<( policy: PaymentPolicy ) => void>( () => {} );

/** Checkout renders its cart, status and receipt at one URL. Share only the
 * policy selection with the footer, never an attempt ID or transaction data. */
export function CheckoutPolicyProvider ( { children }: { children: React.ReactNode } ) {
  const [ policy, setPolicy ] = useState<PaymentPolicy>( null );
  return (
    <SetPolicy.Provider value={ setPolicy }>
      <CurrentPolicy.Provider value={ policy }>{ children }</CurrentPolicy.Provider>
    </SetPolicy.Provider>
  );
}

export function usePaymentPolicy ( policy: PaymentPolicy ) {
  const setPolicy = useContext( SetPolicy );
  useEffect( () => {
    setPolicy( policy );
    return () => setPolicy( null );
  }, [ policy, setPolicy ] );
}

export function usePolicyPath () {
  const { pathname } = useRouter();
  const policy = useContext( CurrentPolicy );
  // Historical links redirect to Checkout. The URL alone cannot confirm payment.
  if ( pathname === '/checkout/success' ) return '/checkout/status';
  return pathname === '/checkout' && policy ? policy : pathname;
}
