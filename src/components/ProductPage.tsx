import { whatsappServiceLink } from '../config/whatsappServiceEntries';
import React from 'react';
import PageShell from './public/PageShell';
import RotatingHero from './RotatingHero';
import ProductBlogPanel from './ProductBlogPanel';
import { type Crumb } from './Breadcrumbs';
import type { ProductDef } from '../content/products';
import type { BlogCard } from '../lib/public-blog';
import PolicyDetails from './public/PolicyDetails';
import ProductBuyBox from './ProductBuyBox';
import { productCheckoutLine } from '../config/productCheckout';
import { PRODUCT_SKU_BY_SLUG, productDisplaySku, productPolicyCopy } from '../content/productCommerce';

/**
 * One layout for every product page. Copy comes from src/content/products.ts.
 *
 * SELF-STYLING, like BrandBadge, RotatingHero, WorkflowTerminal and LegalDocument:
 * styled-jsx cannot scope a composite component from its parent, so this owns every rule
 * it needs and the route file owns nothing but which product to render.
 *
 * Classes are pdp- prefixed. The globally imported src/styles/*.css declares unscoped rules
 * for generic names and styled-jsx does not shield a page from them.
 *
 * TYPE COMES OFF THE established product-page design contract, so sibling product pages
 * stay visually consistent rather than drifting into accidental one-off typography:
 * section h2 on the 700 rung (heavier than the hero h1's 600, which is the site's deliberate
 * inversion), card headings at 22px/700/-.25px, and the single body level at
 * 20px/400/1.4/-.125px.
 *
 * POLICY OWNERSHIP. Commerce pages render their SKU + PolicyDetails here. Non-commerce
 * ProductPage routes use the shared _app fallback after the page body. The retired
 * boundary-note card must not return as a second disclosure style.
 */

interface ProductPageProps {
  product: ProductDef;
  /**
   * OPTIONAL RIGHT-HAND BLOG PANEL. When cards are passed (today only /anew/, from its
   * getStaticProps), the page becomes a two-column grid on a wide screen: product copy left, the
   * ProductBlogPanel right. Omit it - every other product page does - and the layout is byte-for-
   * byte what it was: one 700px column, no grid, no panel. That is why the grid rules below are
   * scoped to .pdp-wrap.has-aside.
   */
  blogCards?: BlogCard[];
  blogCategories?: string[];
  /** Heading for the optional blog panel. Defaults to the panel's own default when omitted. */
  blogHeading?: string;
  /** Canonical route for nested child pages. Defaults to /{product.slug}/. */
  canonicalPath?: string;
  /**
   * OPT-IN BREADCRUMB above the product copy. Omit it and the page renders byte for byte what it
   * rendered before, which is what keeps the eight non-shop routes that mount this component - the
   * the customer-service entries and their pinned tests untouched.
   *
   * OPT-IN RATHER THAN ALWAYS-ON, AND THAT IS THE DECISION. Those eight are not shop members, so a
   * Home / Shop / <Name> trail would be a false statement on them. The eight products pass one:
   * /shop/<slug>/ has rendered Home / Shop / <Product> since 2026-10-10 while these pages rendered
   * no breadcrumb at all, so going /shop/ to /anew/ dropped the trail entirely. That break is what
   * this prop closes.
   */
  crumbs?: Crumb[];
  /**
   * OPTIONAL commerce checkout node. When present, it owns the route's single Checkout action and
   * suppresses the generic conversation CTA above it. Payment mode is chosen only after cart review.
   */
  belowCta?: React.ReactNode;
  /** Optional route-specific surface rendered after the rotating hero band and before the standard product content. */
  afterHero?: React.ReactNode;
  /** Route-specific opt-out for the standard explainer/CTA body when the after-hero surface is the product experience. */
  suppressProductDetails?: boolean;
  /**
   * Route-level opt-in to the Home-aligned public mobile hero foundation. Keep this explicit:
   * migrating one bespoke ProductPage experience must not silently restyle every sibling route.
   */
  mobileFoundation?: boolean;
}

