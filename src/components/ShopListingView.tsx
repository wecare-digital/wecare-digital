import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ORDER_REQUESTS, orderRequestMenuHref } from '../lib/orderRequestSelection';
import { PUBLIC_NAV_COLUMNS } from '../lib/publicNavigation';
import { buildPublicShopShelf, bharatSearchDiscoveryListings, BHARAT_STUDIO_LISTING, cataloguePaletteBySlug, pinContributionLast, findVisaDestinations, visaDestinationQuery, VISA_DIRECTORY_HREF, type VisaSearchDestination, type ShopDisplayListing } from '../lib/publicCatalogueOrder';
import RotatingHero from './RotatingHero';
import PageShell from './public/PageShell';
import BlogSearch from './BlogSearch';
import { PublicProgressSlider } from './PublicProgress';
import { usePublicShelf } from './public/usePublicShelf';
import Button from './ui/Button';
import { PUBLIC_SHELF_CARD_PALETTE as SHOP_CARD_PALETTE, PUBLIC_TASK_HERO_WORDS } from '../lib/publicHeroRotation';
import { type ShopListing } from '../content/shopProducts';
import { rankPublicContent, NAV_DISCOVERY } from '../lib/navigationSearch';
import SearchMatchText from './SearchMatchText';
import { MATTERCOUNT_TOOL_SEARCH_TERMS } from '../content/mattercountTools';
import { catalogueDisplaySku, registeredShopSku } from '../lib/catalogueDisplaySku';
import { shopCardDescription } from '../content/shopCardCopy';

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
export const SHOP_CARD_SLOTS = SHOP_CARD_PALETTE.map((palette, slot) => ({...palette, slot}));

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
          @keyframes shopReveal{from{opacity:.65}to{opacity:1}}
          @media(prefers-reduced-motion:no-preference){
            .shop-grid :global(.shop-card){animation:shopReveal .28s ease both}
          }
          @media(forced-colors:active){.shop-grid:focus-visible{outline-color:Highlight}}
        `}</style>
      </div>
    </RotatingHero>
  );
};

export default ShopListingView;

/** Five decorative geometric forms; palette slot is stable across browse/search and Home. */
const CARD_ART: React.ReactNode[] = [
  <><circle cx="64" cy="64" r="43" fill="none" stroke="currentColor" strokeWidth="16"/><circle cx="64" cy="64" r="25" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="102" cy="26" r="13" fill="currentColor"/><path d="M18 82L110 43" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity=".55"/></>,
  <g transform="rotate(-12 64 64)"><rect x="21" y="21" width="86" height="86" rx="23" fill="none" stroke="currentColor" strokeWidth="12"/><rect x="36" y="36" width="56" height="56" rx="15" fill="currentColor"/><rect x="48" y="48" width="32" height="32" rx="8" fill="var(--shop-card-fill)"/></g>,
  <><path d="M64 8C72 42 86 56 120 64C86 72 72 86 64 120C56 86 42 72 8 64C42 56 56 42 64 8Z" fill="currentColor"/><circle cx="64" cy="64" r="15" fill="var(--shop-card-fill)"/><circle cx="64" cy="64" r="28" fill="none" stroke="var(--shop-card-fill)" strokeWidth="2"/></>,
  <><g fill="none" stroke="currentColor" strokeWidth="10"><circle cx="43" cy="43" r="29"/><circle cx="85" cy="43" r="29"/><circle cx="43" cy="85" r="29"/><circle cx="85" cy="85" r="29"/></g><circle cx="64" cy="64" r="10" fill="currentColor"/></>,
  <g transform="rotate(-12 64 64)"><path d="M64 9L112 36V92L64 119L16 92V36Z" fill="none" stroke="currentColor" strokeWidth="13" strokeLinejoin="round"/><path d="M64 35L89 50V78L64 93L39 78V50Z" fill="currentColor"/><path d="M64 43L82 54V74L64 85L46 74V54Z" fill="var(--shop-card-fill)"/></g>,
];
const CARD_ART_COLOURS = ['#dba32b','#a97de2','#65ac71','#6ba1e6','#97bc37'] as const;

export function ShopCard({listing,query,palette,description,price,detail,spotlight = false,headingLevel = 2}:{
  listing:ShopDisplayListing; query:string; palette?:{fill:string;accent:string;slot?:number};
  description?:string; price?:string; detail?:string; spotlight?:boolean;
  /** Heading rank of the card title; the shop shelf uses h2, Home nests it under an h3. */
  headingLevel?:2|4;
}) {
  const slot = palette?.slot ?? Math.max(0, SHOP_CARD_PALETTE.findIndex(item => item.fill === palette?.fill));
  const sku = registeredShopSku(listing);
  const pending = listing.discoveryStatus === 'Coming soon';
  return (
              <article className="shop-card" data-public-shelf-card="" data-public-shelf-palette="commerce"
                data-shop-discovery={ listing.discoveryStatus || undefined }
                data-shop-sku={ spotlight ? undefined : listing.displaySku || listing.sku }
                data-shop-slug={ listing.slug }
                data-shop-display-sku={ spotlight ? undefined : sku }
                data-shop-art-slot={slot + 1} data-shop-spotlight={spotlight ? "" : undefined}
                style={ { '--shop-card-fill': palette?.fill, '--shop-card-accent': palette?.accent, '--shop-card-glyph-fill': palette?.accent === 'var(--public-brand-lime)' ? 'var(--public-action-primary-glyph-fill)' : palette?.fill } as React.CSSProperties }>
                <div className="shop-card-art" aria-hidden="true" style={{color:CARD_ART_COLOURS[slot]}}><svg viewBox="0 0 128 128" focusable="false" aria-hidden="true">{CARD_ART[slot]}</svg></div>
                { headingLevel === 4
                  ? <h4 className="shop-card-name"><SearchMatchText text={ listing.name } query={ query } /></h4>
                  : <h2 className="shop-card-name"><SearchMatchText text={ listing.name } query={ query } /></h2> }
                <p className="shop-card-tag">{ description ?? shopCardDescription(listing) }</p>
                {detail && <p className="shop-card-sku shop-card-match"><SearchMatchText text={detail} query={query} /></p>}
                { !spotlight && price && <p className="shop-card-price">{price}</p> }
                { listing.discoveryStatus === 'Free tool' && <p className="shop-card-availability">Free public information tools</p> }
                { listing.discoveryStatus === 'Quote on request' && <p className="shop-card-availability">Quote on request</p> }
                { !spotlight && sku && <p className="shop-card-sku" data-wc-no-translate="true">SKU: <strong>{ sku }</strong></p> }
                <div className="shop-card-actions">
                  {pending ? <Button variant="primary" glyph={false} className="shop-card-action" type="button" disabled>Coming soon</Button>
                    : <Link className="shop-card-action" data-wc-action="primary" data-wc-action-arrow="" href={ listing.href } prefetch={ false } aria-label={ ( listing.href.startsWith('/orders/') ? 'Open in Orders: ' : 'Open ' ) + listing.name }>Open</Link>}
                </div>
              <style jsx>{`
          .shop-card{
            flex:0 0 min(100%,340px);flex-direction:column;gap:10px;padding:22px;min-height:330px;
          }
          .shop-card[data-shop-spotlight]{flex:1 1 auto;inline-size:100%;min-height:365px}
          /* Scoop: a curved bite at the top corner that holds the artwork. Drawn over the card in the
             page colour, so the card keeps its own fill and border. */
          .shop-card{position:relative;--shop-scoop:128px}
          .shop-card::before{content:'';position:absolute;inset-block-start:-1px;inset-inline-end:-1px;width:var(--shop-scoop);height:var(--shop-scoop);pointer-events:none;
            background:radial-gradient(circle at 100% 0,#fff calc(var(--shop-scoop) - 1.5px),var(--shop-card-accent,var(--public-brand-lime)) calc(var(--shop-scoop) - 1px),var(--shop-card-accent,var(--public-brand-lime)) calc(var(--shop-scoop) - .25px),transparent var(--shop-scoop))}
          :global([dir='rtl']) .shop-card::before{transform:scaleX(-1)}
          .shop-card-art{position:relative;z-index:1;display:block;align-self:flex-end;width:88px;max-width:100%;aspect-ratio:1;flex:none;margin-block:-14px 30px;margin-inline-end:-14px;pointer-events:none}
          .shop-card-art svg{display:block;width:100%;height:100%;overflow:visible}
          @media(min-width:1024px){.shop-card[data-shop-spotlight]{--shop-scoop:168px}.shop-card[data-shop-spotlight] .shop-card-art{width:120px}}
          @media(max-width:767px){.shop-card{padding:18px}.shop-card-art{margin-block-start:-10px;margin-inline-end:-10px}.shop-card[data-shop-spotlight]{min-height:300px}}
          @media(max-width:330px){.shop-card{padding:14px;--shop-scoop:112px}.shop-card-art{width:76px;margin-block-start:-6px;margin-inline-end:-6px}}
          .shop-card-name::after{content:'';display:block;width:var(--public-title-stroke-width);max-width:100%;height:var(--public-title-stroke-height);margin-top:4px;border-radius:999px;background:var(--shop-card-accent,var(--public-brand-lime))}
          .shop-card-name{margin:0;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:1.2;letter-spacing:var(--public-card-tracking);color:var(--public-brand-green)}
          .shop-card-tag{margin:0;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:1.45;letter-spacing:var(--public-body-tracking);color:var(--public-brand-green)}

          .shop-card-price,.shop-card-availability{margin:0;font-size:var(--public-supporting-size);font-weight:600;color:var(--public-brand-green);overflow-wrap:anywhere}
          .shop-card-sku{margin:0;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:400;line-height:1.35;color:var(--public-brand-green);overflow-wrap:anywhere}
          .shop-card-sku strong,.shop-card-sku span{font-weight:600}
          .shop-card-match{overflow-wrap:anywhere}
          .shop-card-actions{display:flex;align-items:center;min-width:0;margin-top:auto;padding-top:4px}
          .shop-card .shop-card-actions :global(.shop-card-action){
            /* Shop-only palette exception through the shared V6 action geometry. */
            --wc-action-fill:var(--shop-card-accent,var(--public-brand-lime));
            --wc-action-hover:var(--shop-card-accent,var(--public-brand-lime));
            --wc-action-glyph-fill:var(--shop-card-glyph-fill,var(--public-action-primary-glyph-fill));
            display:inline-flex;align-items:center;box-sizing:border-box;min-height:var(--public-form-control-height);min-width:0;max-width:100%;width:100%;
            overflow-wrap:anywhere;white-space:normal;text-decoration:none;
          }
          @media(prefers-reduced-motion:no-preference){.shop-card :global(.shop-card-action){transition:transform .18s ease}}
          .shop-card :global(.shop-card-action:disabled){cursor:default;opacity:.65;transform:none}
          @media(hover:hover) and (pointer:fine){
            .shop-card .shop-card-actions :global(.shop-card-action:not(:disabled):hover){text-decoration:underline;box-shadow:none}
          }
          .shop-card .shop-card-actions :global(.shop-card-action:not(:disabled):active){transform:scale(.98);box-shadow:none}
          .shop-card .shop-card-actions :global(.shop-card-action:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:3px}
          @media(forced-colors:active){
            .shop-card::before{display:none}
            .shop-card-name::after{background:CanvasText}
            .shop-card .shop-card-actions :global(.shop-card-action:focus-visible){outline-color:Highlight}
            .shop-card .shop-card-actions :global(.shop-card-action){border:1px solid ButtonText}
          }
          @media(prefers-reduced-motion:reduce){.shop-card :global(.shop-card-action){transition:none}.shop-card :global(.shop-card-action:active){transform:none}}
        `}</style>
              </article>
  );
}

