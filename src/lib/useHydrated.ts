import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

/** Portals can access the document after hydration, including on client navigation. */
export function useHydrated(): boolean {
  return useSyncExternalStore( subscribe, client, server );
}
