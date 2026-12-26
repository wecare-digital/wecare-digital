import React, { useEffect, useState } from 'react';
import { CART_KEY, CART_CHANGED_EVENT, createCartBadgeSync } from '../lib/cartStorage';
import { NAV_ICON_PATHS, navIconViewBox } from '../lib/publicNavigationIcons';

/**
 * The Shopping Bag control on the right of the public header.
 *
 * SELF-STYLING, like BrandLockup and RotatingHero. styled-jsx only attaches its scoping class to
 * lowercase DOM tags it can see in the file it compiles, never to a capitalised component, so a
 * `<style jsx>` block in Header.tsx cannot reach in here. The component owns its CSS and Header
 * owns nothing but the placement of the element - which is why `margin-inline-start:auto` is
 * declared below rather than in the parent.
 *
 * A PLAIN <a>, NOT next/link, for the same reason the logo above it is one: styled-jsx cannot
 * scope `<Link className="...">`, and every other row in this header is a plain anchor too. The
 * trailing slash is load-bearing - next.config.js sets trailingSlash, so /cart would 308 before
 * resolving.
 *
 * THE GLYPH IS INLINE SVG, using the exact path and viewBox of the Shop row
 * in the public navigation. Material Symbols Outlined "local_mall", FILL 0 /
 * wght 400 / GRAD 0 / opsz 24; the shared lookup is the source of truth.
 * Keeping it inline avoids a network dependency and lets the glyph inherit
 * currentColor. The upload copy at public/icons/shopping-bag.svg matches it.
 *
 * THE COUNT IS READ AFTER MOUNT, AND THAT IS NOT LAZINESS. The cart lives in localStorage
 * (src/lib/cart.ts) and these pages are statically exported, so the server render has no cart to
 * read. Rendering a server-side 0 and then swapping it for 3 is a hydration mismatch; rendering
 * nothing until the effect runs is not. `null` therefore means "not read yet" and is distinct from
 * 0, and the badge is absent in both cases - so there is no flash of a wrong number, only a badge
 * that appears.
 *
 * The count is a separate CSS-pixel badge inside the existing hit target, not
 * text scaled down by the SVG viewBox. Its physical lower-right position keeps
 * the handle clear in both LTR and RTL. The accessible link name reports the
 * full real count even when the visual count is capped at 99+.
 */

/** Above this, the badge reads as a smudge rather than a number. */
const BADGE_CEILING = 99;

