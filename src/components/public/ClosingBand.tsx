import React, { useEffect, useRef } from 'react';

interface ClosingBandProps {
  id: string;
  eyebrow: string;
  title: string;
  lead: string;
  points: string[];
  href: string;
  action: string;
}

/** One reveal and one accessible panel. Copy and destination belong to each public page.
 * Content ships visible; animation is armed only when supported. Focus and reduced motion
 * always reveal the action, including when the preference changes after the observer starts.
 */
export default function ClosingBand( { id, eyebrow, title, lead, points, href, action }: ClosingBandProps ) {
  const ref = useRef<HTMLElement | null>( null );
  useEffect( () => {
    const el = ref.current;
    if ( !el || typeof IntersectionObserver === 'undefined' ) return;
    const media = typeof window.matchMedia === 'function' ? window.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
    if ( media?.matches ) return;
    // A restored scroll position must not hide already-visible content.
    const rect = el.getBoundingClientRect();
    if ( rect.top < window.innerHeight && rect.bottom > 0 && ( id !== 'home-close' || window.scrollY > 0 || rect.top < 0 ) ) return;
    el.classList.add( 'is-armed' );
    const reveal = () => {
      el.classList.add( 'is-in' );
      observer.disconnect();
    };
    // A tall panel at extreme reflow must still be able to reach the threshold.
    const threshold = Math.min( 0.18, window.innerHeight / Math.max( 1, rect.height ) / 2 );
    const observer = new IntersectionObserver( entries => {
      if ( entries.some( entry => entry.isIntersecting ) ) reveal();
    }, { threshold } );
    const finish = () => {
      observer.disconnect();
      el.classList.remove( 'is-armed', 'is-in' );
    };
    const motionChanged = () => { if ( media?.matches ) finish(); };
    el.addEventListener( 'focusin', finish );
    media?.addEventListener?.( 'change', motionChanged );
    observer.observe( el );
    return () => {
      finish();
      el.removeEventListener( 'focusin', finish );
      media?.removeEventListener?.( 'change', motionChanged );
    };
  }, [ id ] );
  return <section className={ `cb ${id}` } aria-labelledby={ `${id}-title` } ref={ ref }>
    <div className={ `cb-panel ${id}-panel` }>
      <p className={ `cb-eyebrow ${id}-eyebrow` }>{ eyebrow }</p>
      <h2 className={ `cb-title ${id}-title` } id={ `${id}-title` }>{ title }</h2>
      <p className={ `cb-lead ${id}-lead` }>{ lead }</p>
      <span className={ `cb-rule ${id}-rule` } aria-hidden="true" />
      <ul className={ `cb-points ${id}-points` }>{ points.map( point => <li key={ point }>{ point }</li> ) }</ul>
      {/* Plain anchor retains styled-jsx's class on the focusable control. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className={ `cb-cta ${id}-cta` } href={ href }>{ action }</a>
    </div>
    <style jsx>{`        .cb-panel{
          padding:clamp(28px,4vw,56px);min-width:0;overflow-wrap:anywhere;
          border:var(--public-home-surface-border);border-radius:var(--public-home-surface-radius);
          background:var(--public-home-surface);
        }
        .cb-eyebrow{
          margin:0 0 14px;font-size:14px;font-weight:700;
          letter-spacing:.08em;text-transform:uppercase;color:var(--public-brand-green);
        }
        /* Everyday Bharat's heading, lead and eyebrow arrive together, with text always readable. */
        @media(prefers-reduced-motion:no-preference){
          .cb.home-close.is-armed.is-in .cb-eyebrow{animation:cb-eyebrow-enter .48s cubic-bezier(.16,1,.3,1) backwards;transform-origin:left center}
          .cb.home-close.is-armed.is-in .cb-title{animation:cb-eyebrow-enter .48s cubic-bezier(.16,1,.3,1) .08s backwards}
          .cb.home-close.is-armed.is-in .cb-lead{animation:cb-eyebrow-enter .48s cubic-bezier(.16,1,.3,1) .16s backwards}
          @keyframes cb-eyebrow-enter{from{transform:translateY(10px)}to{transform:none}}
        }
        .cb-title{
          margin:0 0 16px;max-width:19ch;
          font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
          letter-spacing:var(--public-section-tracking);color:var(--public-heading);
        }
        .cb-lead{
          margin:0;max-width:62ch;
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
          color:var(--public-body);
        }
        .cb-rule{
          display:block;height:3px;margin:30px 0;background:var(--public-brand-lime);
          transform-origin:left center;
          transition:transform .62s cubic-bezier(.22,.61,.36,1);
        }
        .cb.is-armed .cb-rule{transform:scaleX(0)}
        .cb.is-armed.is-in .cb-rule{transform:scaleX(1)}
        .cb-points{margin:0;padding:0;max-width:62ch;list-style:none;display:flex;flex-direction:column;gap:12px}
        /* overflow-wrap is zoom containment: at 200% zoom on a 320px phone (160px layout) a
           point has about 42px of line, so words like remember ran past the viewport and were
           clipped. They now break instead. No effect at normal widths, where every word fits. */
        .cb-points li{
          position:relative;padding-inline-start:26px;overflow-wrap:break-word;
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body);
          transition:opacity .5s ease,transform .5s ease;
        }
        .cb-points li:nth-child(2)::before{border-left-color:#2563eb;border-bottom-color:#2563eb}
        .cb-points li:nth-child(3)::before{border-left-color:#9849e8;border-bottom-color:#9849e8}
        .cb-points li::before{
          content:'';position:absolute;inset-inline-start:2px;top:7px;
          width:11px;height:6px;
          border-left:2.5px solid #3da35a;border-bottom:2.5px solid #3da35a;
          transform:rotate(-45deg);
        }
        .cb.is-armed .cb-points li{opacity:1;transform:translateY(10px)}
        .cb.is-armed.is-in .cb-points li{opacity:1;transform:none}
        .cb.is-armed.is-in .cb-points li:nth-child(1){transition-delay:.34s}
        .cb.is-armed.is-in .cb-points li:nth-child(2){transition-delay:.43s}
        .cb.is-armed.is-in .cb-points li:nth-child(3){transition-delay:.52s}
        .cb-cta{
          display:inline-flex;align-items:center;justify-content:center;min-height:var(--public-cta-height);margin-top:32px;
          position:relative;max-width:100%;min-width:0;text-align:center;overflow-wrap:anywhere;
          padding:12px clamp(12px,4vw,28px);gap:10px;border:var(--public-cta-border) solid var(--public-brand-green);border-radius:var(--public-cta-radius);
          background:var(--public-brand-lime);color:var(--public-brand-green);font-size:var(--public-cta-font-size);font-weight:var(--public-cta-font-weight);text-decoration:none;
          transition:transform var(--public-form-motion);
        }
        .cb.is-armed .cb-cta{transform:none;pointer-events:auto}
        @media(prefers-reduced-motion:no-preference){.cb.is-armed.is-in .cb-cta{animation:cb-action-rise .36s var(--ease-out) .62s backwards}}
        @keyframes cb-action-rise{from{translate:0 10px}to{translate:0 0}}
        .cb.is-armed .cb-cta:focus{opacity:1;transform:none;pointer-events:auto;transition:none;animation:none}
        @media(hover:hover) and (pointer:fine){.cb-cta:hover{background:var(--public-button-hover);box-shadow:none}}
        .cb-cta::after{content:"";display:block;flex:0 0 22px;inline-size:22px;block-size:22px;background:currentColor;mask:var(--public-direction-arrow);transition:translate var(--public-form-motion);pointer-events:none}
        .cb-cta:dir(rtl)::after{scale:-1 1}
        .cb-cta:active{transform:scale(.98)}
        @media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){
          .cb-cta:hover::after{translate:3px 0}
          .cb-cta:dir(rtl):hover::after{translate:-3px 0}
        }
        .cb-cta:focus-visible{outline:3px solid var(--public-control-focus);outline-offset:3px}
        @media(forced-colors:active){.cb-cta::after{display:none}.cb-cta:focus-visible{outline-color:Highlight}}
        @media(prefers-reduced-motion:reduce){
          .cb-rule,.cb-points li,.cb-cta{transition:none}
          .cb.is-armed .cb-rule{transform:scaleX(1)}
          .cb.is-armed .cb-points li,
          .cb.is-armed .cb-cta{opacity:1;transform:none}
          .cb.is-armed .cb-cta{pointer-events:auto}
          .cb-cta:active{transform:none}
          .cb-cta::after{transition:none;translate:none}
        }
        @media(max-width:767px){
          .cb-title{max-width:none;font-size:var(--public-mobile-section-size)}
          .cb-cta{font-size:var(--public-responsive-cta-size)}
        }
        @media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
          .cb-title{max-width:none;font-size:var(--public-enlarged-section-size)}
          .cb-cta{font-size:var(--public-enlarged-cta-size);white-space:normal}
        }
        @media(max-width:279px){
          .cb-title{font-size:26px}
          .cb-panel{padding:clamp(10px,5vw,28px)}
          .cb-cta{padding:8px clamp(6px,4vw,14px)}
          .cb-cta::after{display:none}
        }`}</style>
  </section>;
}
