const BRAND = 'WECARE.DIGITAL';
/** Google shows about 60 characters of a title before truncating it. */
export const TITLE_MAX = 60;
/**
 * Public document titles share one suffix, including titles supplied by authored content.
 * The suffix is dropped when appending it would push a title past TITLE_MAX and the page's own
 * label already fits: the primary keywords sit in the label, so they are never the part cut.
 * A label that is itself longer than TITLE_MAX keeps the suffix (cutting it would not help) and
 * must be shortened where it is authored.
 */
export function buildPageTitle( page: string ): string {
  const label = page.trim().replace( /\s*(?:[|—–-]\s*|by\s+)wecare(?:\.digital)?(?:\s+Blog)?\s*$/i, '' ).trim();
  const full = `${label} | ${BRAND}`;
  return full.length > TITLE_MAX && label.length <= TITLE_MAX ? label : full;
}
