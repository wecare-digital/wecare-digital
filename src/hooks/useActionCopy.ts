/**
 * One Copy owner for public pages and Workspace.
 *
 * Clipboard writes are awaited. Feedback is contextual: the returned function
 * carries `isCopied(value)` and `failed` so the calling control can swap its own
 * label (Copy -> Copied) with no floating toast. The function still resolves a
 * boolean for existing call sites. Select-and-keyboard-copy recovery remains in
 * order-specific call sites that provide a visible selectable identifier.
 */
import { useCallback, useMemo, useState } from 'react';
import { useContextualFeedback } from './useContextualFeedback';

export interface ActionCopy {
  ( value: string ): Promise<boolean>;
  /** True while the given value was just copied (auto-reverts). */
  isCopied: ( value: string ) => boolean;
  /** True after a failed copy until the next attempt. */
  failed: boolean;
}

export function useActionCopy(): ActionCopy {
  const { status, run } = useContextualFeedback();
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
      failed: status === 'error',
    },
  ), [ copy, status, copiedValue ] );
}
