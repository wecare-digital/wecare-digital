import React, { createContext, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/router';

type TaskPolicy = '/checkout/status' | '/checkout/success' | '/vault' | null;
const CurrentPolicy = createContext<TaskPolicy>( null );
const SetPolicy = createContext<( policy: TaskPolicy ) => void>( () => {} );

/** Checkout and order requests render several tasks at one URL. Share only
 * the policy selection with the footer, never transaction or file identifiers. */
export function CheckoutPolicyProvider ( { children }: { children: React.ReactNode } ) {
  const [ policy, setPolicy ] = useState<TaskPolicy>( null );
  return (
    <SetPolicy.Provider value={ setPolicy }>
      <CurrentPolicy.Provider value={ policy }>{ children }</CurrentPolicy.Provider>
    </SetPolicy.Provider>
  );
}

export function useTaskPolicy ( policy: TaskPolicy ) {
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
  if ( policy === '/vault' ) return pathname === '/orders/request' ? policy : pathname;
  return pathname === '/checkout' && policy ? policy : pathname;
}
