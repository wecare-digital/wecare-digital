import React from 'react';
import Link from 'next/link';
import Button from './ui/Button';
import SearchMatchText from './SearchMatchText';
import { PUBLIC_SHELF_CARD_PALETTE as SHOP_CARD_PALETTE } from '../lib/publicHeroRotation';
import { SHOP_CARD_TABLE, shopCardSlotIndex, type ShopCardMark } from '../lib/shopCardSlots';
import { type ShopDisplayListing } from '../lib/publicCatalogueOrder';
import { registeredShopSku } from '../lib/catalogueDisplaySku';
import { shopCardDescription } from '../content/shopCardCopy';

export const SHOP_CARD_SLOTS = SHOP_CARD_PALETTE.map((palette, slot) => ({...palette, slot}));

/** Five approved marks, one per palette slot. Each sits in the Scoop's corner and is split into tiers
    that grow out of that corner, nearest first; --art-step is the tier's delay. */
const QUARTER_ARCS = <g fill="none" stroke="currentColor" strokeWidth="16" strokeLinecap="round"><g className="shop-art-grow" style={{'--art-step':'0ms'} as React.CSSProperties}><path d="M84 16A28 28 0 0 0 112 44"/></g><g className="shop-art-grow" style={{'--art-step':'250ms'} as React.CSSProperties}><path d="M50 16A62 62 0 0 0 112 78"/></g><g className="shop-art-grow" style={{'--art-step':'500ms'} as React.CSSProperties}><path d="M16 16A96 96 0 0 0 112 112"/></g></g>;
const ZIGZAG = <g fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"><g className="shop-art-grow" style={{'--art-step':'0ms'} as React.CSSProperties}><path d="M85.0 16.0L74.1 31.7L92.9 35.1L96.3 53.9L112.0 43.0"/></g><g className="shop-art-grow" style={{'--art-step':'250ms'} as React.CSSProperties}><path d="M56.0 16.0L44.4 34.1L63.5 44.0L62.5 65.5L84.0 64.5L93.9 83.6L112.0 72.0"/></g><g className="shop-art-grow" style={{'--art-step':'500ms'} as React.CSSProperties}><path d="M25.0 16.0L12.9 35.7L31.6 49.3L28.0 72.1L50.5 77.5L55.9 100.0L78.7 96.4L92.3 115.1L112.0 103.0"/></g></g>;
const DOT_FAN = <g fill="currentColor"><g className="shop-art-grow" style={{'--art-step':'0ms'} as React.CSSProperties}><circle cx="78" cy="16" r="7"/><circle cx="112" cy="50" r="7"/></g><g className="shop-art-grow" style={{'--art-step':'250ms'} as React.CSSProperties}><circle cx="48" cy="16" r="9.5"/><circle cx="66.7" cy="61.3" r="9.5"/><circle cx="112" cy="80" r="9.5"/></g><g className="shop-art-grow" style={{'--art-step':'500ms'} as React.CSSProperties}><circle cx="16" cy="16" r="12"/><circle cx="28.9" cy="64" r="12"/><circle cx="64" cy="99.1" r="12"/><circle cx="112" cy="112" r="12"/></g></g>;
const SPARKLE = <g fill="currentColor" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"><g className="shop-art-grow" style={{'--art-step':'0ms'} as React.CSSProperties}><path d="M94 18Q96.6 31.4 110 34Q96.6 36.6 94 50Q91.4 36.6 78 34Q91.4 31.4 94 18Z"/></g><g className="shop-art-grow" style={{'--art-step':'250ms'} as React.CSSProperties}><path d="M62 28Q67.8 58.2 98 64Q67.8 69.8 62 100Q56.2 69.8 26 64Q56.2 58.2 62 28Z"/></g><g className="shop-art-grow" style={{'--art-step':'500ms'} as React.CSSProperties}><path d="M104 81Q107 97 123 100Q107 103 104 119Q101 103 85 100Q101 97 104 81Z"/><path d="M26 7Q28.4 19.6 41 22Q28.4 24.4 26 37Q23.6 24.4 11 22Q23.6 19.6 26 7Z"/></g></g>;
const PAPER_FAN = <g fill="currentColor" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"><g className="shop-art-grow" style={{'--art-step':'0ms'} as React.CSSProperties}><path d="M112 16L112.0 52.0A36 36 0 0 1 76.0 16.0Z"/><path d="M112.0 50.0L112.0 118.0A102 102 0 0 1 77.1 111.8L100.4 47.9A34 34 0 0 0 112.0 50.0Z"/></g><g className="shop-art-grow" style={{'--art-step':'100ms'} as React.CSSProperties}><path d="M97.9 46.9L69.7 108.8A102 102 0 0 1 55.0 100.6L93.0 44.2A34 34 0 0 0 97.9 46.9Z"/></g><g className="shop-art-grow" style={{'--art-step':'200ms'} as React.CSSProperties}><path d="M90.8 42.6L48.5 95.8A102 102 0 0 1 36.2 84.3L86.7 38.8A34 34 0 0 0 90.8 42.6Z"/></g><g className="shop-art-grow" style={{'--art-step':'300ms'} as React.CSSProperties}><path d="M85.0 36.7L31.1 78.1A102 102 0 0 1 21.9 63.9L82.0 32.0A34 34 0 0 0 85.0 36.7Z"/></g><g className="shop-art-grow" style={{'--art-step':'400ms'} as React.CSSProperties}><path d="M80.8 29.6L18.5 56.7A102 102 0 0 1 13.0 40.7L79.0 24.2A34 34 0 0 0 80.8 29.6Z"/></g><g className="shop-art-grow" style={{'--art-step':'500ms'} as React.CSSProperties}><path d="M78.5 21.6L11.4 32.8A102 102 0 0 1 10.0 16.0L78.0 16.0A34 34 0 0 0 78.5 21.6Z"/></g></g>;
const CARD_ART: Record<ShopCardMark, React.ReactNode> = {arcs: QUARTER_ARCS, zigzag: ZIGZAG, dots: DOT_FAN, sparkle: SPARKLE, fan: PAPER_FAN};

