import React from 'react';
import { useProductCataloguePrice } from '../lib/productCataloguePrice';

/** Informational routes retain their separate enquiry or booking workflow. */
export default function CatalogueEstimate({slug, sku, label}: {slug:string; sku:string; label:string}) {
  const price = useProductCataloguePrice(slug, sku);
  if (price.state !== 'ready' || price.singleTotalPaise === undefined) return null;
  return <p data-wc-no-translate="true">{label} · Base price {price.formattedPrice} · Estimated total with taxes and charges ₹{(price.singleTotalPaise/100).toFixed(2)}</p>;
}
