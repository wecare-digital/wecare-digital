import { homeHeroWords } from '../lib/publicHeroRotation';

/** Identical review hero in the prerendered route shell and resolved cart. */
export const CHECKOUT_REVIEW_HERO = {
  badgeLabel: 'Checkout',
  frame: 'Checkout: review and',
  words: homeHeroWords( ['confirm', 'verify', 'pay', 'continue'] ),
  sub: 'Review your order and pay securely.',
};
