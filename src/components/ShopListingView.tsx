import React, { useMemo, useRef, useState } from 'react';
import { prefersReducedMotion } from '../lib/motion';
import { SHOP_CARD_SWEEP_DIRECTIONS } from '../lib/shopCardSlots';
import { ORDER_REQUESTS, orderRequestMenuHref } from '../lib/orderRequestSelection';
import { PUBLIC_NAV_COLUMNS } from '../lib/publicNavigation';
import { buildPublicShopShelf, bharatSearchDiscoveryListings, BHARAT_STUDIO_LISTING, cataloguePaletteBySlug, pinContributionLast, findVisaDestinations, visaDestinationQuery, VISA_DIRECTORY_HREF, type VisaSearchDestination, type ShopDisplayListing } from '../lib/publicCatalogueOrder';
import RotatingHero from './RotatingHero';
import PageShell from './public/PageShell';
import BlogSearch from './BlogSearch';
import { PublicProgressSlider } from './PublicProgress';
import { usePublicShelf } from './public/usePublicShelf';
import { PUBLIC_TASK_HERO_WORDS } from '../lib/publicHeroRotation';
import { type ShopListing } from '../content/shopProducts';
import { rankPublicContent, NAV_DISCOVERY } from '../lib/navigationSearch';
import SearchMatchText from './SearchMatchText';
import { shopCardDescription } from '../content/shopCardCopy';
import { ShopCard, SHOP_CARD_SLOTS } from './ShopCard';
import { MATTERCOUNT_TOOL_SEARCH_TERMS } from '../content/mattercountTools';
import { catalogueDisplaySku, registeredShopSku } from '../lib/catalogueDisplaySku';

