import React from 'react';
import BrandMark from './BrandMark';

interface BrandBadgeProps {
  /** Page/product identity; not an action or a status. */
  label: string;
}

/**
 * The canonical eyebrow: the lime pill and its label remain stationary.
 * Variation 04 reveals only the existing brand mark once; no colour cycling.
 *
 * This component owns its paint (styled-jsx cannot reach a composite child).
 * A dedicated shrinkable label lets long names reflow at narrow widths and zoom
 * without shrinking the mark or clipping the text. The consumer owns spacing
 * outside the badge. Brand labels remain intact through LanguageBar translation.
 */
const BrandBadge: React.FC<BrandBadgeProps> = ( { label } ) => (
  <span className="brand-badge" data-wc-no-translate="true">
    <BrandMark />
    <span className="brand-badge-label">{ label }</span>
    <style jsx>{ `
      .brand-badge{
        --brand-mark-height:1.2em;
        display:inline-flex;align-items:center;justify-content:center;gap:6px;
        vertical-align:middle;box-sizing:border-box;width:fit-content;min-width:0;max-width:100%;
        padding:5px 10px;border-radius:9999px;
        background:var(--public-brand-lime,#d1f470);color:var(--public-brand-green,#1a1a1a);
        font-size:17px;font-weight:650;letter-spacing:-.125px;line-height:1.2;
        text-align:center;white-space:normal;
      }
      .brand-badge-label{
        display:block;min-width:0;margin:0;padding:0;font:inherit;
        letter-spacing:inherit;text-align:center;overflow-wrap:anywhere;
      }
      @media(min-width:768px){.brand-badge{font-size:18px}}
      @media(prefers-reduced-motion:no-preference) and (forced-colors:none){
        .brand-badge > :global(.brand-mark){
          transform-box:fill-box;transform-origin:center;
          animation:brand-mark-reveal .48s cubic-bezier(.16,1,.3,1) both;
        }
        @keyframes brand-mark-reveal{from{opacity:.35;transform:scale(.7)}to{opacity:1;transform:none}}
      }
    ` }</style>
  </span>
);

export default BrandBadge;
