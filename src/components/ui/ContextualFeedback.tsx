import React, { useEffect, useRef } from 'react';
import { FieldGlyph } from './FieldFeedback';
import type { ContextualStatus } from '../../hooks/useContextualFeedback';

export type ContextualFeedbackKind = 'saved' | 'processing' | 'retry' | 'copied' | 'info';

const COPY: Record<ContextualFeedbackKind, { title: string; subtitle: string; glyph: 'valid' | 'checking' | 'invalid' | 'info' }> = {
  saved: { title: 'Saved successfully', subtitle: 'Success', glyph: 'valid' },
  processing: { title: 'Processing request', subtitle: 'In progress', glyph: 'checking' },
  retry: { title: 'Retry request', subtitle: 'Action required', glyph: 'invalid' },
  copied: { title: 'Copy order number', subtitle: 'Copied', glyph: 'valid' },
  info: { title: 'Information', subtitle: 'Notice', glyph: 'info' },
};

/**
 * Inline feedback card: lime circular glyph, title and subtitle. Errors are
 * persistent role=alert; other states are polite role=status.
 */
export function ContextualFeedback( { kind, title, subtitle, className }: {
  kind: ContextualFeedbackKind; title?: string; subtitle?: string; className?: string;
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
    role={ urgent ? 'alert' : 'status' } aria-live={ urgent ? 'assertive' : 'polite' } aria-atomic="true">
    <span className="wc-contextual-feedback__text">
      <strong>{ title || copy.title }</strong>
      <small>{ subtitle || copy.subtitle }</small>
    </span>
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
 * so the "Copied" / "Copy failed" result is still announced.
 */
export function CopyAnnouncer( { copied, failed }: { copied: boolean; failed: boolean } ) {
  return <span style={ VISUALLY_HIDDEN } role={ failed ? 'alert' : 'status' } aria-live={ failed ? 'assertive' : 'polite' } aria-atomic="true">
    { copied ? 'Copied' : failed ? 'Copy failed' : '' }
  </span>;
}

export default ContextualFeedback;
