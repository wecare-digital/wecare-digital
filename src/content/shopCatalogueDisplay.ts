import rows from './shopCatalogueDisplay.json';

/** Display-only projection from ProductsTable. Never use this for checkout. */
export type ShopCatalogueDisplay = {slug:string;descriptionHtml:string;priceMinor:number;status:string};
const bySlug = new Map<string,ShopCatalogueDisplay>(rows.map(row=>[row.slug,row]));

export function shopCatalogueDisplay(slug:string):ShopCatalogueDisplay | undefined {
  return bySlug.get(slug);
}

export function shopDisplayPrice(row:ShopCatalogueDisplay):string {
  return row.priceMinor===0 ? 'Free' : new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(row.priceMinor/100);
}
