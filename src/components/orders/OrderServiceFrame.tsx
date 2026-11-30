import React, { useEffect, useId, useRef } from 'react';
import { NAV_ICON_PATHS, FILLED_NAV_ICON_LABELS, navIconViewBox, SECTION_ICON_PATHS, sectionIconViewBox, SUBNAV_ICON_PATH, SUBNAV_DOT_PATH, SUBNAV_ICON_VIEW_BOX } from '../../lib/publicNavigationIcons';

/** The same brand, width, linked-order card and action treatment as Submit Request.
 * No checkout or request writes occur in this presentation shell. */
export default function OrderServiceFrame ( { title, heading, description, orderNumber, iconLabel = title, children }: {
  title: string; heading: string; description?: string; orderNumber?: string; iconLabel?: string; children: React.ReactNode;
} ): React.ReactElement {
  const id = useId();
  const focus = useRef<HTMLHeadingElement>( null );
  useEffect( () => {
    focus.current?.focus( { preventScroll: true } );
    focus.current?.scrollIntoView( { block: 'start' } );
  }, [] );
  const subnav = iconLabel === 'Track' || iconLabel === 'Pickup Request';
  const sectionIcon = iconLabel === 'Referral' ? 'Refer & Earn' : 'Request';
  const hasNavIcon = Object.prototype.hasOwnProperty.call( NAV_ICON_PATHS, iconLabel );
  const path = subnav ? SUBNAV_ICON_PATH : hasNavIcon ? NAV_ICON_PATHS[ iconLabel ] : SECTION_ICON_PATHS[ sectionIcon ];
  const viewBox = subnav ? SUBNAV_ICON_VIEW_BOX : hasNavIcon ? navIconViewBox( iconLabel ) : sectionIconViewBox( sectionIcon );
  const filled = !subnav && ( hasNavIcon ? FILLED_NAV_ICON_LABELS.has( iconLabel ) : true );
  return <section className="osf-frame unified-checkout-container" aria-labelledby={ id }>
    <div className="osf-mark" aria-hidden="true">
      <svg className={ filled ? 'osf-icon osf-icon-fill' : 'osf-icon' } viewBox={ viewBox } focusable="false">
        <path d={ path } />
        { subnav && <path className="osf-icon-fill" d={ SUBNAV_DOT_PATH } /> }
      </svg>
    </div>
    <p className="osf-title">{ title }</p>
    <h2 ref={ focus } id={ id } tabIndex={ -1 }>{ heading }</h2>
    { description && <p className="osf-copy">{ description }</p> }
    { orderNumber && <div className="osf-linked"><span>Linked to</span><strong data-wc-no-translate="true">{ orderNumber }</strong></div> }
    { children }
    <style jsx global>{`
      .osf-frame{width:min(100%,560px);max-width:100%;margin:0 auto 24px;padding:clamp(28px,4vw,36px) clamp(24px,4.5vw,40px) clamp(30px,4.5vw,40px);box-sizing:border-box;border:0;border-radius:0;background:transparent;box-shadow:none;color:var(--public-text);font:var(--public-body-weight) var(--public-body-size)/var(--public-body-leading) var(--font-sans);letter-spacing:var(--public-body-tracking);overflow-wrap:anywhere;scroll-margin-top:128px}
      .osf-frame .osf-mark{display:flex;align-items:center;justify-content:center;width:48px;height:48px;margin:0 0 24px;border:0;border-radius:12px;background:var(--public-brand-lime);color:var(--public-brand-green)}
      .osf-frame .osf-icon{width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:var(--public-nav-stroke);stroke-linecap:round;stroke-linejoin:round}
      .osf-frame .osf-icon-fill{fill:currentColor;stroke:none}.osf-frame .osf-icon path{vector-effect:non-scaling-stroke}
      .osf-frame .osf-title{margin:0 0 20px;color:var(--public-brand-green);font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking)}
      .osf-frame>h2{margin:0 0 12px;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);outline:none;scroll-margin-top:128px}
      .osf-frame .osf-copy{color:var(--public-body);margin:0 0 20px}
      .osf-frame .osf-linked{display:flex;flex-direction:column;gap:2px;padding:0;margin:0 0 24px;border:0;border-radius:0}
      .osf-frame .osf-linked span{font-size:var(--public-meta-size);color:var(--public-muted)}.osf-frame .osf-linked strong{font-size:var(--public-data-size);color:var(--public-brand-green);font-variant-numeric:tabular-nums}
      .osf-frame .osf-fields{display:grid;gap:16px;padding:0;border:0;margin:0;min-inline-size:0}
      .osf-frame .osf-field{display:grid;gap:8px;font-weight:600;min-width:0}
      .osf-frame .osf-field input:not([type=checkbox]):not([type=radio]):not([type=hidden]),.osf-frame .osf-field textarea{width:100%;max-width:100%;min-width:0;min-height:52px;box-sizing:border-box;padding:10px 12px;border:0;border-radius:var(--public-action-radius);font:inherit;font-weight:400;color:var(--public-text);background:var(--public-lime-tint)}
      .osf-frame .osf-field textarea{resize:vertical;min-height:116px}.osf-frame .osf-field small{font-size:12px;color:#626262;text-align:right;font-weight:400}
      .osf-frame .osf-field :disabled{color:var(--public-muted);opacity:.65;cursor:not-allowed}
      .osf-frame .osf-actions{display:grid;gap:10px;margin-top:26px}
      .osf-frame .osf-action{display:flex;align-items:center;justify-content:center;min-height:52px;width:100%;box-sizing:border-box;padding:10px 18px;border:0;border-radius:var(--public-action-radius);background:var(--public-lime-tint);color:var(--public-brand-green);font:700 var(--public-responsive-cta-size)/1.35 var(--font-sans);text-align:center;text-decoration:underline;text-underline-offset:4px;white-space:normal;overflow-wrap:anywhere;cursor:pointer;touch-action:manipulation}
      .osf-frame .osf-action:disabled{opacity:.6;cursor:not-allowed}.osf-frame .osf-action:focus-visible,.osf-frame .osf-field :focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      .osf-frame .osf-notice{font-size:14px;line-height:1.5;color:#444;margin:16px 0 0}
      .osf-frame .osf-price{display:flex;justify-content:space-between;gap:12px;border:0;padding-top:14px}
      @media(max-width:767px){.osf-frame{width:100%;padding:28px 20px max(30px,env(safe-area-inset-bottom))}.osf-frame .osf-mark{width:46px;height:46px;margin-bottom:22px;border-radius:11px}.osf-frame .osf-title{font-size:var(--public-mobile-section-size)}.osf-frame>h2{font-size:var(--public-mobile-card-size)}.osf-frame .osf-field input,.osf-frame .osf-field textarea{font-size:var(--public-mobile-form-font-size)}}
      @media(max-width:359px){.osf-frame{padding-inline:16px}}
    `}</style>
  </section>;
}