const HeaderCart: React.FC = () => {
  const [ count, setCount ] = useState<number | null>( null );

  useEffect( () => {
    const { sync, dispose } = createCartBadgeSync(
      () => window.localStorage.getItem( CART_KEY ),
      async () => ( await import( '../lib/cart' ) ).cartCount(),
      setCount,
    );
    sync();
    // `storage` covers another tab; the custom event covers this one, where a write made by
    // /shop/<slug>/'s add-to-cart button does not fire `storage` on its own window.
    window.addEventListener( 'storage', sync );
    window.addEventListener( CART_CHANGED_EVENT, sync );
    return () => {
      dispose();
      window.removeEventListener( 'storage', sync );
      window.removeEventListener( CART_CHANGED_EVENT, sync );
    };
  }, [] );

  const badge = count !== null && count > 0
    ? ( count > BADGE_CEILING ? `${BADGE_CEILING}+` : String( count ) )
    : '';

  /**
   * The whole accessible name is an attribute; only the decorative count is visible.
   *
   * The owner asked for the label deleted, not clipped, so the visually-hidden span and the clipped
   * count phrase are both gone. The name has to live somewhere: a link whose only content is an
   * aria-hidden glyph has no accessible name, which a screen reader announces as a bare "link" and
   * Lighthouse fails as a discernible-name violation (it is one of the audits that keeps this site
   * at 100).
   *
   * THE COST, STATED PLAINLY: attribute text is never translated. SupportWidget's walker rewrites
   * text nodes only, so this string stays English in languages where a text node would have been
   * translated. That is the trade "delete it" buys, and it was the only reason the clipped node
   * existed.
   *
   * The count is folded in because the decorative badge is aria-hidden, so without it
   * the number would be invisible to a screen reader. Absent before the cart has been read, rather
   * than guessed at zero.
   */
  const accessibleName = count === null
    ? 'Shopping Bag'
    : count === 0
      ? 'Shopping Bag, empty'
      : `Shopping Bag, ${count} ${count === 1 ? 'item' : 'items'}`;

  return (
    // A plain anchor rather than next/link: styled-jsx does not scope a capitalised component, so
    // `<Link className="hdr-cart">` would render with none of the CSS below. The logo in Header.tsx
    // and every row of the nav menu carry the same exemption for the same reason.
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    <a className="hdr-cart" href="/checkout/" aria-label={ accessibleName }>
      <span className="hdr-cart-glyph" aria-hidden="true">
        <svg viewBox={ navIconViewBox( 'Shop' ) } focusable="false">
          <path d={ NAV_ICON_PATHS.Shop } />
        </svg>
      </span>
      { badge && (
        <span key={ badge } className="hdr-cart-n" aria-hidden="true" dir="ltr"
          data-wc-no-translate="true">{ badge }</span>
      ) }

      <style jsx>{`
        /* THE BAG CONTROL - NO LABEL, NO BORDER, NO FILL AT REST, on owner instruction. "Shopping
           Bag" was how the icon was identified, not copy to render. The chip treatment that
           matched .nav-trigger is gone with it.
           44px square is kept: it is the WCAG 2.5.8 target floor, and it is now pure hit area
           rather than a visible box. margin-inline-start:auto puts it on the right of .hdr-in's
           flex row and mirrors on its own in an RTL document. flex-shrink:0 because the brand
           lockup beside it is nowrap, so without it a narrow viewport squeezes the bag. */
        .hdr-cart{
          position:relative;margin-inline-start:auto;flex-shrink:0;
          display:inline-flex;align-items:center;justify-content:center;
          inline-size:44px;min-height:44px;padding:0;box-sizing:border-box;
          background:none;border:0;border-radius:10px;
          color:var(--public-brand-green);text-decoration:none;
          transition:background-color .18s ease;
        }
        /* Same strong brand-lime hover and radius as the menu trigger. The bag
           stays dark green; the 44px hit target is transparent at rest.
           Pointer-only hover prevents the lime fill sticking on touch devices. */
        @media (hover:hover) and (pointer:fine){
          .hdr-cart:hover{background:var(--public-brand-lime);border-radius:var(--public-hover-radius)}
        }
        /* The focus ring STAYS. It is not decoration - removing the border is a visual request,
           and a keyboard user still has to see where they are (WCAG 2.4.7, and 1.4.11 for the
           indicator's own contrast). */
        /* The two-tone ring .nav-trigger uses: a 2px white spacer so the ring is not drawn flush
           against the chip it surrounds, then 3px of opaque #1a3a2a, which measures 12.48:1
           against the white header. A single translucent stop was measured at 1.44:1 and failed
           WCAG 1.4.11 on the sibling control. */
        .hdr-cart:focus-visible{box-shadow:0 0 0 2px #fff,0 0 0 5px var(--public-brand-green)}

        /* Preserve the 36px header glyph and 44px interaction target; the
           menu's shared Shop viewBox gives the same artwork at header size. */
        .hdr-cart-glyph{position:relative;display:inline-flex;flex-shrink:0;inline-size:36px;block-size:36px}
        .hdr-cart-glyph svg{inline-size:36px;block-size:36px;display:block;fill:currentColor}

        /* An independent, legible count (12 CSS px) with an opaque contrast surface.
           Keep it within the unchanged 44px target: 18px high, at the physical
           bottom-right. At 36px artwork size this leaves the entire curved
           handle above the badge, including in RTL. Only the lower corner is
           overlaid. Width grows for 99+; no shrinking or wrapping of digits. */
        .hdr-cart-n{
          position:absolute;right:0;bottom:0;
          display:inline-flex;align-items:center;justify-content:center;
          min-inline-size:18px;block-size:18px;padding-inline:3px;box-sizing:border-box;
          border:1px solid var(--public-brand-green);border-radius:999px;
          background:var(--public-brand-lime);color:var(--public-brand-green);
          font-family:var(--font-sans);font-size:max(12px,var(--public-phone-text-floor));font-weight:700;line-height:1;
          letter-spacing:0;font-variant-numeric:tabular-nums;white-space:nowrap;
          pointer-events:none;direction:ltr;unicode-bidi:isolate;
          animation:cart-count-reveal .22s ease both;
        }
        @keyframes cart-count-reveal{from{opacity:.55}to{opacity:1}}
        @media(forced-colors:active){
          .hdr-cart-n{background:Canvas;color:CanvasText;border-color:CanvasText}
        }

        /* NO LABEL RULES AT ALL ANY MORE. The two clipped text nodes this component used to render
           are deleted, so their rules went with them. The name is an aria-label on the anchor - see
           the note beside accessibleName for what that costs. No width breakpoint either: the
           control is a constant 44px square, so the old 767px label-clipping query had nothing
           left to clip. */
        /* The bag swings once on arrival, and again on hover, focus or tap. */
        @media(prefers-reduced-motion:no-preference){
          .hdr-cart-glyph{transform-origin:50% 12%;animation:cart-swing .9s ease-in-out .7s 1}
          .hdr-cart-glyph svg{transform-origin:50% 12%}
          .hdr-cart:hover svg,.hdr-cart:focus-visible svg,.hdr-cart:active svg{animation:cart-swing .9s ease-in-out 1}
        }
        @keyframes cart-swing{20%{rotate:14deg}40%{rotate:-11deg}60%{rotate:7deg}80%{rotate:-4deg}}
        @media(prefers-reduced-motion:reduce){
          .hdr-cart{transition:none}
          .hdr-cart-n{animation:none}
        }
      `}</style>
    </a>
  );
};

export default HeaderCart;
