import { SHOP_LISTING_DESCRIPTION } from './ShopListingHead';
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import CheckoutAction from './CheckoutAction';
import { addProductLine } from './ProductBuyBox';
import { quickCheckoutLine } from '../config/productCheckout';
import { fetchShopCataloguePrices, type ServicePrice } from '../lib/servicePricing';
import { ORDER_REQUESTS } from '../lib/orderRequestSelection';
import { rupeesFromFormattedPrice, trackMetaAddToCart } from '../lib/metaPixel';
import PublicNotice from './public/PublicNotice';
import RotatingHero from './RotatingHero';
import PageShell from './public/PageShell';
import BlogSearch from './BlogSearch';
import { PublicProgressSlider } from './PublicProgress';
import BrandLockup from './BrandLockup';
import { homeHeroWords } from '../lib/publicHeroRotation';
import { type ShopListing } from '../content/shopProducts';
import { rankPublicContent, NAV_DISCOVERY } from '../lib/navigationSearch';

/** Display-only summaries. The generated ProductsTable projection remains
 * authoritative for full catalogue descriptions, search terms, prices and routes.
 * Keep material limitations in full service details and do not invent benefits. */
const SHOP_CARD_COPY: Readonly<Record<string, string>> = {
  "grahak-os": "One workflow consultation. Deployment, integrations and third-party charges are separate unless agreed.",
  "vayulok": "Local air-quality and weather insights; data may be delayed.",
  "sehat": "Medical travel and appointment planning.",
  "elsewhere-visa": "Visa preparation, paperwork and tracking.",
  "elsewhere-trip": "Personalised trip and itinerary planning.",
  "elsewhere-activities": "Activity planning around your itinerary.",
  "expo-week": "Discover travel ideas at a virtual fair.",
  "dastavez-drafting": "Business document drafting and review.",
  "dastavez-registration": "Registration paperwork and filing support.",
  "dastavez-legal-reference": "Legal research and official references; not legal advice.",
  "guided-resolution": "Guided resolution and next-step coordination.",
  "file-assist": "Organise and submit case materials.",
  "paperwork": "Document preparation for active matters.",
  "ritual-guru-puja-guidance": "Self-led puja guidance; practice varies by family, region and tradition.",
  "ritual-guru-diy-puja-kit": "Puja essentials with a simple checklist.",
  "ritual-guru-ritva": "Traditional Panchang, astrology and Vastu guidance.",
  "anew": "Written reflection for a decision you are weighing. No calls.",
  "hunar-kaushal": "Focused learning and skills development. No accredited qualification or job guarantee.",
  "hunar-prastuti": "CV, profile and pitch deck support. No invented claims or guaranteed outcomes.",
  "merchandise": "WECARE.DIGITAL partner merchandise.",
  "kiosk": "Kiosk setup for supported locations."
};
// Home is the palette authority. Retain the established Home pale-lime
// panel as a fifth swatch, not a second invented hero colour.
const SHOP_CARD_FILLS = [
  ...homeHeroWords( ['amber', 'purple', 'green', 'royal blue'] ).map( ( { tint } ) => tint ),
  'var(--public-home-surface)',
];
type ShopDisplayListing = ShopListing & { discoveryStatus?: 'Pricing not listed' | 'Not launched' | 'Free tool' };
// Existing public navigation destinations and MatterCount tools that do not
// yet have a commerce listing. These are browse-only; never invent a SKU,
// imply booking/launch availability, or feed them into cart/payment.
const DISCOVERY_LISTINGS: ShopDisplayListing[] = [
  { slug:'atmos-mattercount', name:'MatterCount', blurb:'Environmental records and sustainability tracking. Scope and availability are being defined.', href:'/atmos/mattercount/', discoveryStatus:'Pricing not listed', source:'catalogue' },
  { slug:'elsewhere-rail', name:'Elsewhere · Rail', blurb:'Rail journey enquiries. Availability and booking depend on the provider.', href:'/elsewhere/rail/', discoveryStatus:'Pricing not listed', source:'catalogue' },
  { slug:'elsewhere-cruise', name:'Elsewhere · Cruise', blurb:'Cruise journey enquiries. Availability and booking depend on the provider.', href:'/elsewhere/cruise/', discoveryStatus:'Pricing not listed', source:'catalogue' },
  { slug:'niji-setu-parichay', name:'Niji Setu · Parichay', blurb:'Planned digital bio and personal profile tool.', href:'/niji-setu/parichay/', discoveryStatus:'Not launched', source:'catalogue' },
  { slug:'niji-setu-khata', name:'Niji Setu · Khata', blurb:'Planned professional invoice creation tool.', href:'/niji-setu/khata/', discoveryStatus:'Not launched', source:'catalogue' },
  { slug:'udyam-bids', name:'UdyamBids', blurb:'Tender discovery and tracking are not yet available.', href:'/udyam-bids/', discoveryStatus:'Not launched', source:'catalogue' },
  { slug:'get-kosh', name:'GetKosh', blurb:'Prepaid card services are not yet available.', href:'/get-kosh/', discoveryStatus:'Not launched', source:'catalogue' },
  { slug:'mattercount-energy-calculator', name:'MatterCount · Energy calculator', blurb:'A browser-based factory energy saving estimate.', href:'/atmos/mattercount/energy-calculator/', discoveryStatus:'Free tool', source:'catalogue' },
  { slug:'mattercount-permit-tracker', name:'MatterCount · Permit tracker', blurb:'A register of permit limits and renewal dates.', href:'/atmos/mattercount/permit-tracker/', discoveryStatus:'Free tool', source:'catalogue' },
  { slug:'mattercount-scope-1-2-inventory', name:'MatterCount · Scope 1 and 2 inventory', blurb:'Build an activity-data inventory from quantities and dates you enter.', href:'/atmos/mattercount/scope-1-2-inventory/', discoveryStatus:'Free tool', source:'catalogue' },
  { slug:'mattercount-cbam-supplier-pack', name:'MatterCount · CBAM supplier pack', blurb:'Prepare a draft data list for an EU buyer.', href:'/atmos/mattercount/cbam-supplier-pack/', discoveryStatus:'Free tool', source:'catalogue' },
];
const MAX_QUERY = 120;
const REQUEST_SKUS: Readonly<Record<string,string>> = {
  'submit-request':'RSR7M2P9', 'request-amendment':'RAM5Q8K4', 'drop-docs':'RDD9P3M7',
  'vault':'RVT6K4Q8', 'shipments-track':'SHT8M5P3', 'request-pickup':'SHP7Q4N9',
};
const REQUEST_NAMES: Readonly<Record<string,string>> = {
  'submit-request':'Request · Submit Request', 'request-amendment':'Request · Amendment',
  'drop-docs':'Request · Drop Docs', 'vault':'Request · Vault',
  'shipments-track':'Shipment · Track', 'request-pickup':'Shipment · Pickup',
};
const REQUEST_LISTINGS: ShopListing[] = ORDER_REQUESTS.map(item => ({
  slug:item.id, name:REQUEST_NAMES[item.id], sku:REQUEST_SKUS[item.id],
  blurb:item.description, href:'/orders/#request=' + item.id, source:'catalogue',
}));
// Retain the master identity in the catalogue without reviving the retired public route.
const UNAVAILABLE_LISTING: ShopListing = { slug:'niji-setu', name:'Niji Setu', sku:'NJS5K8Q3', blurb:'Currently unavailable for purchase.', href:'/shop/', source:'catalogue' };
const money = (paise: number) => new Intl.NumberFormat('en-IN', {style:'currency', currency:'INR'}).format(paise/100);

