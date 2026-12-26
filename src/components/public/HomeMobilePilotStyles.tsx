/** Home-specific presentation uses the same shared approved mobile type tokens. */
export default function HomeMobilePilotStyles() {
  return <style jsx global>{`
/* Fix 4: Home only. Keep the in-flow tooltip and the original open-menu clearance. */
/* Use explicit positive open-state override rather than a nested :not(:has()).
   Both rules write the physical property used by the shared action rail. */
/* No transition: the global reduced-motion 0.01ms duration would otherwise animate the swap. */
body:has(main.home-shell) .public-action-tail{padding-bottom:calc(var(--public-page-bottom) - 24px);transition:none}
body:has(main.home-shell) .public-action-tail:has(> .public-share[data-dock-menu-open='true']){padding-bottom:var(--public-page-bottom)}
/* On watch-width screens the fixed header and support pill can cover the
   entire reading area. Keep support reachable in source order after the footer. */
@media(max-width:259px) {
  body:has(main.home-shell) .wc-langbar {
    position:static;
    align-items:center;
    margin:12px auto;
    padding-bottom:var(--safe-bottom,0px);
  }
}
@media(max-width:767px){
  body:has(main.home-shell) .public-action-tail .public-share.has-contribute{margin-top:14px}
  body:has(main.home-shell) footer.ft-footer .brand-lockup.public-footer.compact img{height:52px}
}
/* Home-specific runtime and closing-panel presentation; shared type roles are promoted in the public shell. */
@media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
  main.home-shell{--home-pilot-section-size:var(--public-enlarged-section-size)}
  main.home-shell .home-head{font-size:var(--public-enlarged-hero-size);line-height:1.1}
  main.home-shell .home-head-line{white-space:normal;overflow-wrap:anywhere}
  main.home-shell .home-everything-title,main.home-shell .home-flow-intro-title,main.home-shell .home-flow-title,main.home-shell .home-who-title,main.home-shell .cb.home-close .home-close-title{font-size:var(--home-pilot-section-size);max-width:100%}
  main.home-shell .home-flow-list strong{font-size:var(--public-feature-heading-size)}
  main.home-shell .cb.home-close .home-close-cta{white-space:normal}
  main.home-shell .cb.home-close .home-close-eyebrow{font-size:16px}
  main.home-shell .wt-wrap .wt-request,main.home-shell .wt-wrap .wt-call-text,main.home-shell .wt-wrap .wt-time,main.home-shell .wt-wrap .wt-foot{font-size:18px}
  main.home-shell .wt-wrap .wt-line-text,main.home-shell .wt-wrap .wt-ai-text,main.home-shell .wt-wrap .wt-lane-name,main.home-shell .wt-wrap .wt-rollup-item{font-size:17px}
  main.home-shell .wt-wrap .wt-ai-tag,main.home-shell .wt-wrap .wt-lane-detail{font-size:16px}
  main.home-shell .wt-wrap .wt-bar-title{font-size:clamp(16px,4.5vw,18px)}
  .public-action-tail .public-share .ps-kicker{font-size:19px;line-height:1.25;white-space:normal}
  footer.ft-footer .ft-tagline{font-size:var(--public-footer-tagline-size);line-height:1.5}
  .wc-langbar{--public-mobile-form-font-size:18px}
  /* Outrank component-local styled-jsx rules regardless of mount order. */
  .wc-langbar[data-wc-no-translate="true"] .wc-pill .wc-chip,
  .wc-langbar[data-wc-no-translate="true"] .wc-panel .wc-search input,
  .wc-langbar[data-wc-no-translate="true"] .wc-panel .wc-row{font-size:18px}
}
  `}</style>;
}

