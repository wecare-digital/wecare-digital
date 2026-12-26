import React from 'react';
import Link from 'next/link';
import Button from './ui/Button';
import SearchMatchText from './SearchMatchText';
import { PUBLIC_SHELF_CARD_PALETTE as SHOP_CARD_PALETTE } from '../lib/publicHeroRotation';
import { type ShopDisplayListing } from '../lib/publicCatalogueOrder';
import { registeredShopSku } from '../lib/catalogueDisplaySku';
import { shopCardDescription } from '../content/shopCardCopy';

export const SHOP_CARD_SLOTS = SHOP_CARD_PALETTE.map((palette, slot) => ({...palette, slot}));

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
                <svg className="shop-card-scoop" viewBox="0 0 130.35 130.35" aria-hidden="true" focusable="false">
                  <path className="shop-card-scoop-fill" d="M0 0A13 13 0 0 1 12.94 11.71A118 118 0 0 0 118.64 117.42A13 13 0 0 1 130.35 130.35H131.35V-1H0Z" />
                  <path className="shop-card-scoop-edge" d="M0 .5A13 13 0 0 1 12.94 11.71A118 118 0 0 0 118.64 117.42A13 13 0 0 1 130.35 130.35" />
                </svg>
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
          .shop-card-scoop{position:absolute;inset-block-start:-1px;inset-inline-end:-1px;width:var(--shop-scoop);height:var(--shop-scoop);overflow:visible;pointer-events:none}
          .shop-card-scoop-fill{fill:#fff}
          .shop-card-scoop-edge{fill:none;stroke:var(--shop-card-accent,var(--public-brand-lime));stroke-width:1px;vector-effect:non-scaling-stroke}
          :global([dir='rtl']) .shop-card-scoop{transform:scaleX(-1)}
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
            .shop-card-scoop{display:none}
            .shop-card-name::after{background:CanvasText}
            .shop-card .shop-card-actions :global(.shop-card-action:focus-visible){outline-color:Highlight}
            .shop-card .shop-card-actions :global(.shop-card-action){border:1px solid ButtonText}
          }
          @media(prefers-reduced-motion:reduce){.shop-card :global(.shop-card-action){transition:none}.shop-card :global(.shop-card-action:active){transform:none}}
        `}</style>
              </article>
  );
}

