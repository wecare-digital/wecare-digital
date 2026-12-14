import type { ServicePrice } from './servicePricing';

export type ProductCataloguePrice = { state: 'loading' | 'unavailable' } | {
  state: 'ready'; formattedPrice: string; paise: number;
};

/** Only an available, reconciled server row for the exact variant may drive
 * a paid product action. Display values never become payment authority. */
export function matchProductPrice (
  row: (ServicePrice & { sku?: string }) | undefined, variantId: string, contribution = false,
): ProductCataloguePrice {
  if (!row?.available || !row.breakdown || (!contribution && (!variantId || row.sku !== variantId))) return {state:'unavailable'};
  const paise = contribution ? row.breakdown.totalPayablePaise : row.breakdown.itemSubtotalPaise;
  if (!Number.isSafeInteger(paise) || paise <= 0 || row.paise !== paise) return {state:'unavailable'};
  return {state:'ready',paise,formattedPrice:'₹'+(paise/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})};
}

/** Resolve the public price by current slug, or by a unique exact variant SKU
 * when the catalogue slug has changed. A conflicting direct row fails closed.
 * Payment still resolves the product ID server-side. */
export function matchShopProductPrice (
  rows: Record<string, ServicePrice & { sku?: string }>, slug: string, variantId: string,
): ProductCataloguePrice {
  if (Object.prototype.hasOwnProperty.call(rows, slug)) return matchProductPrice(rows[slug], variantId);
  if (!slug || !variantId) return {state:'unavailable'};
  const matches = Object.values(rows).filter(row => row.sku === variantId);
  return matchProductPrice(matches.length === 1 ? matches[0] : undefined, variantId);
}
