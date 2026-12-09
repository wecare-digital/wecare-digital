/**
 * One Copy owner for public pages and Workspace.
 *
 * Clipboard writes are awaited. Feedback is contextual: the returned function
 * carries `isCopied(value)` and `isFailed(value)` so the calling control can swap its own
 * label (Copy -> Copied) with no floating toast. The function still resolves a
 * boolean for existing call sites. Select-and-keyboard-copy recovery remains in
 * order-specific call sites that provide a visible selectable identifier.
 */
import { useCallback, useMemo, useState } from 'react';
import { CONTEXTUAL_SUCCESS_MS, useContextualFeedback } from './useContextualFeedback';

export interface ActionCopy {
  ( value: string ): Promise<boolean>;
  /** True while the given value was just copied (auto-reverts). */
  isCopied: ( value: string ) => boolean;
  /** True while the given value just failed to copy (auto-reverts). */
  isFailed: ( value: string ) => boolean;
}

export function useActionCopy(): ActionCopy {
  const { status, run } = useContextualFeedback( { errorResetMs: CONTEXTUAL_SUCCESS_MS } );
  const [ copiedValue, setCopiedValue ] = useState( '' );

  const copy = useCallback( async ( value: string ): Promise<boolean> => {
    setCopiedValue( value );
    return run( async () => {
      if ( typeof value !== 'string' || !value.trim()
        || typeof navigator === 'undefined'
        || typeof navigator.clipboard?.writeText !== 'function' ) {
        throw new Error( 'Clipboard unavailable' );
      }
      await navigator.clipboard.writeText( value );
    } );
  }, [ run ] );

  return useMemo( () => Object.assign(
    ( value: string ) => copy( value ),
    {
      isCopied: ( value: string ) => status === 'success' && copiedValue === value,
      isFailed: ( value: string ) => status === 'error' && copiedValue === value,
    },
  ), [ copy, status, copiedValue ] );
}
