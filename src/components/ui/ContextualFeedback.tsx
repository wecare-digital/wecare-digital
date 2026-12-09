import React from 'react';
import { FieldGlyph } from './FieldFeedback';
import type { ContextualStatus } from '../../hooks/useContextualFeedback';

export type ContextualFeedbackKind = 'saved' | 'processing' | 'retry' | 'copied';

const COPY: Record<ContextualFeedbackKind, { title: string; subtitle: string; glyph: 'valid' | 'checking' | 'invalid' }> = {
  saved: { title: 'Saved successfully', subtitle: 'Success', glyph: 'valid' },
  processing: { title: 'Processing request', subtitle: 'In progress', glyph: 'checking' },
  retry: { title: 'Retry request', subtitle: 'Action required', glyph: 'invalid' },
  copied: { title: 'Copy order number', subtitle: 'Copied', glyph: 'valid' },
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
  return <div className={ 'wc-contextual-feedback' + ( className ? ' ' + className : '' ) } data-contextual-feedback={ kind }
    role={ urgent ? 'alert' : 'status' } aria-live={ urgent ? 'assertive' : 'polite' } aria-atomic="true">
    <span className="wc-contextual-feedback__glyph" aria-hidden="true"><FieldGlyph state={ copy.glyph } /></span>
    <span className="wc-contextual-feedback__text">
      <strong>{ title || copy.title }</strong>
      <small>{ subtitle || copy.subtitle }</small>
    </span>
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

export default ContextualFeedback;
