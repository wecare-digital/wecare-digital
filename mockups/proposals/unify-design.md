# Plan: one design across all pages

Plan only. No `src/` change until the owner approves the refined Home. Each page is built in the mockup first (see `.kiro/steering/mockup-first.md`).

## Shared pieces to centralise
- **Tokens:** `src/styles/tokens.css` stays the single source for spacing (64px phone and 96px desktop section gap), the type scale (phone text 16px or more) and colours. Mockup copy: `mockups/assets/mockup.css`.
- **Button:** one foundation Button (`src/styles/button.css`, `src/styles/public-button-theme.css`). Lime, 13px radius, 54px, no icon. Remove page-level button overrides.
- **Highlight card:** one rounded 12px card with an inset rounded accent bar (R1), used for flow lists, product points and blog callouts. New file such as `src/styles/highlight.css`.
- **Reveal helper:** one small React hook or component that fades and lifts a section once, and does nothing under reduced motion. It replaces the per-page animation code in `src/pages/index.tsx`.
- **Bottom clearance:** one rule so the fixed chat pill (`src/components/SupportWidget.tsx`) and the consent banner never cover the footer.
- **Stay connected and footer:** keep `src/components/Footer.tsx` and `src/components/PublicShare.tsx` as the only versions.
- **Closing band:** `src/components/public/ClosingBand.tsx` is reused wherever a page ends with a call to action.

## Pages
- Static: `src/pages/index.tsx`, `contact.tsx`, `privacy.tsx`, `terms.tsx`, `auth.tsx`, `404.tsx`, `expo-week.tsx`, `get-kosh.tsx`, `udyam-bids.tsx`, `vault.tsx`, `orders.tsx`, `anew.tsx`.
- Shop (dynamic): `src/pages/shop/index.tsx` with `src/components/ShopListingView.tsx`; `src/pages/shop/[slug].tsx` with `src/components/ProductPage.tsx`, `ShopProductHead.tsx`, `ProductBuyBox.tsx`, `ProductBlogPanel.tsx`.
- Blog (dynamic): `src/pages/blog/index.tsx` and `blog/topic` with `src/components/BlogIndexView.tsx`, `BlogIndexHead.tsx`, `BlogHero.tsx`, `BlogSearch.tsx`, `BlogTags.tsx`; `src/pages/post/[slug].tsx`.
- Product folders: `aastha`, `atmos`, `bharat-search`, `dastavez`, `elsewhere`, `hilos`, `hunar`, `niji-setu`, `checkout`, `orders`, `ws` under `src/pages`.

## Proposed order
1. Home (current work). Owner approves R1 to R7.
2. Move the approved shared pieces into `src/styles` and components, then apply to Home.
3. Shop listing and product page (most traffic, most Button and card use).
4. Blog index, topic and post pages.
5. Contact, terms, privacy, auth, 404.
6. Checkout and orders (careful: no behaviour change, only spacing and Button).
7. Product folders, one by one.

## Rules for every page
- Mockup first, noindex, no trackers.
- Shared Button with no icon. Phone text 16px or more. Short copy.
- Dynamic pages get a mockup with sample data, including empty, long-title and many-item cases.
- Motion only through the shared reveal helper, off for reduced motion.
- After each page, check 390px for horizontal overflow and the bottom of the page behind the chat pill.