// The SITE constant that used to live here is gone: PageMeta owns the origin now, so
// keeping a second copy of it here would be a second place for it to be wrong.

// Catalogue artwork belongs on /shop/ only. Product and request detail pages deliberately
// render no catalogue tile: their visual identity is the shared rotating hero band.
const ProductPage: React.FC<ProductPageProps> = ( {
  product,
  blogCards,
  blogCategories,
  blogHeading,
  canonicalPath,
  crumbs,
  belowCta,
  afterHero,
  suppressProductDetails = false,
  mobileFoundation = true,
} ) => {
  const hasAside = Array.isArray( blogCards ) && blogCards.length > 0;
  const sku = productDisplaySku( product.slug );
  const policy = PRODUCT_SKU_BY_SLUG[ product.slug ] ? productPolicyCopy( product.slug, product.name, product.note ) : null;
  const checkoutNode = belowCta ?? ( product.slug !== 'niji-setu' && productCheckoutLine( product.slug ) ? <ProductBuyBox slug={ product.slug } /> : null );
  const checkoutOwnedByBuyBox = Boolean( checkoutNode );
  return (
  <>
    <RotatingHero
      ariaLabel={ product.name }
      badgeLabel={ `${product.name} by WECARE.DIGITAL` }
      frame={ product.frame }
      words={ product.words }
      sub={ product.sub }
      afterHero={ afterHero }
      mobileFoundation={ mobileFoundation }
    >
      <div className={ hasAside ? 'pdp-wrap has-aside' : 'pdp-wrap' }>
      <PageShell title={ product.title } description={ product.description }
        canonical={ canonicalPath ?? `/${product.slug}/` }
        crumbs={ crumbs?.map( ( { label, href } ) => ( { name: label, href } ) ) }>
      { !suppressProductDetails && (
      <section className={ mobileFoundation ? 'pdp uses-mobile-foundation' : 'pdp' } aria-label={ `About ${product.name}` }>
        <h2 className="pdp-h2">{ product.sectionHeading }</h2>
        {/* The lead may hold more than one paragraph, split on a blank line (\n\n) in the source,
            the same way the boundary note does - so an opener line can sit above the main
            paragraph. A single-paragraph lead - every product but /anew/ - renders exactly one
            <p className="pdp-lead">, byte-for-byte what it was before. */}
        { product.lead.split( /\n{2,}/ ).map( ( para, i ) => (
          <p className="pdp-lead" key={ i }>{ para.trim() }</p>
        ) ) }

        <ul className="pdp-points">
          { product.points.map( ( point, i ) => (
            <li className="pdp-point" key={ point.heading }>
              <span className="pdp-point-n">{ i + 1 }</span>
              <div>
                {/* h3, NOT a strong. This is the same defect fixed on /grahak-os/ for its six
                    capability cards, and the same fix - see the note beside .pp-strip-title
                    there. Measured before this change: every one of the fourteen routes this
                    component renders had an outline of exactly H1 + H2, so the three points
                    that carry the actual argument of the page had no heading semantics at
                    all. A screen-reader user skimming by heading - which is the primary way
                    that is done - could not reach them, and they were absent from the
                    document outline entirely.

                    h3 is the correct rung, not h2: these sit under .pdp-h2 inside the same
                    section, so h2 -> h3 is a step with no level skipped.

                    NOT a <dl>. That was floated as "more precise" and it is the worse
                    choice: a <dt> cannot be a heading, so it would fix the outline for
                    nobody while giving up the heading navigation that is the entire point,
                    and screen-reader support for description lists is uneven. These are
                    three titled points, and a titled thing wants a heading.

                    The .pdp-point-t rule below already declares display and margin outright,
                    so the UA stylesheet's 1em h3 margin never applies and promoting the tag
                    moves nothing: the card-heading rung stays 22px/700/lh 27.94px/ls -.25px
                    with a 6px gap to the body copy, measured identical before and after. */}
                <h3 className="pdp-point-t">{ point.heading }</h3>
                <p className="pdp-p">{ point.body }</p>
              </div>
            </li>
          ) ) }
        </ul>

        { !!product.detailTools?.length && (
          <section className="pdp-detail-tools" aria-label="Product tools">
            <h2 className="pdp-h2">Free tools</h2>
            <ul className="pdp-points">
              { product.detailTools.map(tool => (
                <li key={tool.href} className="pdp-detail-tool">
                  <h3 className="pdp-point-t"><a className="pdp-tool-link" href={tool.href}>{tool.label}</a></h3>
                  <p className="pdp-p">{tool.description}</p>
                </li>
              )) }
            </ul>
          </section>
        ) }

        {/* Non-commerce routes keep their route-specific conversation CTA. Commerce routes pass
            belowCta, which suppresses this row entirely so the route has only one Checkout action.
            A second non-commerce CTA remains supported for the few routes that explicitly define it. */}
        { !checkoutOwnedByBuyBox && (
          <div className="pdp-ctas">
            <a className="pdp-cta" data-wc-action="primary" data-wc-action-arrow="" href={ whatsappServiceLink( product.slug ) || product.ctaHref }>
              <span>{ product.ctaLabel }</span>
            </a>
            { product.ctaHref2 && product.ctaLabel2 && (
              <a className="pdp-cta" data-wc-action="secondary" data-wc-action-arrow="" href={ product.ctaHref2 }><span>{ product.ctaLabel2 }</span></a>
            ) }
          </div>
        ) }

        {/* Commerce checkout slot. ProductBuyBox renders the one compact Checkout
            action plus its price rail. Routes without commerce omit belowCta and keep the
            route-specific conversation CTA above. */}
        { checkoutNode }

        { sku && (
          <div className="pdp-commerce">
            <p className="pdp-sku" data-wc-no-translate="true"><strong>SKU:</strong> <span className="pdp-sku-value">{ sku }</span></p>
            { policy && <PolicyDetails
              shipping={ policy.shipping }
              returns={ policy.returns }
              refunds={ policy.refunds }
              disclaimer={ policy.disclaimer }
            /> }
          </div>
        ) }

        {/* Non-commerce ProductPage routes use the shared _app PolicyDetails fallback.
            Do not render the legacy boundary-note card here as a second disclosure style. */}

        {/* Contribute + Subscribe + Share is mounted once by _app after the route policy.
            ProductPage must not add a second page-level action dock. */}


      </section>
      ) }

        <style jsx>{`
          /* PHASE-1 UNIT (product pages): layered-defence min-width:0 containment so a long
             unbreakable token - a SKU value, a long point heading, a URL in body copy - cannot
             force the whole page to scroll sideways at the 200%-zoom extreme. RotatingHero
             already caps the hero band with minmax(0,1fr) tracks (Unit 1) and the two-column
             .has-aside grid uses minmax(0,1fr) below, but a grid/flex child's default
             min-width:auto still lets an un-wrappable child push past its track; pinning it to 0
             here makes the content column shrink instead of overflowing. The tap floor is already
             met (.pdp-cta is var(--public-cta-height)=52px >= 44px) and the notch inset is owned
             upstream by Header/Layout, so this unit is containment-only, matching how the home
             unit carried no inline --safe-top/--tap-min. */
          .pdp{max-width:min(var(--public-reading-max),100%);min-width:0;overflow-wrap:anywhere}
          .pdp-h2{
            font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
            letter-spacing:var(--public-section-tracking);color:var(--public-heading);margin:0 0 22px;
          }
          /* Narrative lead copy stays on the canonical public body rung. */
          .pdp-lead{font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body);margin:0 0 34px}
          /* When a lead is split into an opener + a main paragraph (today only /anew/), the
             paragraphs sit 16px apart; the 34px below the LAST lead stays as the gap before the
             points. A single-paragraph lead is always :last-of-type, so it keeps 34px untouched. */
          .pdp-lead:not(:last-of-type){margin-bottom:16px}

          .pdp-points{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:20px;min-width:0}
          /* min-width:0 on the flex row + its text column lets a long heading/body wrap instead
             of widening the row; the numbered marker keeps its fixed 34px via flex:0 0 auto. */
          .pdp-point{display:flex;gap:16px;align-items:flex-start;min-width:0}
          .pdp-detail-tools{margin-top:var(--public-hero-section-gap);min-width:0}
          .pdp-detail-tool{min-width:0}
          .pdp-tool-link{display:inline-flex;align-items:center;min-height:44px;max-width:100%;color:var(--public-brand-green);text-decoration:underline;overflow-wrap:anywhere}
          .pdp-tool-link:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
          .pdp-point>div{min-width:0}
          /* The .22 lime tint: the contract's quiet treatment, right for a counter that
             labels rather than acts. Full-strength lime is reserved for the CTA below. */
          .pdp-point-n{
            flex:0 0 auto;width:34px;height:34px;border-radius:50%;
            display:grid;place-items:center;
            background:var(--public-lime-tint);color:var(--public-brand-green);
            font-size:15px;font-weight:700;
          }
          .pdp-point-t{display:block;margin:5px 0 6px;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading);overflow-wrap:break-word}
          .pdp-p{font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body);margin:0;overflow-wrap:break-word}

          /* The CTA row. One or two pills, wrapping rather than overflowing on a narrow
             viewport. margin-top:30px lives HERE, not on .pdp-cta, so a page with a single pill
             keeps the exact gap it had before the wrapper existed — the anchor's own line box
             contributed no height, so moving the margin up one level is a no-op for single-CTA
             pages (RequestNotes.test.ts pins this). gap:12px separates a two-CTA pair. */
          .pdp-ctas{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-top:30px}
          /* Full-strength #d1f470 with #1a3a2a type - the contract's own-surface pairing -
             and 2px because the hairline rule is that 2px means hoverable. */
          .pdp-cta{
            display:inline-flex;align-items:center;justify-content:center;min-height:var(--public-cta-height);max-width:100%;min-width:0;text-align:center;overflow-wrap:anywhere;
            padding:8px clamp(8px,6vw,26px);border:var(--public-cta-border) solid var(--public-brand-green);border-radius:var(--public-cta-radius);
            background:var(--public-brand-lime);color:var(--public-brand-green);font-size:var(--public-cta-font-size);font-weight:var(--public-cta-font-weight);text-decoration:none;
            transition:background-color .2s,transform .2s,box-shadow .2s;
          }
          .pdp-cta:hover{background:#fff;transform:translateY(-2px);box-shadow:var(--public-lift-shadow)}
          .pdp-cta:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
          @media(max-width:767px){
            .pdp.uses-mobile-foundation .pdp-h2{font-size:var(--public-mobile-section-size)}
            .pdp.uses-mobile-foundation .pdp-point-t{font-size:var(--public-feature-heading-size)}
            .pdp.uses-mobile-foundation .pdp-cta{font-size:var(--public-mobile-cta-font-size)}
            .pdp.uses-mobile-foundation :global(.checkout-action){font-size:var(--public-mobile-cta-font-size)}
          }
          /* MICROCOPY under the CTA row now uses the shared global .wc-sweep-note class
             (src/styles/inner-ux.css) - the footer-tagline lime sweep on hover - so there is no
             per-page copy of it here. The element carries className="wc-sweep-note" above. */

          /* A ROOMIER QUIET CARD, STILL A 1px HAIRLINE. Geometry is the house quiet-card trio
             - padding:22px, 1px #e5e7eb, 14px radius - the same declaration as
             CheckoutIdentityCard, CheckoutProfile, .lgd-toc and .ord-nodetails, and the 14px
             the home page's closing panel uses. #fcfdfb is the site's near-white (Header's
             .nav-menu, Layout's dropdown), and it is honestly about one step per channel off
             the hero's #fff: it is not a tint that registers on its own, so what reads as a
             card here is the hairline, the padding and the ink, with the fill only keeping
             the block from looking like loose text. Deliberately NOT rgba(209,244,112,.22):
             that tint is this page's quiet marker treatment and is already spent on
             .pdp-point-n eleven lines up, while full-strength #d1f470 is the CTA - a boundary
             statement in either would be a third lime element in one column. No lime top
             border for the same reason (Header and SupportWidget pair #fcfdfb with a 3px
             #d1f470 edge), which also keeps the border rule intact: 1px static, 2px
             hoverable. Type is the legal-copy rung 17px/400/-.05px from .lgd-p, at
             .cl-value's 1.55 line-height, on the single public body colour rgba(0,0,0,.898).
             It was 16px/rgba(0,0,0,.54) - the faintest text on the page, which is the wrong
             treatment for a statement that has to be read, so the quiet now comes from size
             and surface rather than faded ink. No mobile step-down: 17px is the base size. */
          .pdp-commerce{margin:22px 0 0}
          .pdp-sku{
            margin:0;font-size:var(--public-data-size);font-weight:400;line-height:var(--public-body-leading);
            letter-spacing:-.05px;color:var(--public-muted);overflow-wrap:break-word;
          }
          .pdp-sku strong{color:var(--public-brand-green);font-weight:700}
          /* word-break:break-word so the single unbroken SKU token (no spaces) can split -
             overflow-wrap alone will not break a continuous code - keeping the 200%-zoom extreme
             from being pushed wide by one long value. */
          .pdp-sku-value{color:var(--public-muted);word-break:break-word}
          /* THE TWO-COLUMN WRAP, SCOPED TO .has-aside so every other product page is untouched.
             Default (no aside): a plain block, so .pdp keeps its own 700px measure exactly as
             before. With an aside: a grid - a flexible product column on the left and a fixed
             blog rail on the right, with a 40px gutter. The split starts at 768px so the panel
             sits on the RIGHT on tablets and every desktop width, only stacking below the copy
             on phones. These classes live on nodes OUTSIDE .pdp, but styled-jsx scopes by
             component not by element, so one block styles the whole return tree. */
          /* THESE THREE NODES LIVE OUTSIDE section.pdp, so they do NOT carry this component's
             styled-jsx hash (the hash is only injected onto JSX inside the subtree the <style jsx>
             sits in - here, .pdp and its children). Without :global(), styled-jsx compiles the
             selectors to require the hash on .pdp-wrap/.pdp-aside, which those elements never get,
             so the whole two-column grid silently never applies and the blog panel drops below the
             copy. :global() opts them out of hashing so the rules match the real elements. The
             selectors stay specific enough (.pdp-wrap.has-aside, .pdp-crumbs, .pdp-aside) that
             they cannot leak to other components. */
          :global(.pdp-wrap){display:block;min-width:0}
          :global(.pdp-aside){margin:48px 0 0}
          /* SPANNING BOTH TRACKS IS WHAT KEEPS /anew/ INTACT. With an aside, .pdp-wrap is a
             two-track grid at >=768px, so an unspanned trail would take the product column and
             push the copy into the blog rail. Unscoped (no .has-aside) this would be a no-op on
             the other seven product pages, where .pdp-wrap is a block - but scoping it says which
             layout it is for. */
          :global(.pdp-wrap.has-aside .page-shell-crumbs){grid-column:1 / -1}
          @media(min-width:768px){
            :global(.pdp-wrap.has-aside){
              display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,480px);
              column-gap:40px;align-items:start;
            }
            /* The product column keeps its own 700px cap inside the flexible track so the copy
               measure is unchanged; the grid track just stops it stretching under the panel. */
            :global(.pdp-wrap.has-aside .pdp){max-width:700px}
            /* The panel sits at the TOP of the content row (align-items:start) and sticks there
               as the product column scrolls past, so it reads as "beside the section, after the
               header" rather than drifting down. 24px clears the fixed site header. */
            :global(.pdp-wrap.has-aside .pdp-aside){margin:0;position:sticky;top:24px;align-self:start}
          }
        `}</style>

      { !suppressProductDetails && hasAside && (
        <div className="pdp-aside">
          <ProductBlogPanel cards={ blogCards! } heading={ blogHeading } categories={ blogCategories } />
        </div>
      ) }
      </PageShell>
      </div>
    </RotatingHero>
  </>
  );
};

export default ProductPage;
