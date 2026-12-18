import rows from './shopCatalogueDisplay.json' with { type: 'json' };

/** Display-only projection from ProductsTable. Never use this for checkout. */
export type ShopCatalogueDisplay = {slug:string;descriptionHtml:string;priceMinor:number;status:string};
const bySlug = new Map<string,ShopCatalogueDisplay>(rows.map(row=>[row.slug,row]));

export function shopCatalogueDisplay(slug:string):ShopCatalogueDisplay | undefined {
  return bySlug.get(slug);
}

export function shopDisplayPrice(row:ShopCatalogueDisplay):string {
  return row.priceMinor===0 ? 'Free' : new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(row.priceMinor/100);
}

/** Only verified registered catalogue identities have display prices. A draft
 * price is informational and must never activate purchase or checkout. */
export function shopCardPrice(slug:string, registeredSku:string | undefined):string | undefined {
  if (!registeredSku || slug==='niji-setu') return undefined;
  const row=shopCatalogueDisplay(slug);
  if (!row) return undefined;
  if (row.priceMinor===0) return 'Free';
  const label=row.status==='draft'?'Draft price':slug==='atmos-nano-climate'?'Report price':slug==='contribute'?'Total':'Price';
  const price=label+': '+shopDisplayPrice(row);
  return row.status==='draft' ? price+' · Not for sale' : price;
}