interface ShopListingViewProps {
  /** This page's slice, in order. */
  listings: ShopListing[];
  /** The whole shelf, for the search box's denominator and for filtering. */
  allListings: ShopListing[];
  /** 1-based. Page 1 is /shop/; every other page is /shop/page/N/. */
  page: number;
  totalPages: number;
}

const ShopListingView: React.FC<ShopListingViewProps> = ( { allListings, page, totalPages } ) => {
  /**
   * READ ?q= ON FIRST RENDER, because BlogSearch's no-JavaScript path is a GET form that
   * navigates to /shop/?q=... and because a search result page should be linkable. Done in a
   * lazy initialiser rather than an effect so the filtered list is correct on the FIRST paint
   * instead of flashing cards and then narrowing. `window` is guarded because this same
   * initialiser runs during the static export, where there is no location.
   *
   * VALIDATION IS A TRUNCATION, NOT A REJECTION. There is no sensible error to show a reader for
   * a long search term, and the value never reaches a regex, dangerouslySetInnerHTML, a URL or a
   * network call - it is one lowercased includes() over a handful of strings - so there is no
   * injection and no ReDoS surface to defend.
   */
  const [ query, setQuery ] = useState( () => {
    if ( typeof window === 'undefined' ) return '';
    const raw = new URLSearchParams( window.location.search ).get( 'q' );
    return raw === null ? '' : String( raw ).slice( 0, MAX_QUERY ).trim();
  } );

  const router = useRouter();
  const [ selecting, setSelecting ] = useState( '' );
  const selectingRef = React.useRef( false );
  const [ selectionError, setSelectionError ] = useState( '' );
  const [ prices, setPrices ] = useState<Awaited<ReturnType<typeof fetchShopCataloguePrices>> | null>(null);
  React.useEffect(() => { let active = true; void fetchShopCataloguePrices().then(result => { if (active) setPrices(result); }); return () => { active = false; }; }, []);
  const livePrice = (listing: ShopListing): ServicePrice | undefined => {
    if (REQUEST_SKUS[listing.slug] || listing.slug === 'contribute') return prices?.requests[listing.slug];
    const row = prices?.shop[listing.slug];
    return row?.sku === listing.sku ? row : undefined;
  };
  const checkoutListing = (listing: ShopListing): ShopListing => {
    const price = livePrice(listing);
    return { ...listing, formattedPrice: price?.available && price.paise > 0 && price.breakdown ? money(price.paise) : undefined };
  };
  const selectForCheckout = async ( listing: ShopListing ) => {
    const line = quickCheckoutLine( checkoutListing(listing) );
    if ( !line || selectingRef.current ) return;
    selectingRef.current = true;
    setSelecting( listing.slug );
    setSelectionError( '' );
    try {
      addProductLine( line );
      trackMetaAddToCart( { productId: line.productId, variantId: line.variantId, name: line.name, value: rupeesFromFormattedPrice( line.formattedPrice ), currency: 'INR' } );
      await router.push( '/checkout/' );
    } catch {
      setSelectionError( 'Could not update your cart. Try again.' );
    } finally {
      selectingRef.current = false;
      setSelecting( '' );
    }
  };
  const filtering = Boolean( query.trim() );

  const shelfListings = useMemo<ShopDisplayListing[]>( () => {
    const known = [...allListings, ...REQUEST_LISTINGS, ...(allListings.some(row => row.slug === 'niji-setu') ? [] : [UNAVAILABLE_LISTING])];
    // A later real catalogue publication replaces the browse-only entry.
    const slugs = new Set( known.map( row => row.slug ) );
    const paths = new Set( known.map( row => row.href.replace( /\/$/, '' ) ) );
    return [...known, ...DISCOVERY_LISTINGS.filter( row => !slugs.has( row.slug ) && !paths.has( row.href.replace( /\/$/, '' ) ) )];
  }, [ allListings ] );
  // Assign colours before filtering or ranking to keep every product's colour.
  const cardFillBySlug = useMemo( () => new Map( shelfListings.map( ( listing, index ) =>
    [ listing.slug, SHOP_CARD_FILLS[index % SHOP_CARD_FILLS.length] ] as const
  ) ), [ shelfListings ] );

  /**
   * Live purchase-only entries can stay in `allListings` for their
   * direct route and checkout while opting out of the public catalogue grid.
   */
  const visible = useMemo( () => {
    if ( !filtering ) return shelfListings;
    return rankPublicContent( shelfListings, query, listing => listing.name, listing => {
      const leaf = listing.name.split( '·' ).pop()?.trim() || listing.name;
      return [ listing.blurb, SHOP_CARD_COPY[ listing.slug ] || '', listing.displaySku || '', listing.sku || '', ...( NAV_DISCOVERY[ leaf ] || [] ) ];
    } );
  }, [ filtering, query, shelfListings ] );

  // One native horizontal shelf, one shared progress control. Measure actual
  // scroll travel (not product count); native touch, trackpad and keyboard
  // scrolling remain available. Modern RTL scrollLeft uses a negative offset.
  const shelfRef = React.useRef<HTMLElement>( null );
  const [ shelfProgress, setShelfProgress ] = useState( 0 );
  const [ canScrollShelf, setCanScrollShelf ] = useState( false );
  const measureShelf = React.useCallback( () => {
    const el = shelfRef.current;
    if ( !el ) return;
    const travel = Math.max( 0, el.scrollWidth - el.clientWidth );
    setCanScrollShelf( travel > 1 );
    setShelfProgress( travel > 1 ? Math.round( Math.max( 0, Math.min( 100, Math.abs( el.scrollLeft ) / travel * 100 ) ) ) : 0 );
  }, [] );
  React.useEffect( () => {
    const el = shelfRef.current;
    if ( !el ) {
      setCanScrollShelf( false );
      setShelfProgress( 0 );
      return;
    }
    // A new search starts at the first matching product, not the old offset.
    el.scrollLeft = 0;
    measureShelf();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver( measureShelf );
    observer?.observe( el );
    if ( el.firstElementChild ) observer?.observe( el.firstElementChild );
    window.addEventListener( 'resize', measureShelf );
    return () => {
      observer?.disconnect();
      window.removeEventListener( 'resize', measureShelf );
    };
  }, [ visible, measureShelf ] );
  const scrollShelf = ( value: number ) => {
    const el = shelfRef.current;
    if ( !el ) return;
    const sign = getComputedStyle( el ).direction === 'rtl' ? -1 : 1;
    el.scrollLeft = sign * Math.max( 0, el.scrollWidth - el.clientWidth ) * value / 100;
    measureShelf();
  };

  return (
    <RotatingHero
      frame="Shop"
      words={ [] }
      ariaLabel="WECARE.DIGITAL shop"
    >
      <div className="shop-in">
        <PageShell title={ page === 1 ? 'Shop' : `Shop, page ${page} of ${totalPages}` }
          description={ page === 1 ? SHOP_LISTING_DESCRIPTION : `${SHOP_LISTING_DESCRIPTION} Page ${page} of ${totalPages}.` }
          canonical={ page === 1 ? '/shop/' : `/shop/page/${page}/` }
          crumbs={ [ { name: 'Home', href: '/' }, { name: 'Shop' } ] } />

        {/* Live mode, and the count's denominator is the WHOLE shelf: "3 of 15" is the true
            answer about what was searched. The five strings are the only thing that differs from
            the blog's box. */}
        <BlogSearch
          value={ query }
          onChange={ value => setQuery( value.slice( 0, MAX_QUERY ) ) }
          resultCount={ visible.length || undefined }
          totalCount={ shelfListings.length }
          action="/shop/"
          inputId="shop-q"
          label="Search the shop"
          placeholder="Search services"
          noun="products"
        />

        { selectionError && <PublicNotice mode="inline" tone="error" message={ selectionError } /> }
        { visible.length > 0 ? (
          <div className="shop-shelf">
          <section
            ref={ shelfRef }
            className="shop-grid"
            aria-label={ filtering ? 'Matching products' : 'Catalogue' }
            tabIndex={ 0 }
            onScroll={ measureShelf }
            data-progress-ready={ canScrollShelf ? 'true' : undefined }
          >
            { visible.map( listing => {
              const price = listing.discoveryStatus ? undefined : livePrice(listing);
              const available = price?.available && !!price.breakdown;
              return (
              <article key={ listing.slug } className="shop-card"
                data-shop-discovery={ listing.discoveryStatus || undefined }
                style={ { '--shop-card-fill': cardFillBySlug.get( listing.slug ) } as React.CSSProperties }>
                <div className="shop-card-mark" aria-hidden="true"><BrandLockup compact iconOnly /></div>
                <h2 className="shop-card-name">{ listing.name }</h2>
                { listing.sku && <p className="shop-card-sku" data-wc-no-translate="true">SKU: { listing.displaySku || listing.sku }</p> }
                <p className="shop-card-tag">{ SHOP_CARD_COPY[ listing.slug ] || listing.blurb }</p>
                <span className="shop-card-foot">
                  <span className="shop-card-price" data-wc-no-translate="true">{ listing.discoveryStatus || ( listing.slug === 'niji-setu' && !available ? 'Not currently offered' : available && price?.available ? (price.paise === 0 ? 'Free' : money(price.paise)) : prices ? 'Price unavailable' : 'Checking price…' ) } {available && price?.available && price.paise > 0 && listing.slug !== 'contribute' && <small>base</small>}</span>
                  {available && price?.available && price.breakdown && price.paise > 0 && <small data-wc-no-translate="true"> · {money(price.breakdown.totalPayablePaise)} payable for one item</small>}
                </span>
                {/* Browse-only shelf visits should not download detail bundles for each card.
                    Keep crawlable links and intent-based client navigation. */}
                <div className="shop-card-actions">
                  { listing.slug !== 'niji-setu' && <Link className="shop-card-action" href={ listing.href } prefetch={ false } aria-label={ ( REQUEST_SKUS[listing.slug] ? 'Open in Orders: ' : 'Open ' ) + listing.name }>{REQUEST_SKUS[listing.slug] ? 'Open in Orders' : 'Open'}</Link> }
                  {listing.slug === 'request-pickup' && <small>Pickup availability is confirmed in Orders.</small>}
                  { !listing.discoveryStatus && quickCheckoutLine( checkoutListing(listing) ) && <CheckoutAction ariaLabel={ 'Checkout ' + listing.name } busy={ selecting === listing.slug }
                    disabled={ Boolean( selecting ) } onClick={ () => { void selectForCheckout( listing ); } }>Checkout</CheckoutAction> }
                </div>
              </article>
            ); } ) }
          </section>
          { canScrollShelf && <div className="shop-progress">
            <PublicProgressSlider value={ shelfProgress } onChange={ scrollShelf }
              aria-label="Scroll product catalogue" valueText={ shelfProgress + '%' } />
          </div> }
          </div>
        ) : (
          <div className="shop-empty" role="status" data-public-state="empty">No matches.</div>
        ) }

        <style jsx>{`
          .shop-in{width:100%;min-width:0;display:flex;flex-direction:column;gap:24px}
          .shop-in :global(.bs){margin:0}
          .shop-shelf{display:flex;flex-direction:column;min-width:0;max-width:100%;gap:0}
          .shop-grid{
            display:flex;flex-wrap:nowrap;gap:20px;align-items:stretch;
            box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0;padding:4px;
            overflow-x:auto;overflow-y:hidden;overscroll-behavior-inline:contain;
            scroll-padding-inline:4px;-webkit-overflow-scrolling:touch;
          }
          /* Keep the native scrollbar until the interactive replacement is ready. */
          .shop-grid[data-progress-ready="true"]{scrollbar-width:none}
          .shop-grid[data-progress-ready="true"]::-webkit-scrollbar{display:none}
          .shop-grid:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:13px}
          .shop-progress{--public-progress-height:6px;min-width:0;width:100%}
          @media(forced-colors:active){.shop-grid:focus-visible{outline-color:Highlight}.shop-card-mark{background:Canvas}.shop-card-name::after{background:Highlight}}
          .shop-card{
            display:flex;flex:0 0 min(100%,max(224px,calc((100% - 80px)/5)));flex-direction:column;gap:12px;min-width:0;max-width:100%;
            box-sizing:border-box;padding:var(--public-card-padding);
            background:var(--shop-card-fill,var(--public-home-surface));border:var(--public-home-surface-border);border-radius:13px;
            overflow-wrap:anywhere;box-shadow:none;
          }
          .shop-card-name{margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading)}
          .shop-card-mark{display:flex;align-items:center;justify-content:center;width:56px;height:56px;max-width:100%;flex:none;background:var(--public-bg);border-radius:9px}
          .shop-card-mark :global(.brand-lockup){max-width:100%}
          .shop-card-mark :global(.brand-lockup img){max-width:100%;height:auto;width:44px;aspect-ratio:1;object-fit:contain}
          .shop-card-name::after{content:'';display:block;width:32px;max-width:100%;height:3px;margin-top:8px;border-radius:999px;background:var(--public-brand-lime)}
          .shop-card-sku{margin:-4px 0 0;color:var(--public-muted);font-size:var(--public-meta-size);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
          .shop-card-tag{margin:0;font-size:var(--public-supporting-size);font-weight:var(--public-body-weight);line-height:1.5;color:var(--public-body)}
          .shop-card-foot{display:flex;flex-wrap:wrap;align-items:baseline;margin-top:auto;padding-top:14px;border-top:1px solid var(--public-hairline);min-width:0}
          .shop-card-price{font-size:var(--public-card-size);font-weight:700;line-height:1.3;color:var(--public-text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
          .shop-card-price small{font-size:var(--public-meta-size);font-weight:400;color:var(--public-muted)}
          .shop-card-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
          .shop-card-actions :global(.checkout-action){max-width:100%;white-space:normal}
          .shop-in :global(.shop-card-action){display:inline-flex;align-items:center;justify-content:center;align-self:flex-start;min-height:var(--tap-min);max-width:100%;min-width:0;box-sizing:border-box;text-align:center;overflow-wrap:anywhere;padding:var(--space-2) clamp(6px,4vw,18px);border:0;border-radius:var(--public-control-radius);background:var(--public-brand-lime);color:var(--public-brand-green);font-size:var(--public-supporting-size);font-weight:600;text-decoration:underline;text-underline-offset:3px}
          .shop-in :global(.shop-card-action:hover){background:var(--lime-hover);transform:none;box-shadow:none}
          .shop-in :global(.shop-card-action:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:3px}
          /* Owner-approved Shop card CTA exception. Other public actions and
             the shared search theme are unchanged. */
          .shop-card .shop-card-actions :global(.shop-card-action){width:100%;align-self:stretch;background:var(--public-brand-lime);text-decoration:none}
          @media(hover:hover) and (pointer:fine){
            .shop-card .shop-card-actions :global(.shop-card-action:hover){background:var(--lime-hover)}
          }
          .shop-card .shop-card-actions :global(.shop-card-action:active){background:var(--lime-hover)}
          @media(forced-colors:active){.shop-card .shop-card-actions :global(.shop-card-action:focus-visible){outline-color:Highlight}}
          @media(max-width:767px){.shop-grid{gap:12px}.shop-card{flex-basis:min(100%,max(236px,84%));padding:var(--public-card-padding-mobile)}.shop-card-name{font-size:var(--public-mobile-card-size)}}
          @media(max-width:279px){.shop-card{padding:var(--public-card-padding-reflow)}.shop-card-mark{width:44px;height:44px}.shop-card-mark :global(.brand-lockup img){width:36px}}
          @media(forced-colors:active){.shop-card{border:1px solid CanvasText}}
          @media(prefers-reduced-motion:reduce){.shop-in :global(.shop-card-action){transition:none}}
        `}</style>
      </div>
    </RotatingHero>
  );
};

export default ShopListingView;
