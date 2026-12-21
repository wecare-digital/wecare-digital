import bharatCatalogue from '../content/bharatSearchCatalogue.json' with { type: 'json' };
import { SUBSCRIBE_SKU } from '../config/subscribe.ts';

/** Reserved Z-prefixed public reference codes are NOT commerce/variant IDs.
 * Stable across menu insertion, deletion and reordering. Keep the existing
 * backend canonical and display SKUs for real ProductsTable identities.
 */
export const BROWSE_SKU_PREFIX = 'Z';
export function browseCatalogueSku(href: string): string {
  const i = href.search(/[?#]/);
  const key = (i < 0 ? href : href.slice(0,i)).replace(/\/+$/, '') + (i < 0 ? '' : href.slice(i));
  let hash = 2166136261;
  for (const ch of key) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return BROWSE_SKU_PREFIX + hash.toString(36).toUpperCase().padStart(7,'0');
}
export function catalogueDisplaySku(row: {href:string;sku?:string;displaySku?:string}): string {
  return row.displaySku || row.sku || browseCatalogueSku(row.href);
}
/** Registered draft variants verified against ProductsTable and the 7 Dec register.
 * Display/search metadata only: no publication flags or checkout identities are
 * projected for unpublished products. A published listing wins. */
const REGISTERED_DRAFT_SKUS: Readonly<Record<string,string>> = {
  ...Object.fromEntries(bharatCatalogue.map(({pageId, sku}) => ['bharat-search-' + pageId, sku])),
  'atmos-mattercount':'MCT7Q4K2', 'elsewhere-flight':'EFL8M3Q7',
  'elsewhere-rail':'ERL5K8Q2', 'elsewhere-cruise':'ECR9Q4M6',
  'niji-setu-parichay':'NJP7M4Q2', 'niji-setu-khata':'NJK6Q8M3',
  'udyam-bids':'UDB7K4Q9', 'get-kosh':'GTK8M5Q2',
  'browse:/orders/#service=subscribe': SUBSCRIBE_SKU,
};
/** Genuine registered product codes only. Non-product actions show no SKU. */
export function registeredShopSku(row: {slug?:string;sku?:string;displaySku?:string}): string | undefined {
  const code = row.displaySku || row.sku || (row.slug && REGISTERED_DRAFT_SKUS[row.slug]);
  return code && /^[A-Y0-9][A-Z0-9]{7}$/.test(code) ? code : undefined;
}
export function validateShelfDisplaySkus(rows: readonly {slug?:string;href:string;sku?:string;displaySku?:string}[]): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const code = registeredShopSku(row) || catalogueDisplaySku(row);
    if (!/^[A-Z0-9]{8}$/.test(code) || ((row.sku || row.displaySku) && code.startsWith(BROWSE_SKU_PREFIX)) || seen.has(code)) {
      throw new Error('Invalid or duplicate Shop display SKU: '+code+' ('+row.href+')');
    }
    seen.add(code);
  }
}
