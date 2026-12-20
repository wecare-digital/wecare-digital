import React from 'react';
import BrandMark from './BrandMark';

interface BrandBadgeProps {
  /** Page/product identity; not an action or a status. */
  label: string;
  /** Attribute a public experience to its publisher, not a third-party manufacturer. */
  publisher?: boolean;
}

/** Dual-tone eyebrow: preserve the original mark and stationary text and surface.
 * Only the mark and the attribution's decorative fill enter once. */
const BrandBadge: React.FC<BrandBadgeProps> = ( { label, publisher = false } ) => {
  const suffix = /(?: by | — )WECARE\.DIGITAL$/i;
  const hasSuffix = suffix.test( label );
  const identity = hasSuffix ? label.replace( suffix, '' ) : label;
  const attributed = Boolean( identity && identity !== 'WECARE.DIGITAL' && ( publisher || hasSuffix ) );
  const maker = identity.startsWith( 'Shop · ' ) ? 'on WECARE.DIGITAL' : 'by WECARE.DIGITAL';
  return (
    <span className="brand-badge" data-wc-no-translate="true" data-public-brand-attribution={ attributed ? 'true' : undefined }>
      <BrandMark />
      <span className="brand-badge-label"><span className="brand-badge-identity">{ identity }</span>{ attributed && <> <span className="brand-badge-maker"><span>{ maker }</span></span></> }</span>
      <style jsx>{ `
        .brand-badge{
          --brand-mark-height:1.2em;
          display:inline-flex;align-items:center;justify-content:center;gap:6px;
          vertical-align:middle;box-sizing:border-box;width:fit-content;min-width:0;max-width:100%;
          padding:var(--public-chip-padding);border-radius:var(--public-chip-radius);
          background:var(--public-brand-lime,#d1f470);color:var(--public-brand-green,#1a1a1a);
          font-size:var(--public-chip-size);font-weight:var(--public-chip-weight);letter-spacing:var(--public-body-tracking);line-height:1.2;
          text-align:center;white-space:normal;
        }
        .brand-badge-label{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:4px 6px;min-width:0;margin:0;padding:0;font:inherit;letter-spacing:inherit;text-align:center;overflow-wrap:anywhere}
        .brand-badge-identity{min-width:0;overflow-wrap:anywhere}
        .brand-badge-maker{display:inline-flex;position:relative;isolation:isolate;min-width:0;max-width:100%;align-items:center;justify-content:center;padding:3px 7px;border-radius:9999px;font-size:.75em;font-weight:600;line-height:1.2;overflow-wrap:anywhere}
        .brand-badge-maker::before{content:'';position:absolute;inset:0;border-radius:inherit;z-index:-1;background:var(--public-eyebrow-attribution-surface,var(--public-field-label-surface));pointer-events:none}
        .brand-badge-maker>span{min-width:0;overflow-wrap:anywhere}
        @media(min-width:768px){.brand-badge{font-size:var(--public-chip-wide-size)}}
        @media(prefers-reduced-motion:no-preference) and (forced-colors:none){
          .brand-badge > :global(.brand-mark){
            transform-box:fill-box;transform-origin:center;
            animation:brand-mark-reveal .48s cubic-bezier(.16,1,.3,1) both;
          }
          .brand-badge-maker::before{animation:brand-attribution-reveal .42s cubic-bezier(.16,1,.3,1) .14s both;transform-origin:center}
          @keyframes brand-mark-reveal{from{opacity:.35;transform:scale(.7)}to{opacity:1;transform:none}}
          @keyframes brand-attribution-reveal{from{opacity:.35;transform:scaleX(.92)}to{opacity:1;transform:none}}
        }
        @media(forced-colors:active){.brand-badge-maker{outline:1px solid CanvasText;outline-offset:-1px}}
      ` }</style>
    </span>
  );
};
export default BrandBadge;
