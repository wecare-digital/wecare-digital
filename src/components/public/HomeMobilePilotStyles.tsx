/** Route-lifetime style: render only on Home until the device pilot is approved. */
export default function HomeMobilePilotStyles() {
  return <style jsx global>{`
/* Home-only pilot: mounted by HomePage, never by other routes or Workspace. */
@media (max-width:767px), (max-width:1024px) and (any-pointer:coarse), (horizontal-viewport-segments:2) {
  header.hdr .nav-menu .nav-products-cue-row.is-hidden{display:none}
  header.hdr .nav-menu .nav-cols{row-gap:4px}
  header.hdr .nav-menu .nav-col{gap:4px}
}
@media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
  main.home-shell{--public-body-size:22px;--public-feature-heading-size:clamp(24px,6.2vw,26px);--home-pilot-section-size:clamp(30px,8vw,36px)}
  main.home-shell .home-head{font-size:clamp(30px,10.3vw,44px);line-height:1.1}
  main.home-shell .home-head-line{white-space:normal;overflow-wrap:anywhere}
  main.home-shell .home-flow-title,main.home-shell .cb.home-close .home-close-title{font-size:var(--home-pilot-section-size);max-width:100%}
  main.home-shell .home-flow-list strong{font-size:var(--public-feature-heading-size)}
  main.home-shell .cb.home-close .home-close-cta{font-size:20px;white-space:normal}
  main.home-shell .cb.home-close .home-close-eyebrow{font-size:16px}
  header.hdr .nav-menu{--public-mobile-form-font-size:18px}
  header.hdr .nav-menu .nav-item,header.hdr .nav-menu .nav-child{font-size:22px;min-height:var(--public-nav-row-mobile)}
  header.hdr .nav-menu .nav-group-label{font-size:17px}
  header.hdr .nav-menu .nav-search{font-size:18px}
  header.hdr .nav-menu .nav-result-description{font-size:16px}
  header.hdr .nav-menu .nav-products-scroll{max-height:364px;overscroll-behavior:auto}
  main.home-shell .wt-wrap .wt-request,main.home-shell .wt-wrap .wt-call-text{font-size:18px}
  main.home-shell .wt-wrap .wt-line-text,main.home-shell .wt-wrap .wt-ai-text,main.home-shell .wt-wrap .wt-lane-name,main.home-shell .wt-wrap .wt-rollup-item{font-size:17px}
  main.home-shell .wt-wrap .wt-time,main.home-shell .wt-wrap .wt-ai-tag,main.home-shell .wt-wrap .wt-lane-detail,main.home-shell .wt-wrap .wt-foot{font-size:16px}
  main.home-shell .wt-wrap .wt-bar-title{font-size:clamp(16px,4.5vw,18px)}
  .public-action-tail .public-share .ps-kicker{font-size:19px;line-height:1.25;white-space:normal}
  footer.ft-footer .ft-tagline{font-size:20px;line-height:1.5}
  .wc-langbar{--public-mobile-form-font-size:18px}
  /* Outrank component-local styled-jsx rules regardless of mount order. */
  .wc-langbar[data-wc-no-translate="true"] .wc-pill .wc-chip,
  .wc-langbar[data-wc-no-translate="true"] .wc-panel .wc-search input,
  .wc-langbar[data-wc-no-translate="true"] .wc-panel .wc-row{font-size:18px}
}
@media (min-width:280px) and (max-width:340px){
  header.hdr .nav-menu .nav-item,header.hdr .nav-menu .nav-child{font-size:20px}
}
@media (horizontal-viewport-segments:2){
  main.home-shell .home-head{font-size:34px}
  main.home-shell{--home-pilot-section-size:32px}
}
  `}</style>;
}
