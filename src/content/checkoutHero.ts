import { homeHeroWords } from '../lib/publicHeroRotation';

/** Identical review hero in the prerendered route shell and resolved cart. */
export const CHECKOUT_REVIEW_HERO = {
  badgeLabel: 'Checkout',
  frame: 'Your order, ready to',
  words: homeHeroWords( ['review', 'confirm', 'pay', 'continue'] ),
  sub: 'Clear pricing, secure payments.',
  homeRhythm: true,
};

/** Paid order requests use Checkout's exact Home rhythm, palette and action vocabulary. */
export const CHECKOUT_REQUEST_HERO = {
  ...CHECKOUT_REVIEW_HERO,
  badgeLabel: 'Request checkout',
  frame: 'Your request, ready to',
};
