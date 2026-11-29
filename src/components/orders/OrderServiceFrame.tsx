import React, { useEffect, useId, useRef } from 'react';

/** The same brand, width, linked-order card and action treatment as Submit Request.
 * No checkout or request writes occur in this presentation shell. */
export default function OrderServiceFrame ( { title, heading, description, orderNumber, children }: {
  title: string; heading: string; description?: string; orderNumber?: string; children: React.ReactNode;
} ): React.ReactElement {
  const id = useId();
  const focus = useRef<HTMLHeadingElement>( null );
  useEffect( () => {
    focus.current?.focus( { preventScroll: true } );
    focus.current?.scrollIntoView( { block: 'start' } );
  }, [] );
  return <section className="osf-frame" aria-labelledby={ id }>
    <div className="osf-brand" aria-label="WECARE.DIGITAL" data-wc-no-translate="true">
      <span className="osf-mark" aria-hidden="true" />
      <span className="osf-wordmark"><span>WECARE<span className="osf-dot">.</span></span><span>DIGITAL</span></span>
    </div>
    <div className="osf-accent" aria-hidden="true" />
    <p className="osf-title">{ title }</p>
    <h2 ref={ focus } id={ id } tabIndex={ -1 }>{ heading }</h2>
    { description && <p className="osf-copy">{ description }</p> }
    { orderNumber && <div className="osf-linked"><span>Linked to</span><strong data-wc-no-translate="true">{ orderNumber }</strong></div> }
    { children }
    <style jsx global>{`
      .osf-frame{width:min(100%,440px);max-width:100%;margin:0 auto 24px;padding:24px 22px;box-sizing:border-box;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:#fff;color:var(--public-text);font:400 16px/1.5 var(--font-sans);overflow-wrap:anywhere;scroll-margin-top:128px}
      .osf-frame .osf-brand{display:flex;align-items:center;justify-content:center;gap:8px;min-height:66px;color:var(--public-text);font-size:20px;font-weight:800;line-height:1.04;letter-spacing:-.5px}
      .osf-frame .osf-mark{width:54px;height:54px;border-radius:10px;background:url('https://wecare.digital/get/o/stream/media/m/wecaredigital.png') center/contain no-repeat;filter:grayscale(1)}
      .osf-frame .osf-wordmark{display:flex;flex-direction:column}.osf-frame .osf-dot{color:var(--public-brand-green)}
      .osf-frame .osf-accent{height:8px;margin:14px 0 24px;background:url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUgAAAAICAIAAAAUWfG8AAAAtUlEQVR42u2TMRKDQAwDlbw4X81f0osCcMyhY9KkSXZpwCd0smd8e74elmxZsm1J27uG+vreTu2glHLd+2mvB6WmztHhkK2d5mz7853uwuh8+n0M3E2UAp+GM3VQrrvfvn1LrR+9Z1rtVdBRuXrNlGXSlTWdqKwwXbnmVnnl2AdlhYnKMunK1OD5ulmDnypTsKHBi8kPDV5M/tjgXQDwc7DYACw2ALDYAMBiAwCLDQAsNsD/sADMw7edeU5bDwAAAABJRU5ErkJggg==') center/100% 100% no-repeat}
      .osf-frame .osf-title{margin:0 0 8px;color:var(--public-brand-green);font-size:15px;font-weight:600}
      .osf-frame>h2{margin:0 0 8px;font-size:30px;line-height:1.15;letter-spacing:-.8px;font-weight:700;outline:none;scroll-margin-top:128px}
      .osf-frame .osf-copy{color:#444;margin:0 0 20px}
      .osf-frame .osf-linked{display:flex;flex-direction:column;gap:2px;padding:14px;margin:0 0 24px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius)}
      .osf-frame .osf-linked span{font-size:13px;color:#626262}.osf-frame .osf-linked strong{color:var(--public-brand-green);font-variant-numeric:tabular-nums}
      .osf-frame .osf-fields{display:grid;gap:16px;padding:0;border:0;margin:0;min-inline-size:0}
      .osf-frame .osf-field{display:grid;gap:8px;font-weight:600;min-width:0}
      .osf-frame .osf-field input,.osf-frame .osf-field textarea,.osf-frame .osf-field select{width:100%;max-width:100%;min-width:0;box-sizing:border-box;padding:12px;border:1px solid #bfc5c1;border-radius:var(--public-hover-radius);font:inherit;font-weight:400;color:var(--public-text);background:#fff}
      .osf-frame .osf-field textarea{resize:vertical;min-height:84px}.osf-frame .osf-field small{font-size:12px;color:#626262;text-align:right;font-weight:400}
      .osf-frame .osf-field :disabled{color:#626262;background:#f6f7f6;opacity:1;cursor:not-allowed}
      .osf-frame .osf-actions{display:grid;gap:10px;margin-top:26px}
      .osf-frame .osf-action{display:flex;align-items:center;justify-content:center;min-height:52px;width:100%;box-sizing:border-box;padding:10px 18px;border:0;border-radius:var(--public-hover-radius);background:var(--public-lime-tint);color:var(--public-brand-green);font:700 var(--public-responsive-cta-size)/1.35 var(--font-sans);text-align:center;text-decoration:underline;text-underline-offset:4px;white-space:normal;overflow-wrap:anywhere;cursor:pointer;touch-action:manipulation}
      .osf-frame .osf-action:disabled{opacity:.6;cursor:not-allowed}.osf-frame .osf-action:focus-visible,.osf-frame .osf-field :focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      .osf-frame .osf-notice{font-size:14px;line-height:1.5;color:#444;margin:16px 0 0}
      .osf-frame .osf-price{display:flex;justify-content:space-between;gap:12px;border-block-start:1px solid var(--public-hairline);padding-top:14px}
      @media(min-width:768px){.osf-frame{padding:24px 32px 32px}.osf-frame .osf-actions{margin-top:32px}}
      @media(max-width:359px){.osf-frame{padding-inline:16px}.osf-frame>h2{font-size:27px}}
    `}</style>
  </section>;
}
