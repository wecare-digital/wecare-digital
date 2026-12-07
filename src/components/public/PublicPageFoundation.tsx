import React from 'react';

/** Route-lifetime public-only design foundation. Also mounted by the owner-checked Vault. */
export default function PublicPageFoundation(): React.ReactElement {
  return <>
    <style jsx global>{`
          :where(main){min-inline-size:0;max-inline-size:100%;overflow-wrap:anywhere}
          :where(main img,main video){max-inline-size:100%}
          :where(main input,main select,main textarea){min-inline-size:0;max-inline-size:100%}
          @media(max-width:767px){h1,h2,h3{text-wrap:balance}}
          /* Public route-lifetime styles: no private root, UA check or layout wrapper.
             The common token values are also available to the isolated staff theme. */
          @media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
            html:root {
              --public-body-size:var(--public-enlarged-body-size);
              --public-mobile-hero-size:var(--public-enlarged-hero-size);
              --public-narrow-hero-size:var(--public-enlarged-hero-size);
              --public-section-size:var(--public-enlarged-section-size);
              --public-mobile-section-size:var(--public-enlarged-section-size);
              --public-mobile-card-size:var(--public-enlarged-feature-size);
              --public-feature-heading-size:var(--public-enlarged-feature-size);
              --public-mobile-form-font-size:var(--public-enlarged-form-size);
              --public-mobile-cta-font-size:var(--public-enlarged-cta-size);
              --public-responsive-cta-size:var(--public-enlarged-cta-size);
            }
          }

          /* One responsive shelf foundation; cards keep their own content and palette. */
          [data-public-shelf-track]{
            display:flex;flex-wrap:nowrap;gap:16px;align-items:stretch;
            box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0;padding:4px;
            list-style:none;overflow-x:auto;overflow-y:hidden;overscroll-behavior-inline:contain;
            scroll-padding-inline:4px;-webkit-overflow-scrolling:touch;
          }
          [data-public-shelf-track][data-progress-ready="true"]{scrollbar-width:none}
          [data-public-shelf-track][data-progress-ready="true"]::-webkit-scrollbar{display:none}
          [data-public-shelf-track]:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:13px}
          [data-public-shelf-card]{
            --public-shelf-card-padding:18px;
            display:flex;flex:0 0 min(100%,224px);min-width:0;max-width:100%;min-height:274px;
            box-sizing:border-box;border-radius:13px;overflow-wrap:anywhere;box-shadow:none;
          }
          [data-public-shelf-progress]{--public-progress-height:6px;min-width:0;width:100%}
          @media(max-width:279px){[data-public-shelf-card]{--public-shelf-card-padding:10px}}
          @media(forced-colors:active){[data-public-shelf-track]:focus-visible{outline-color:Highlight}}

          /* The normal and secure-file shells share the same responsive action rail. */
          :is(.public-action-tail,.vault-public-action-tail){
            width:100%;max-width:var(--public-content-max);margin:0 auto;
            padding:0 var(--public-responsive-gutter) var(--public-page-bottom);
            padding-left:var(--public-safe-gutter-left);padding-right:var(--public-safe-gutter-right);
            box-sizing:border-box;font-family:var(--font-sans);color:var(--public-text);
            min-width:0;overflow-x:hidden;overflow-x:clip;
          }
        `}</style>
    <span hidden aria-hidden="true" data-public-type-scale="unified-v2" />
  </>;
}
