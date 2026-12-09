/**
 * Inline replacement for the floating Workspace toast.
 *
 * Same call shape as useToastContext (success/error/warning/info) but the
 * message is rendered in place by the `feedback` node, next to the controls
 * of the screen that raised it. Errors and warnings persist (role=alert)
 * until the next action or an explicit dismiss; success and info auto-clear
 * (role=status, aria-live polite).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ContextualFeedback } from '../components/ui/ContextualFeedback';
import { CONTEXTUAL_SUCCESS_MS } from './useContextualFeedback';

type NoticeType = 'success' | 'error' | 'warning' | 'info';
interface Notice { type: NoticeType; text: string; id: number }

function safeText( message: unknown ): string {
  return typeof message === 'string' ? message.trim().slice( 0, 240 ) : '';
}

export function useInlineNotice() {
  const [ notice, setNotice ] = useState<Notice | null>( null );
  const timer = useRef<ReturnType<typeof setTimeout> | null>( null );
  const seq = useRef( 0 );
  const mounted = useRef( true );

  useEffect( () => {
    mounted.current = true;
    return () => { mounted.current = false; if ( timer.current ) clearTimeout( timer.current ); };
  }, [] );

  const show = useCallback( ( type: NoticeType, message: string ) => {
    if ( !mounted.current ) return;
    if ( timer.current ) { clearTimeout( timer.current ); timer.current = null; }
    const text = safeText( message );
    if ( !text ) { setNotice( null ); return; }
    const id = ++seq.current;
    setNotice( { type, text, id } );
    if ( type === 'success' || type === 'info' ) {
      timer.current = setTimeout( () => {
        if ( mounted.current && seq.current === id ) setNotice( null );
      }, CONTEXTUAL_SUCCESS_MS );
    }
  }, [] );

  const toast = useMemo( () => ( {
    success: ( m: string ) => show( 'success', m ),
    error: ( m: string ) => show( 'error', m ),
    warning: ( m: string ) => show( 'warning', m ),
    info: ( m: string ) => show( 'info', m ),
  } ), [ show ] );

  const feedback = notice
    ? <ContextualFeedback key={ notice.id } kind={ notice.type === 'success' ? 'saved' : notice.type === 'info' ? 'processing' : 'retry' }
      title={ notice.text } subtitle={ notice.type === 'success' ? 'Success' : notice.type === 'info' ? 'Notice' : notice.type === 'warning' ? 'Check and retry' : 'Action required' } />
    : null;

  return { toast, feedback };
}

export default useInlineNotice;
