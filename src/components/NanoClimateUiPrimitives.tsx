import React from 'react';

function joinClassNames( ...parts: Array<string | false | null | undefined> ) {
  return parts.filter( Boolean ).join( ' ' );
}

export const NanoClimateCompactPill = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  function NanoClimateCompactPill( { className, type = 'button', ...props }, ref ) {
    return <button ref={ ref } type={ type } className={ joinClassNames( 'vl-ui-compact-pill', className ) } { ...props } />;
  }
);

export const NanoClimateHorizontalRail = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function NanoClimateHorizontalRail( { className, ...props }, ref ) {
    return <div ref={ ref } className={ joinClassNames( 'vl-ui-horizontal-rail', className ) } { ...props } />;
  }
);

export const NanoClimateDataCard = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  function NanoClimateDataCard( { className, type = 'button', ...props }, ref ) {
    return <button ref={ ref } type={ type } className={ joinClassNames( 'vl-ui-data-card', className ) } { ...props } />;
  }
);

export const NanoClimateIconAction = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  function NanoClimateIconAction( { className, type = 'button', ...props }, ref ) {
    return <button ref={ ref } type={ type } className={ joinClassNames( 'vl-ui-icon-action', className ) } { ...props } />;
  }
);

export function NanoClimateSectionHeading( { className, ...props }: React.HTMLAttributes<HTMLHeadingElement> ) {
  return <h4 className={ joinClassNames( 'vl-ui-section-heading', className ) } { ...props } />;
}

interface FreshnessStampProps extends React.HTMLAttributes<HTMLSpanElement> {
  iconPath: string;
  iconClassName?: string;
  text: string;
}

export function NanoClimateFreshnessStamp( { className, iconClassName, iconPath, text, ...props }: FreshnessStampProps ) {
  return (
    <span className={ joinClassNames( 'vl-ui-freshness-stamp', className ) } { ...props }>
      <svg className={ joinClassNames( 'vl-ui-freshness-icon', iconClassName ) } viewBox="0 -960 960 960" aria-hidden="true">
        <path d={ iconPath } />
      </svg>
      <span>{ text }</span>
    </span>
  );
}

