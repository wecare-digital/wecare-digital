import React from 'react';

/**
 * One public/customer-facing notice surface.
 *
 * - toast: compact feedback (the caller owns dismissal; failures never auto-dismiss).
 * - inline: persistent validation, payment, access and retryable errors.
 * - screen-reader: nonvisual progress/results without duplicate visible banners.
 *
 * Tone governs ARIA severity; the lime/forest palette does not signal severity alone.
 * Do not show "Sent to WhatsApp." unless the sender API accepted that particular request.
 */
type PublicNoticeMode = 'toast' | 'inline' | 'screen-reader';
export type PublicNoticeTone = 'info' | 'success' | 'error';

interface PublicNoticeProps {
  message: string;
  mode: PublicNoticeMode;
  tone?: PublicNoticeTone;
  id?: string;
  /** Remove the margin when an existing container already supplies spacing. */
  flush?: boolean;
}

export default function PublicNotice ( {
  message, mode, tone = 'info', id, flush = false,
}: PublicNoticeProps ): React.ReactElement {
  const role = tone === 'error' ? 'alert' : 'status';
  const presentation = mode === 'toast' ? 'inline' : mode;

  return (
    <>
      <p
        id={ id }
        className={ `wc-public-notice is-${ presentation } tone-${ tone }${ flush ? ' is-flush' : '' }` }
        role={ role }
        aria-live={ role === 'alert' ? 'assertive' : 'polite' }
        aria-atomic="true"
      >
        { presentation === 'inline' && <span className="wc-notice-badge" aria-hidden="true"><svg className="wc-notice-icon" viewBox="0 0 24 24" focusable="false">{ tone === 'success' ? <path d="m5 12 4 4 10-10"/> : <><circle cx="12" cy="12" r="9"/>{ tone === 'error' ? <path d="M12 7v6m0 3v1"/> : <path d="M12 11v6m0-10v1"/> }</> }</svg></span> }
        { message }
      </p>
      <style jsx>{`
        .wc-public-notice:not(.is-toast){
          box-sizing:border-box;max-inline-size:100%;margin:14px 0 0;padding:var(--space-3) var(--space-4);
          border-inline-start:4px solid var(--public-brand-lime);border-radius:var(--public-cta-radius);
          background:var(--public-action-secondary-fill);color:var(--public-text);
          font-family:var(--font-sans);font-size:var(--public-supporting-size);
          font-weight:600;line-height:1.4;overflow-wrap:anywhere;
        }
        .wc-public-notice.is-inline{inline-size:min(100%,560px);display:flex;align-items:center;gap:8px}
        /* All toast visuals come from the global .wc-action-toast rule.
           Inline and screen-reader variants keep their existing semantics. */
        .wc-public-notice.tone-info:not(.is-toast){border-inline-start-color:var(--warning);background:var(--public-action-secondary-fill);color:var(--public-status-neutral-ink)}
        .wc-public-notice.tone-error:not(.is-toast){font-weight:600;border-inline-start-color:var(--public-brand-lime);background:var(--public-action-secondary-fill);color:var(--public-forest-ink)}
        .wc-public-notice.is-inline.tone-error{animation:wc-form-notice-in 180ms var(--ease-out) both}
        .wc-notice-badge{order:2;margin-inline-start:auto;display:inline-grid;place-items:center;width:32px;height:32px;flex:0 0 32px;border-radius:50%;background:var(--public-brand-lime);color:var(--public-forest-ink)}
        .wc-notice-icon{display:block;width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
        @media(forced-colors:active){.wc-notice-badge{background:ButtonFace;color:ButtonText;border:1px solid ButtonText}}
        @keyframes wc-form-notice-in{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
        @media(prefers-reduced-motion:reduce){.wc-public-notice.is-inline.tone-error{animation:none}}
        .wc-public-notice.is-flush{margin:0}
        .wc-public-notice.is-screen-reader{
          position:absolute;inline-size:1px;block-size:1px;padding:0;margin:-1px;
          overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;
        }
        @media(max-width:767px){
          .wc-public-notice:not(.is-toast){font-size:var(--public-mobile-supporting-size)}
        }
        @media(forced-colors:active){
          .wc-public-notice:not(.is-toast):not(.is-screen-reader){
            background:Canvas;color:CanvasText;border:1px solid CanvasText;
            border-inline-start-width:4px;
          }
        }
      `}</style>
    </>
  );
}
