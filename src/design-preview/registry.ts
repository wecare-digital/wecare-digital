/**
 * UNIVERSAL DESIGN PREVIEW REGISTRY  (viewer: src/pages/design-preview.tsx, route /design-preview/)
 *
 * The viewer embeds the REAL site routes in same-origin iframes, so fonts, tokens, media queries,
 * header, footer and consent banner render exactly as they do live. A proposal is a block of CSS
 * that is injected into the frame ("After"); "Before" is the untouched route.
 *
 * HOW TO ADD A PAGE / SECTION / PROPOSAL
 *  1. PAGE: add an entry to PREVIEW_PAGES with id, label and the real route path (trailing slash).
 *  2. SECTION: add { label, selector } to that page's `sections`. Use a real id or class from the
 *     page source; the section jump scrolls the frame to the first match.
 *  3. PROPOSAL: add an entry to PREVIEW_PROPOSALS with the PR link and a `css` map keyed by page
 *     path (use '*' for every page). Wrap phone-only rules in @media (max-width:767px); the frame
 *     is as wide as the width toggle, so the real media queries apply. No other file changes.
 *
 * NOTES
 *  - Consent state is per browser. Clear site data (or use Cookie settings in the footer) to see
 *    the cookie banner inside a frame.
 *  - Deployed headers allow same-origin framing (SAMEORIGIN). `next dev` follows next.config.js.
 *  - This page is noindex and is not linked from any menu, sitemap or manifest.
 */

export interface PreviewSection { label: string; selector: string }

export interface PreviewPage {
  id: string;
  label: string;
  path: string;
  sections: PreviewSection[];
}

export interface PreviewProposal {
  id: string;
  title: string;
  prUrl: string;
  note: string;
  /** CSS per page path. '*' applies to every page. */
  css: Record<string, string>;
}

export const PREVIEW_WIDTHS = [
  { id: '390', label: 'Phone 390', width: 390 },
  { id: '768', label: 'Tablet 768', width: 768 },
  { id: '1280', label: 'Desktop 1280', width: 1280 },
] as const;

const FOOTER: PreviewSection = { label: 'Footer', selector: '.ft-footer' };
const BANNER: PreviewSection = { label: 'Cookie banner', selector: '[data-consent-banner]' };

export const PREVIEW_PAGES: PreviewPage[] = [
  {
    id: 'home',
    label: 'Home',
    path: '/',
    sections: [
      { label: 'Hero', selector: '.home-hero' },
      { label: 'Workflow terminal', selector: '.wt-window' },
      { label: 'Flow section title', selector: '#home-flow-title' },
      { label: 'Closing band', selector: '.cb.home-close' },
      FOOTER,
      BANNER,
    ],
  },
  {
    id: 'contact',
    label: 'Contact',
    path: '/contact/',
    sections: [
      { label: 'Contact content', selector: '.contact-content' },
      { label: 'Where to find us', selector: '#cl-title' },
      FOOTER,
      BANNER,
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy',
    path: '/privacy/',
    sections: [
      { label: 'Intro', selector: '.lgd-intro' },
      { label: 'Contents', selector: '.lgd-toc' },
      { label: 'First section', selector: '.lgd-section' },
      FOOTER,
      BANNER,
    ],
  },
  {
    id: 'terms',
    label: 'Terms',
    path: '/terms/',
    sections: [
      { label: 'Intro', selector: '.lgd-intro' },
      { label: 'Contents', selector: '.lgd-toc' },
      { label: 'First section', selector: '.lgd-section' },
      FOOTER,
      BANNER,
    ],
  },
];

/**
 * PR #4102 phone type scale, reproduced from `git diff origin/wecare.digital...ui/mobile-type-scale`.
 * Covers the visible phone changes: section titles 32px, closing card 20/20/18px, workflow terminal
 * 16px (closing card applies under 900px, the rest under 768px), footer Cookie settings 16px, cookie banner 18px, and the 16px meta/nav token floor.
 * `html body` plus !important beats the components' scoped styled-jsx rules without editing them.
 */
const MOBILE_TYPE_SCALE_HOME = `
@media (max-width:899px){
  html body .cb.home-close .home-close-lead{font-size:20px !important}
  html body .cb.home-close .home-close-points strong{font-size:20px !important}
  html body .cb.home-close .home-close-panel .home-close-points > li{font-size:18px !important}
}
@media (max-width:767px){
  html body .home-flow-title,
  html body .cb.home-close .home-close-title{font-size:clamp(32px,8.2vw,36px) !important}
  html body .wt-bar-title,html body .wt-bar-state,html body .wt-play,
  html body .wt-line-text,html body .wt-ai-tag,html body .wt-ai-text,
  html body .wt-rollup-item,html body .wt-lane-name,html body .wt-lane-detail{font-size:16px !important}
}`;

const MOBILE_TYPE_SCALE_SHARED = `
@media (max-width:767px){
  :root{--public-phone-text-floor:16px;--public-meta-size:16px;--public-nav-heading-size:16px;
    --public-outlined-label-size:16px;--public-menu-description-size:16px}
  html body .ft-cookie{font-size:16px !important}
  html body .cb-text{font-size:18px !important}
}`;

export const PREVIEW_PROPOSALS: PreviewProposal[] = [
  {
    id: 'mobile-type-scale',
    title: 'Phone type scale (PR #4102, Home, footer and cookie banner only)',
    prUrl: 'https://github.com/wecare-digital/wecare-digital/pull/4102',
    note: 'Home closing card applies under 900px, other Home rules and the shared footer and cookie banner rules under 768px. Contact, Privacy and Terms only get the shared rules. Not reproduced: section title token, h1 to h4 mapping, button size, closing eyebrow floor, LegalDocument, ContactLocation, Header.',
    css: {
      '*': MOBILE_TYPE_SCALE_SHARED,
      '/': MOBILE_TYPE_SCALE_HOME,
    },
  },
];

export function proposalCssFor( proposal: PreviewProposal | undefined, path: string ): string {
  if ( !proposal ) return '';
  return [ proposal.css[ '*' ], proposal.css[ path ] ].filter( Boolean ).join( '\n' );
}
