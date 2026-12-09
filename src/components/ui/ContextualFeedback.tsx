import React, { useEffect, useRef } from 'react';
import { FieldGlyph } from './FieldFeedback';
import type { ContextualStatus } from '../../hooks/useContextualFeedback';
import { publicActionText } from '../../lib/publicActionNotices';

export type ContextualFeedbackKind = 'saved' | 'processing' | 'retry' | 'copied' | 'info';

/** Default titles are the pre-V6 approved action texts; no added wording or subtitles. */
const COPY: Record<ContextualFeedbackKind, { title: string; glyph: 'valid' | 'checking' | 'invalid' | 'info' }> = {
  saved: { title: publicActionText( 'success' ), glyph: 'valid' },
  processing: { title: publicActionText( 'processing' ), glyph: 'checking' },
  retry: { title: publicActionText( 'failure' ), glyph: 'invalid' },
  copied: { title: publicActionText( 'success' ), glyph: 'valid' },
  info: { title: publicActionText( 'processing' ), glyph: 'info' },
};

/**
 * Inline feedback card: lime circular glyph, title and subtitle. Errors are
 * persistent role=alert; other states are polite role=status.
 */
export function ContextualFeedback( { kind, title, subtitle, className, type, onDismiss }: {
  kind: ContextualFeedbackKind; title?: string; subtitle?: string; className?: string;
  type?: 'success' | 'error' | 'warning' | 'info'; onDismiss?: () => void;
} ) {
  const copy = COPY[ kind ];
  const urgent = kind === 'retry';
  const ref = useRef<HTMLDivElement>( null );
  // A persistent error may be raised by a control far from where this card is
  // rendered; bring it into view (no focus steal) when it appears.
  useEffect( () => {
    if ( urgent && typeof ref.current?.scrollIntoView === 'function' ) ref.current.scrollIntoView( { block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' } );
  }, [ urgent ] );
  return <div ref={ ref } className={ 'wc-contextual-feedback' + ( className ? ' ' + className : '' ) } data-contextual-feedback={ kind }
    data-wc-action-feedback="" data-notice-tone={type}>
    <span className="wc-contextual-feedback__text" role={ urgent ? 'alert' : 'status' } aria-live={ urgent ? 'assertive' : 'polite' } aria-atomic="true">
      <strong>{ title || copy.title }</strong>
      { subtitle && <small>{ subtitle }</small> }
    </span>
    {onDismiss && <button type="button" data-wc-action="icon" data-wc-icon-tone="quiet"
      aria-label="Close" onClick={onDismiss}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 6 12 12M18 6 6 18"/></svg>
    </button>}
    <span className="wc-contextual-feedback__glyph" aria-hidden="true">{copy.glyph === 'info' ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/></svg> : <FieldGlyph state={ copy.glyph } />}</span>
  </div>;
}

/** Compact variant: a polite/assertive live region carrying the swapped trigger label. */
export function InlineFeedbackStatus( { status, label }: { status: ContextualStatus; label: string } ) {
  const urgent = status === 'error';
  return <span className="wc-contextual-inline" data-contextual-status={ status }
    role={ urgent ? 'alert' : 'status' } aria-live={ urgent ? 'assertive' : 'polite' } aria-atomic="true">
    { status !== 'idle' && label }
  </span>;
}

const VISUALLY_HIDDEN: React.CSSProperties = {
  position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, overflow: 'hidden',
  clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
};

/**
 * Visually hidden live region placed beside a control whose aria-label is fixed,
 * so the copy result is still announced.
 */
export function CopyAnnouncer( { copied, failed }: { copied: boolean; failed: boolean } ) {
  return <span style={ VISUALLY_HIDDEN } role={ failed ? 'alert' : 'status' } aria-live={ failed ? 'assertive' : 'polite' } aria-atomic="true">
    { copied ? publicActionText( 'success' ) : failed ? publicActionText( 'failure' ) : '' }
  </span>;
}

export default ContextualFeedback;
