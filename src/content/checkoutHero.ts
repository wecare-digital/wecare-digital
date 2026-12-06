import { homeHeroWords } from '../lib/publicHeroRotation';

/** Identical review hero in the prerendered route shell and resolved cart. */
export const CHECKOUT_REVIEW_HERO = {
  frame: 'Your order, ready to',
  words: homeHeroWords( ['review', 'confirm', 'pay', 'continue'] ),
  sub: 'Clear pricing, secure payments.',
  homeRhythm: true,
};
