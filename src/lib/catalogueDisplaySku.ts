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
export function validateShelfDisplaySkus(rows: readonly {href:string;sku?:string;displaySku?:string}[]): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const code = catalogueDisplaySku(row);
    if (!/^[A-Z0-9]{8}$/.test(code) || ((row.sku || row.displaySku) && code.startsWith(BROWSE_SKU_PREFIX)) || seen.has(code)) {
      throw new Error('Invalid or duplicate Shop display SKU: '+code+' ('+row.href+')');
    }
    seen.add(code);
  }
}
