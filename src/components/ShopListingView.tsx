import { SHOP_LISTING_DESCRIPTION } from './ShopListingHead';
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ORDER_REQUESTS, orderRequestMenuHref } from '../lib/orderRequestSelection';
import { PUBLIC_NAV_COLUMNS } from '../lib/publicNavigation';
import { buildPublicShopShelf, pinContributionLast, type ShopDisplayListing } from '../lib/publicCatalogueOrder';
import RotatingHero from './RotatingHero';
import PageShell from './public/PageShell';
import BlogSearch from './BlogSearch';
import { PublicProgressSlider } from './PublicProgress';
import BrandLockup from './BrandLockup';
import { homeHeroWords } from '../lib/publicHeroRotation';
import { type ShopListing } from '../content/shopProducts';
import { rankPublicContent, NAV_DISCOVERY } from '../lib/navigationSearch';

/** Browse-only discovery copy. Detail pages own pricing and availability. */
const SHOP_CARD_COPY: Readonly<Record<string, string>> = {
  'grahak-os':'Customer workflows and automation',
  vayulok:'Air quality and weather insights',
  'atmos-mattercount':'Environmental records and sustainability',
  'mattercount-energy-calculator':'Factory energy saving estimates',
  'mattercount-permit-tracker':'Permit limits and renewal dates',
  'mattercount-scope-1-2-inventory':'Activity-data inventory',
  'mattercount-cbam-supplier-pack':'Supplier data preparation',
  sehat:'Medical travel and appointment planning',
  'elsewhere-visa':'Visa preparation and tracking',
  'elsewhere-trip':'Trip and itinerary planning',
  'elsewhere-activities':'Activity planning',
  'elsewhere-rail':'Rail journey enquiries',
  'elsewhere-cruise':'Cruise journey enquiries',
  'expo-week':'Virtual travel fair',
  'dastavez-drafting':'Business document drafting',
  'dastavez-registration':'Registration paperwork and filing support',
  'dastavez-legal-reference':'Legal research and references',
  'guided-resolution':'Guided resolution and coordination',
  'file-assist':'Case material preparation and submission',
  paperwork:'Document preparation',
  'ritual-guru-puja-guidance':'Self-led puja guidance',
  'ritual-guru-diy-puja-kit':'Puja essentials and checklist',
  'ritual-guru-ritva':'Traditional calendar and ritual guidance',
  anew:'Written reflection on a decision',
  'hunar-kaushal':'Learning and skills development',
  'hunar-prastuti':'CV, profile and pitch deck support',
  'niji-setu-parichay':'Planned digital profile tool',
  'niji-setu-khata':'Planned invoice creation tool',
  'udyam-bids':'Planned tender discovery',
  'get-kosh':'Planned prepaid card services',
  'submit-request':'Raise a request for an existing order',
  'request-amendment':'Change an existing request',
  'drop-docs':'Document upload',
  vault:'Request eligible private file access',
  'shipments-track':'Shipment tracking request',
  'request-pickup':'Pickup request',
  merchandise:'Partner merchandise',
  kiosk:'Kiosk setup',
  contribute:'Support WECARE.DIGITAL',
  'niji-setu':'Currently unavailable',
};
const SHOP_ACTION_COPY: Readonly<Record<string,string>> = {
  '/orders/':'View your order history',
  '/orders/#service=leave-review':'Share your experience',
  '/orders/#service=subscribe':'Manage your subscription',
  '/orders/#service=referral':'Referral enquiry',
};
function shopCategory(listing: ShopListing) {
  const href=listing.href;
  if(href==='/relay-os/')return 'Enterprise';
  if(href.startsWith('/atmos/'))return 'Climate tech';
  if(href.startsWith('/elsewhere/')||href==='/expo-week/')return 'Travel';
  if(href.startsWith('/dastavez/'))return 'Documents';
  if(['guided-resolution','file-assist','paperwork'].includes(listing.slug))return 'Resolution';
  if(href.startsWith('/aastha/'))return 'Culture';
  if(href==='/anew/')return 'Reflection';
  if(href.startsWith('/hunar/'))return 'Skills';
  if(href.startsWith('/niji-setu/')||listing.slug==='niji-setu')return 'Identity';
  if(href==='/udyam-bids/')return 'Business';
  if(href==='/get-kosh/')return 'Finance';
  if(listing.slug==='contribute')return 'Community';
  if(['merchandise','kiosk'].includes(listing.slug)||href.endsWith('#service=referral'))return 'Partner';
  if(href.startsWith('/orders/'))return 'Customer services';
  return 'Services';
}
// Home is the palette authority. Retain the established Home pale-lime
// panel as a fifth swatch, not a second invented hero colour.
const SHOP_CARD_ACCENTS = [ '#f8d477', '#d8b8f7', '#acdf9e', '#93c5fd' ] as const;
const SHOP_CARD_PALETTE = [
  ...homeHeroWords( ['amber', 'purple', 'green', 'royal blue'] ).map( ( { tint }, index ) => ( { fill: tint, accent: SHOP_CARD_ACCENTS[index] } ) ),
  { fill: 'var(--public-home-surface)', accent: 'var(--public-brand-lime)' },
];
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
  blurb:item.description, href:orderRequestMenuHref(item.label, '/orders/'), source:'catalogue',
}));
// Retain the master identity in the catalogue without reviving the retired public route.
const UNAVAILABLE_LISTING: ShopListing = { slug:'niji-setu', name:'Niji Setu', sku:'NJS5K8Q3', blurb:'Currently unavailable for purchase.', href:'/shop/', source:'catalogue' };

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

  const filtering = Boolean( query.trim() );

  const shelfListings = useMemo( () => buildPublicShopShelf(
    PUBLIC_NAV_COLUMNS,
    [...allListings, ...REQUEST_LISTINGS, ...(allListings.some(row => row.slug === 'niji-setu') ? [] : [UNAVAILABLE_LISTING])],
    DISCOVERY_LISTINGS,
    orderRequestMenuHref,
  ), [ allListings ] );
  // Assign colours before filtering or ranking to keep every product's colour.
  const cardPaletteBySlug = useMemo( () => new Map( shelfListings.map( ( listing, index ) =>
    [ listing.slug, SHOP_CARD_PALETTE[index % SHOP_CARD_PALETTE.length] ] as const
  ) ), [ shelfListings ] );

  /**
   * The menu controls membership; catalogue metadata still owns direct routes
   * and commerce. Search retains relevance, with Contribute always last if matched.
   */
  const visible = useMemo( () => {
    if ( !filtering ) return shelfListings;
    return pinContributionLast( rankPublicContent( shelfListings, query, listing => listing.name, listing => {
      const leaf = listing.name.split( '·' ).pop()?.trim() || listing.name;
      return [ listing.blurb, SHOP_CARD_COPY[ listing.slug ] || SHOP_ACTION_COPY[ listing.href ] || '', shopCategory(listing), listing.displaySku || '', listing.sku || '', ...( NAV_DISCOVERY[ leaf ] || [] ) ];
    } ) );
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
            { visible.map( listing => (
              <article key={ listing.slug } className="shop-card"
                data-shop-discovery={ listing.discoveryStatus || undefined }
                data-shop-sku={ listing.displaySku || listing.sku }
                style={ { '--shop-card-fill': cardPaletteBySlug.get( listing.slug )?.fill, '--shop-card-accent': cardPaletteBySlug.get( listing.slug )?.accent } as React.CSSProperties }>
                <div className="shop-card-mark" aria-hidden="true"><BrandLockup compact iconOnly /></div>
                <h2 className="shop-card-name">{ listing.name }</h2>
                <p className="shop-card-tag">{ SHOP_CARD_COPY[ listing.slug ] || SHOP_ACTION_COPY[ listing.href ] || listing.blurb }</p>
                { listing.slug !== 'niji-setu' && <div className="shop-card-actions">
                  <Link className="shop-card-action" href={ listing.href } prefetch={ false } aria-label={ ( listing.href.startsWith('/orders/') ? 'Open in Orders: ' : 'Open ' ) + listing.name }>Open</Link>
                </div> }
              </article>
            ) ) }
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
            display:flex;flex-wrap:nowrap;gap:16px;align-items:stretch;
            box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0;padding:4px;
            overflow-x:auto;overflow-y:hidden;overscroll-behavior-inline:contain;
            scroll-padding-inline:4px;-webkit-overflow-scrolling:touch;
          }
          /* Keep the native scrollbar until the interactive replacement is ready. */
          .shop-grid[data-progress-ready="true"]{scrollbar-width:none}
          .shop-grid[data-progress-ready="true"]::-webkit-scrollbar{display:none}
          .shop-grid:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:13px}
          .shop-progress{--public-progress-height:6px;min-width:0;width:100%}
          .shop-card{
            display:flex;flex:0 0 min(100%,224px);flex-direction:column;gap:12px;min-width:0;max-width:100%;min-height:274px;
            box-sizing:border-box;padding:18px;
            background:var(--shop-card-fill,var(--public-home-surface));border:1px solid var(--shop-card-accent,var(--public-brand-lime));border-radius:13px;
            overflow-wrap:anywhere;box-shadow:none;
          }
          .shop-card-mark{display:flex;align-items:center;justify-content:flex-start;width:44px;max-width:100%;flex:none;background:transparent}
          .shop-card-mark :global(.brand-lockup img){display:block;max-width:100%;height:auto;width:44px;aspect-ratio:1;object-fit:contain;background:transparent}
          .shop-card-name::after{content:'';display:block;width:36px;max-width:100%;height:3px;margin-top:8px;border-radius:999px;background:var(--shop-card-accent,var(--public-brand-lime))}
          .shop-card-name{margin:0;font-size:24px;font-weight:var(--public-card-weight);line-height:1.2;letter-spacing:var(--public-card-tracking);color:var(--public-brand-green)}
          .shop-card-tag{margin:0;font-size:18px;font-weight:var(--public-body-weight);line-height:1.4;color:var(--public-brand-green)}
          .shop-card-actions{display:flex;align-items:center;min-width:0;margin-top:auto;padding-top:12px}
          .shop-card .shop-card-actions :global(.shop-card-action){
            display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:56px;min-width:0;max-width:100%;width:100%;
            text-align:center;overflow-wrap:anywhere;white-space:normal;padding:10px 12px;border:0;border-radius:6px;
            background:var(--shop-card-accent,var(--public-brand-lime));color:var(--public-brand-green);font:600 20px/1.3 var(--font-sans);text-decoration:none;
          }
          @media(hover:hover) and (pointer:fine){
            .shop-card .shop-card-actions :global(.shop-card-action:hover){background:var(--shop-card-accent,var(--public-brand-lime));transform:none;box-shadow:inset 0 0 0 1px var(--public-brand-green)}
          }
          .shop-card .shop-card-actions :global(.shop-card-action:active){background:var(--shop-card-accent,var(--public-brand-lime));box-shadow:inset 0 0 0 2px var(--public-brand-green)}
          .shop-card .shop-card-actions :global(.shop-card-action:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:3px;background:var(--shop-card-accent,var(--public-brand-lime))}
          @media(max-width:279px){.shop-card{padding:10px}.shop-card-name{font-size:20px}.shop-card-tag{font-size:16px}}
          @media(forced-colors:active){
            .shop-card{border:1px solid CanvasText}
            .shop-card-name::after{background:CanvasText}
            .shop-grid:focus-visible,.shop-card .shop-card-actions :global(.shop-card-action:focus-visible){outline-color:Highlight}
            .shop-card .shop-card-actions :global(.shop-card-action){border:1px solid ButtonText}
          }
          @media(prefers-reduced-motion:reduce){.shop-in :global(.shop-card-action){transition:none}}
        `}</style>
      </div>
    </RotatingHero>
  );
};

export default ShopListingView;
