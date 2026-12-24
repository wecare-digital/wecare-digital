import React, { useEffect, useRef } from 'react';
import { observeClosingBandMotion } from '../../lib/closingBandMotion';
import ActionLink from '../ui/ActionLink';

interface ClosingBandProps {
  id: string;
  eyebrow: string;
  title: string;
  lead: string;
  points: string[];
  renderPoint?: ( point: string, index: number ) => React.ReactNode;
  href: string;
  action: string;
  /** Home supplies its own replay controller; all other bands keep their original observer. */
  managedMotion?: boolean;
}

/** Home uses the original coordinated sequence; other bands reveal individual parts. Content is visible without JS. */
export default function ClosingBand( { id, eyebrow, title, lead, points, renderPoint, href, action, managedMotion = false }: ClosingBandProps ) {
  const ref = useRef<HTMLElement | null>( null );
  useEffect( () => {
    const el = ref.current;
    if ( el && !managedMotion ) return observeClosingBandMotion( el, window, id === 'home-close' );
  }, [ id, managedMotion ] );
  return <section className={ `cb ${id}` } aria-labelledby={ `${id}-title` } ref={ ref }>
    <div className={ `cb-panel ${id}-panel` }>
      <p className={ `cb-eyebrow ${id}-eyebrow` }>{ eyebrow }</p>
      <h2 className={ `cb-title ${id}-title` } id={ `${id}-title` }>{ title }</h2>
      <p className={ `cb-lead ${id}-lead` }>{ lead }</p>
      <span className={ `cb-rule ${id}-rule` } aria-hidden="true" />
      <ul className={ `cb-points ${id}-points` }>{ points.map( ( point, index ) => <li key={ point }>{ renderPoint ? renderPoint( point, index ) : point }</li> ) }</ul>
      {/* ActionLink renders outside this scope, so the .cb-cta rules below are :global and keep
          the scoped specificity through [data-wc-action]. */}
      <ActionLink className={ `cb-cta ${id}-cta` } href={ href } variant="primary">{ action }</ActionLink>
    </div>
    <style jsx>{`        .cb-panel{
          padding:clamp(28px,4vw,56px);min-width:0;overflow-wrap:anywhere;
          border:var(--public-home-surface-border);border-radius:var(--public-home-surface-radius);
          background:var(--public-home-surface);
        }
        .cb-eyebrow{
          margin:0 0 14px;font-size:max(14px,var(--public-phone-text-floor));font-weight:700;
          letter-spacing:.08em;text-transform:uppercase;color:var(--public-brand-green);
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
        }
        .cb:dir(rtl) .cb-rule{transform-origin:right center}
        .cb-points{margin:0;padding:0;max-width:62ch;list-style:none;display:flex;flex-direction:column;gap:12px}
        /* overflow-wrap is zoom containment: at 200% zoom on a 320px phone (160px layout) a
           point has about 42px of line, so words like remember ran past the viewport and were
           clipped. They now break instead. No effect at normal widths, where every word fits. */
        .cb-points li{
          position:relative;padding-inline-start:26px;overflow-wrap:break-word;
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body);
        }
        .cb-points li:nth-child(2)::before{border-left-color:#2563eb;border-bottom-color:#2563eb}
        .cb-points li:nth-child(3)::before{border-left-color:#9849e8;border-bottom-color:#9849e8}
        .cb-points li::before{
          content:'';position:absolute;inset-inline-start:2px;top:7px;
          width:11px;height:6px;
          border-left:2.5px solid #3da35a;border-bottom:2.5px solid #3da35a;
          transform:rotate(-45deg);
        }
        :global(.cb-cta[data-wc-action]){
          display:inline-flex;align-items:center;justify-content:center;min-height:var(--public-cta-height);margin-top:32px;
          position:relative;max-width:100%;min-width:0;text-align:center;overflow-wrap:anywhere;
          padding:12px clamp(12px,4vw,28px);gap:10px;border:var(--public-cta-border) solid var(--public-brand-green);border-radius:var(--public-cta-radius);
          background:var(--public-brand-lime);color:var(--public-brand-green);font-size:var(--public-cta-font-size);font-weight:var(--public-cta-font-weight);text-decoration:none;
          transition:transform var(--public-form-motion);
        }
        @media(hover:hover) and (pointer:fine){:global(.cb-cta[data-wc-action]:hover){background:var(--public-button-hover);box-shadow:none}}
        :global(.cb-cta[data-wc-action]::after){content:"";display:block;flex:0 0 22px;inline-size:22px;block-size:22px;background:currentColor;mask:var(--public-direction-arrow);transition:translate var(--public-form-motion);pointer-events:none}
        :global(.cb-cta[data-wc-action]:dir(rtl)::after){scale:-1 1}
        :global(.cb-cta[data-wc-action]:active){transform:scale(.98)}
        @media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){
          :global(.cb-cta[data-wc-action]:hover::after){translate:3px 0}
          :global(.cb-cta[data-wc-action]:dir(rtl):hover::after){translate:-3px 0}
        }
        :global(.cb-cta[data-wc-action]:focus-visible){outline:3px solid var(--public-control-focus);outline-offset:3px}
        @media(forced-colors:active){:global(.cb-cta[data-wc-action]::after){display:none}:global(.cb-cta[data-wc-action]:focus-visible){outline-color:Highlight}}
        @media(prefers-reduced-motion:reduce){
          :global(.cb-cta[data-wc-action]){transition:none}
          :global(.cb-cta[data-wc-action]:active){transform:none}
          :global(.cb-cta[data-wc-action]::after){transition:none;translate:none}
        }
        @media(max-width:767px){
          .cb-title{max-width:none;font-size:var(--public-mobile-section-size)}
          :global(.cb-cta[data-wc-action]){font-size:var(--public-responsive-cta-size)}
        }
        @media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
          .cb-title{max-width:none;font-size:var(--public-enlarged-section-size)}
          :global(.cb-cta[data-wc-action]){white-space:normal}
        }
        @media(max-width:279px){
          .cb-title{font-size:26px}
          .cb-panel{padding:clamp(10px,5vw,28px)}
          :global(.cb-cta[data-wc-action]){padding:8px clamp(6px,4vw,14px)}
          :global(.cb-cta[data-wc-action]::after){display:none}
        }`}</style>
  </section>;
}
