import { useState } from 'react';

/** Guard a same-component state adjustment before children see stale selections.
 * Pass stable scalar values or the same references used to key the data. */
export function useInputsChanged( ...inputs: readonly unknown[] ): boolean {
  const [ previous, setPrevious ] = useState( inputs );
  if ( previous.length === inputs.length && inputs.every( ( value, i ) => Object.is( value, previous[ i ] ) ) ) return false;
  setPrevious( inputs );
  return true;
}