function shopCategory(listing: ShopListing) {
  const href=listing.href;
  if(href==='/hilos/'||href==='/bharat-studio/')return 'Enterprise';
  if(href.startsWith('/atmos/'))return 'Climate tech';
  if(href.startsWith('/elsewhere/')||href==='/expo-week/')return 'Travel';
  if(href.startsWith('/dastavez/'))return 'Documents';
  if(['guided-resolution','case-submission','paperwork'].includes(listing.slug))return 'Resolution';
  if(href.startsWith('/aastha/'))return 'Culture';
  if(href==='/anew/')return 'Reflection';
  if(href.startsWith('/hunar/'))return 'Skills';
  if(href.startsWith('/niji-setu/'))return 'Identity';
  if(href==='/udyam-bids/')return 'Business';
  if(href==='/get-kosh/')return 'Finance';
  if(href.startsWith('/bharat-search/'))return 'Bharat Search';
  if(listing.slug==='contribute')return 'Community';
  if(['merchandise','kiosk'].includes(listing.slug)||href.endsWith('#service=referral'))return 'Partner';
  if(href.startsWith('/orders/'))return 'Customer services';
  return 'Services';
}
// Navigation destinations without a published commerce listing. Every registered product,
// including the former drafts (owner decision 2026-12-18), now arrives through SHOP_LISTINGS;
// Bharat Search information tools and quote-based Bharat Studio remain discovery entries.
const DISCOVERY_LISTINGS: ShopDisplayListing[] = [
  ...bharatSearchDiscoveryListings(),
  BHARAT_STUDIO_LISTING,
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

/** The Home spotlight and the Shop shelf use exactly the same catalogue projection. */
export function buildShopListings(allListings: readonly ShopListing[]): ShopDisplayListing[] {
  return buildPublicShopShelf(PUBLIC_NAV_COLUMNS, [...allListings, ...REQUEST_LISTINGS], DISCOVERY_LISTINGS, orderRequestMenuHref);
}

interface ShopListingViewProps {
  /** The whole shelf, for the search box's denominator and for filtering. */
  allListings: ShopListing[];
  visaDestinations: readonly VisaSearchDestination[];
}
const SHOP_LISTING_DESCRIPTION =
  'Every WECARE.DIGITAL product and service on one page, each linking to its own page.';

const ShopListingView: React.FC<ShopListingViewProps> = ( { allListings, visaDestinations } ) => {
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

  // When a card's mark finishes its loop, that card sweeps in again from the next direction.
  // A card being hovered or focused stays still, and reduced motion turns this off.
  const sweeps = useRef( new WeakMap<Element, number>() );
  const sweepAfterMark = ( event: React.AnimationEvent<HTMLElement> ) => {
    const tier = event.target as Element;
    if ( event.animationName !== 'shop-art-grow' || tier.nextElementSibling || prefersReducedMotion() ) return;
    const card = tier.closest( '.shop-card' );
    if ( !card || card.matches( ':hover' ) || card.contains( document.activeElement ) ) return;
    const turn = sweeps.current.get( card ) ?? Array.prototype.indexOf.call( event.currentTarget.children, card );
    sweeps.current.set( card, turn + 1 );
    const [ x, y ] = SHOP_CARD_SWEEP_DIRECTIONS[ turn % SHOP_CARD_SWEEP_DIRECTIONS.length ];
    // The same full-card slide as Home. The clip keeps it inside its own place in the grid.
    const clip = `inset(${y < 0 ? 100 : 0}% ${x > 0 ? 100 : 0}% ${y > 0 ? 100 : 0}% ${x < 0 ? 100 : 0}%)`;
    card.animate( [ { transform: `translate(${x * 100}%, ${y * 100}%)`, clipPath: clip }, { transform: 'none', clipPath: 'inset(0% 0% 0% 0%)' } ],
      { duration: 600, easing: 'cubic-bezier(.16,1,.3,1)' } );
  };

  const shelfListings = useMemo( () => buildShopListings(allListings), [ allListings ] );
  // Recompute the complete contiguous sequence after every membership/order change;
  // filtering keeps the assigned product colour rather than reshuffling it.
  const cardPaletteBySlug = useMemo( () => cataloguePaletteBySlug( shelfListings, SHOP_CARD_SLOTS ), [ shelfListings ] );

  /**
   * The menu controls membership; catalogue metadata still owns direct routes
   * and commerce. Search retains relevance, with Contribute always last if matched.
   */
  const visaMatches = useMemo(() => filtering ? findVisaDestinations(visaDestinations, query) : [], [filtering, visaDestinations, query]);
  const visible = useMemo( () => {
    if ( !filtering ) return shelfListings;
    const exact = shelfListings.find(listing => (registeredShopSku(listing) || catalogueDisplaySku(listing)).toLowerCase() === query.trim().toLowerCase());
    if (exact) return [exact];
    const visa = visaMatches.length ? shelfListings.find(listing => listing.href === VISA_DIRECTORY_HREF) : undefined;
    if (visa && visaMatches.some(match => match.sku.toLowerCase() === query.trim().toLowerCase())) return [visa];
    const ranked = rankPublicContent( shelfListings, query, listing => listing.name, listing => {
      const leaf = listing.name.split( '·' ).pop()?.trim() || listing.name;
      return [ listing.blurb, shopCardDescription(listing), shopCategory(listing), registeredShopSku(listing) || catalogueDisplaySku(listing), listing.sku || '', ...( NAV_DISCOVERY[ leaf ] || [] ), ...(listing.href === '/atmos/mattercount/' ? MATTERCOUNT_TOOL_SEARCH_TERMS : []) ];
    } );
    return pinContributionLast(visa ? [visa, ...ranked.filter(row => row.slug !== visa.slug)] : ranked);
  }, [ filtering, query, shelfListings, visaMatches ] );

  const { shelfRef, shelfProgress, canScrollShelf, measureShelf, scrollShelf } = usePublicShelf<HTMLElement>( visible );

  return (
    <RotatingHero
      badgeLabel="Shop"
      frame="Shop"
      decorativeRotation
      words={ PUBLIC_TASK_HERO_WORDS.shop }
      ariaLabel="WECARE.DIGITAL shop"
    >
      <div className="shop-in">
        <PageShell title="Shop"
          description={ SHOP_LISTING_DESCRIPTION }
          canonical="/shop/"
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
          placeholder="Search services, destinations or SKU"
          noun="products"
        />

        <p className="shop-price-note">Open a listing for pricing, availability and applicable terms. Applicable taxes and fees are shown at checkout. Unavailable products cannot be purchased.</p>
        { visible.length > 0 ? (
          <div className="shop-shelf">
          <section
            ref={ shelfRef }
            className="shop-grid" data-public-shelf-track=""
            aria-label={ filtering ? 'Matching products' : 'Catalogue' }
            tabIndex={ 0 }
            onScroll={ measureShelf }
            onAnimationIteration={ sweepAfterMark }
            data-progress-ready={ canScrollShelf ? 'true' : undefined }
          >
            { visible.map( listing => {
              const isVisa = listing.href === VISA_DIRECTORY_HREF;
              const destinationQuery = isVisa && visaMatches.length
                ? (visaMatches.length === 1 ? visaMatches[0].sku : visaDestinationQuery(query)) : '';
              const cardListing = destinationQuery ? {...listing, href: VISA_DIRECTORY_HREF + '?q=' + encodeURIComponent(destinationQuery)} : listing;
              return <ShopCard key={listing.slug} listing={cardListing} query={query} palette={cardPaletteBySlug.get(listing.slug)}
                description={isVisa ? `Visa preparation · ${visaDestinations.length} destinations` : undefined}
                detail={isVisa && visaMatches.length ? (visaMatches.length === 1
                  ? `${visaMatches[0].name} · ${visaMatches[0].sku}`
                  : `${visaMatches.length} matching destinations`) : undefined} />;
            } ) }
          </section>
          { canScrollShelf && <div className="shop-progress" data-public-shelf-progress="">
            <PublicProgressSlider value={ shelfProgress } step={ 0.1 } onChange={ scrollShelf }
              aria-label="Scroll product catalogue" />
          </div> }
          </div>
        ) : (
          <div className="shop-empty" role="status" data-public-state="empty">No matches.</div>
        ) }

        <style jsx>{`
          .shop-in{width:100%;min-width:0;display:flex;flex-direction:column;gap:24px}
          .shop-in :global(.bs){margin:0}
          .shop-shelf{display:flex;flex-direction:column;min-width:0;max-width:100%;gap:0}
          .shop-price-note{margin:0;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-muted)}
          /* Cards arrive from four sides in turn, the same idea as the Home sweep. */
          @keyframes shopReveal{from{opacity:0;transform:translate(var(--from-x,48px),var(--from-y,0px))}to{opacity:1;transform:none}}
          @media(prefers-reduced-motion:no-preference){
            .shop-grid :global(.shop-card){animation:shopReveal .6s cubic-bezier(.16,1,.3,1) backwards}
            .shop-grid :global(.shop-card:nth-child(4n+2)){--from-x:0px;--from-y:-48px;animation-delay:.1s}
            .shop-grid :global(.shop-card:nth-child(4n+3)){--from-x:-48px;--from-y:0px;animation-delay:.2s}
            .shop-grid :global(.shop-card:nth-child(4n)){--from-x:0px;--from-y:48px;animation-delay:.3s}
          }
          @media(forced-colors:active){.shop-grid:focus-visible{outline-color:Highlight}}
        `}</style>
      </div>
    </RotatingHero>
  );
};

export default ShopListingView;
