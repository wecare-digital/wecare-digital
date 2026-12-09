import React, { useEffect, useRef } from 'react';
import { FieldGlyph } from './FieldFeedback';
import { publicActionText } from '../../lib/publicActionNotices';

export type ActionFeedbackTone = 'success' | 'error' | 'warning' | 'info';

/** Shared visual feedback. A caller must supply the real operation outcome. */
export default function ActionFeedbackNotice({ type, message, onDismiss }: {
  type: ActionFeedbackTone; message: string; onDismiss?: () => void;
}) {
  const state = type === 'success' ? 'valid'
    : type === 'error' || type === 'warning' ? 'invalid'
      : message === publicActionText('processing') ? 'checking' : undefined;
  const subtitle = type === 'success' ? 'Success' : type === 'error' || type === 'warning'
    ? 'Action required' : state === 'checking' ? 'In progress' : 'Information';
  const ref = useRef<HTMLDivElement>(null);
  const urgent = type === 'error' || type === 'warning';
  // The slot sits at the top of the page; bring urgent results into view
  // without moving keyboard focus. Respect reduced motion.
  useEffect(() => {
    if (!urgent || !ref.current || typeof window === 'undefined') return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    ref.current.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [urgent, message]);
  return <div ref={ref} data-wc-action-feedback="" data-notice-tone={type}>
    <span role={type === 'error' || type === 'warning' ? 'alert' : 'status'} aria-atomic="true"><span data-wc-feedback-title="">{message}</span>
      <span data-wc-feedback-subtitle="">{subtitle}</span></span>
    <span data-wc-feedback-result="" aria-hidden="true">{state ? <FieldGlyph state={state} /> :
      <span data-wc-action-feedback-info="" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/></svg></span>}</span>
    {onDismiss && <button type="button" data-wc-action="icon" data-wc-icon-tone="quiet"
      aria-label="Dismiss action feedback" onClick={onDismiss}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 6 12 12M18 6 6 18"/></svg>
    </button>}
  </div>;
}
