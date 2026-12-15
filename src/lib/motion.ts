/**
 * Shared motion helpers. CSS already honours prefers-reduced-motion through tokens.css (the
 * --motion-duration-* tokens collapse under the media query). These helpers cover the two cases
 * CSS cannot reach: a script choosing a scroll behaviour, and a script reading the preference.
 */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** 'auto' under reduced motion, otherwise 'smooth'. Use instead of a literal behavior: 'smooth'. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
