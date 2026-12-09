import React from 'react';
import BrandMark from './BrandMark';
import { HOME_HERO_PALETTE } from '../lib/publicHeroRotation';

interface BrandBadgeProps {
  /** Page/product identity; not an action or a status. */
  label: string;
}

/**
 * The canonical eyebrow: unchanged lime/forest resting state, with a finite
 * arrival through Home's existing colour pairs. No new palette or label.
 *
 * This component owns its paint (styled-jsx cannot reach a composite child).
 * A dedicated shrinkable label lets long names reflow at narrow widths and zoom
 * without shrinking the mark or clipping the text. The consumer owns spacing
 * outside the badge. Brand labels remain intact through LanguageBar translation.
 */
const BrandBadge: React.FC<BrandBadgeProps> = ( { label } ) => (
  <span className="brand-badge" data-wc-no-translate="true"
    style={ {
      '--brand-badge-amber': HOME_HERO_PALETTE[0].tint,
      '--brand-badge-purple': HOME_HERO_PALETTE[1].tint,
      '--brand-badge-green': HOME_HERO_PALETTE[2].tint,
      '--brand-badge-blue': HOME_HERO_PALETTE[3].tint,
    } as React.CSSProperties }>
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
        .brand-badge{animation:brand-badge-colour-enter 1.2s ease-in-out both}
        @keyframes brand-badge-colour-enter{
          0%{background-color:var(--brand-badge-amber)}
          25%{background-color:var(--brand-badge-purple)}
          50%{background-color:var(--brand-badge-green)}
          75%{background-color:var(--brand-badge-blue)}
          100%{background-color:var(--public-brand-lime)}
        }
      }
    ` }</style>
  </span>
);

export default BrandBadge;