export function ShopCard({listing,query,palette,description,price,detail,spotlight = false,headingLevel = 2}:{
  listing:ShopDisplayListing; query:string; palette?:{fill:string;accent:string;slot?:number};
  description?:string; price?:string; detail?:string; spotlight?:boolean;
  /** Heading rank of the card title; the shop shelf uses h2, Home nests it under an h3. */
  headingLevel?:2|4;
}) {
  const slot = shopCardSlotIndex(palette?.slot ?? Math.max(0, SHOP_CARD_PALETTE.findIndex(item => item.fill === palette?.fill)));
  const { ink, mark } = SHOP_CARD_TABLE[slot];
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
                <div className="shop-card-art" aria-hidden="true" style={{color:ink,'--art-card':`${spotlight ? 0 : slot*400}ms`} as React.CSSProperties}><svg viewBox="0 0 128 128" focusable="false" aria-hidden="true">{CARD_ART[mark]}</svg></div>
                { headingLevel === 4
                  ? <h4 className="shop-card-name"><SearchMatchText text={ listing.name } query={ query } /></h4>
                  : <h2 className="shop-card-name"><SearchMatchText text={ listing.name } query={ query } /></h2> }
                <p className="shop-card-tag">{ description ?? shopCardDescription(listing) }</p>
                {detail && <p className="shop-card-sku shop-card-match"><SearchMatchText text={detail} query={query} /></p>}
                { !spotlight && price && <p className="shop-card-price">{price}</p> }
                { listing.discoveryStatus === 'Quote on request' && <p className="shop-card-availability">Quote on request</p> }
                { !spotlight && sku && <p className="shop-card-sku" data-wc-no-translate="true">SKU: <strong>{ sku }</strong></p> }
                <div className="shop-card-actions">
                  {pending ? <Button variant="primary" glyph={false} className="shop-card-action" type="button" disabled>Coming soon</Button>
                    : <Link className="shop-card-action" data-wc-action="primary" data-wc-action-arrow="" href={ listing.href } prefetch={ false } aria-label={ ( listing.href.startsWith('/orders/') ? 'Open in Orders: ' : 'Open ' ) + listing.name }>Open</Link>}
                </div>
              <style jsx>{`
          .shop-card{
            flex:0 0 min(100%,340px);flex-direction:column;gap:10px;padding:22px;min-height:330px;
            aspect-ratio:10/11;
          }
          .shop-card[data-shop-spotlight]{flex:0 1 340px;inline-size:100%}
          /* Scoop: a curved bite at the top corner that holds the artwork. Drawn over the card in the
             page colour, so the card keeps its own fill and border. */
          .shop-card{position:relative;--shop-scoop:128px}
          .shop-card-scoop{position:absolute;inset-block-start:-1px;inset-inline-end:-1px;width:var(--shop-scoop);height:var(--shop-scoop);overflow:visible;pointer-events:none}
          .shop-card-scoop-fill{fill:#fff}
          .shop-card-scoop-edge{fill:none;stroke:var(--shop-card-accent,var(--public-brand-lime));stroke-width:1px;vector-effect:non-scaling-stroke}
          :global([dir='rtl']) .shop-card-scoop{transform:scaleX(-1)}
          .shop-card-art{position:relative;z-index:1;align-self:flex-end;width:calc(var(--shop-scoop) * .78);aspect-ratio:1;flex:none;margin-block:-20px calc(var(--shop-scoop) * .22);margin-inline-end:-20px;pointer-events:none}
          .shop-card-art svg{display:block;width:100%;height:100%;overflow:visible}
          /* Motion: build from the corner, hold for most of the loop, fade, repeat. Without motion the
             marks are simply drawn. */
          @media(prefers-reduced-motion:no-preference){
            .shop-card-art :global(.shop-art-grow){transform-box:view-box;transform-origin:112px 16px;animation:shop-art-grow 6s cubic-bezier(.3,0,.2,1) calc(var(--art-card) + var(--art-step)) infinite both}
          }
          @media(max-width:767px){.shop-card{padding:18px}.shop-card-art{margin-block-start:-10px;margin-inline-end:-10px}}
          @media(max-width:330px){.shop-card{padding:14px}.shop-card-art{margin-block-start:-10px;margin-inline-end:-10px}}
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
              <style jsx global>{`
          @keyframes shop-art-grow{0%{transform:scale(.35);opacity:0}12%{transform:scale(1.05);opacity:1}18%,90%{transform:scale(1);opacity:1}97%,100%{transform:scale(1);opacity:0}}
        `}</style>
              </article>
  );
}