export function NanoClimateUiStyles() {
  return (
    <style jsx global>{`
      /* min-height: the 44px tap floor at every width - the steering file's 44x44 covers mouse
         and pen too, and tools/browser/devicecheck.js asserts it on Nano Climate's live app. */
      .vl-ui-compact-pill{
        min-height:var(--tap-min,44px);padding:0 10px;border:1px solid var(--hair,var(--public-hairline));
        border-radius:var(--public-control-radius);background:var(--public-control-surface);color:var(--green,var(--public-brand-green));
        font:inherit;font-size:var(--vl-meta-size,var(--public-meta-size));font-weight:700;line-height:1;white-space:nowrap;cursor:pointer
      }
      .vl-ui-compact-pill:hover{border-color:var(--lime,var(--public-brand-lime));background:var(--lime-tint,var(--public-lime-tint))}
      .vl-ui-compact-pill.is-active{border-color:var(--lime,var(--public-brand-lime));background:var(--lime,var(--public-brand-lime));color:var(--green,var(--public-brand-green))}
      .vl-ui-compact-pill{min-width:var(--tap-min,44px)}
      .vl-ui-horizontal-rail{
        display:flex;gap:8px;overflow-x:auto;padding:0 0 8px;scroll-snap-type:x proximity;scrollbar-width:thin;
        overscroll-behavior-x:contain;touch-action:pan-x;-webkit-overflow-scrolling:touch;scroll-padding-inline:2px
      }
      .vl-ui-horizontal-rail::-webkit-scrollbar{height:6px}
      .vl-ui-data-card{
        display:flex;flex:0 0 clamp(142px,42vw,168px);width:clamp(142px,42vw,168px);min-width:142px;
        scroll-snap-align:start;flex-direction:column;align-items:flex-start;gap:4px;padding:10px 12px;
        border:1px solid var(--hair,var(--public-hairline));border-radius:var(--public-card-radius);background:var(--public-card-surface);
        color:var(--body,var(--public-body));text-align:start;touch-action:manipulation;cursor:pointer
      }
      .vl-ui-data-card:hover,.vl-ui-data-card.is-active{border-color:var(--lime,var(--public-brand-lime));background:var(--lime-tint,var(--public-lime-tint))}
      .vl-ui-data-card.is-active{background:var(--lime,var(--public-brand-lime));color:var(--green,var(--public-brand-green))}
      .vl-ui-data-card>span{color:var(--muted,var(--public-muted));font-size:var(--vl-meta-size,var(--public-meta-size));font-weight:600;line-height:1.4;white-space:normal}
      .vl-ui-data-card>strong{color:var(--heading,var(--public-heading));font-size:var(--vl-data-size,var(--public-data-size));font-weight:700;line-height:1.35;letter-spacing:-.18px;font-variant-numeric:tabular-nums}
      .vl-ui-data-card>small{color:var(--muted,var(--public-muted));font-size:var(--vl-meta-size,var(--public-meta-size));font-weight:600;line-height:1.4}
      .vl-ui-icon-action{
        position:relative;display:inline-flex;flex:0 0 var(--tap-min,44px);width:var(--tap-min,44px);height:var(--tap-min,44px);
        min-height:var(--tap-min,44px);align-items:center;justify-content:center;padding:0;border:1px solid var(--hair,var(--public-hairline));
        border-radius:var(--public-control-radius);background:var(--public-control-surface);color:var(--green,var(--public-brand-green));line-height:1;scroll-snap-align:start;cursor:pointer
      }
      .vl-ui-icon-action:hover{border-color:var(--lime,var(--public-brand-lime));background:var(--lime-tint,var(--public-lime-tint))}
      .vl-ui-icon-action.is-active{border-color:var(--lime,var(--public-brand-lime));background:var(--lime,var(--public-brand-lime))}
      .vl-ui-compact-pill:focus-visible,.vl-ui-data-card:focus-visible,.vl-ui-icon-action:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      @media(forced-colors:active){.vl-ui-compact-pill:focus-visible,.vl-ui-data-card:focus-visible,.vl-ui-icon-action:focus-visible{outline-color:Highlight}}
      .vl-ui-icon-action .vl-live-air-health-tooltip{
        position:absolute;z-index:4;inset-inline-start:50%;bottom:calc(100% + 7px);max-width:180px;
        transform:translateX(-50%) translateY(3px);padding:5px 8px;border:1px solid var(--lime,var(--public-brand-lime));
        border-radius:var(--radius-md,10px);background:#fff;color:var(--green,var(--public-brand-green));
        font-size:var(--vl-meta-size,var(--public-meta-size));font-weight:600;line-height:1.3;white-space:normal;
        opacity:0;pointer-events:none;transition:opacity .14s ease,transform .14s ease
      }
      .vl-ui-icon-action:hover .vl-live-air-health-tooltip,.vl-ui-icon-action:focus-visible .vl-live-air-health-tooltip{opacity:1;transform:translateX(-50%) translateY(0)}
      .vl-ui-section-heading{
        display:block;margin:0;color:var(--heading,var(--public-heading));font-size:var(--vl-panel-heading-size,var(--public-data-size));font-weight:var(--vl-panel-heading-weight,700);
        line-height:var(--vl-panel-heading-lh,1.35);letter-spacing:var(--vl-panel-heading-track,-.18px);
        padding-inline-start:10px;border-inline-start:3px solid var(--lime,var(--public-brand-lime))
      }
      .vl-ui-freshness-stamp{
        display:inline-flex;align-items:center;gap:5px;width:fit-content;max-inline-size:100%;min-inline-size:0;
        box-sizing:border-box;color:var(--muted,var(--public-muted));
        font-size:var(--vl-meta-size,var(--public-meta-size));font-weight:600;line-height:1.35
      }
      /* Keep the full timestamp legible in narrow cards, even when a page-level stamp
         style uses nowrap. The icon retains its fixed size; the label may reflow. */
      .vl-ui-freshness-stamp>span{min-inline-size:0;white-space:normal;overflow-wrap:anywhere}
      .vl-ui-freshness-stamp.is-stale{padding:4px 8px;border-radius:var(--public-control-radius);background:var(--public-status-neutral-surface);color:var(--public-status-neutral-ink)}
      .vl-ui-freshness-icon{flex:0 0 15px;width:15px;height:15px;fill:currentColor}
    `}</style>
  );
}
