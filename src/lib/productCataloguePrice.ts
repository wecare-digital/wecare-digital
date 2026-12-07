import { useEffect, useState } from 'react';
import { fetchShopCataloguePrices } from './servicePricing';
import { matchProductPrice, type ProductCataloguePrice } from './productPriceMatch';
export type { ProductCataloguePrice } from './productPriceMatch';

/** Never reuse an old asynchronous result when a route or variant changes. */
export function useProductCataloguePrice (slug: string, variantId: string, contribution = false): ProductCataloguePrice {
  const key = JSON.stringify([slug,variantId,contribution]);
  const [result,setResult] = useState<{key:string;value:ProductCataloguePrice} | null>(null);
  useEffect(()=>{
    if (!slug || !variantId) {
      setResult({key,value:{state:'unavailable'}});
      return;
    }
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort();
      const run = new AbortController();
      controller = run;
      setResult(null);
      void fetchShopCataloguePrices(run.signal).then(data=>{
        if(!run.signal.aborted) setResult({key,value:matchProductPrice(contribution?data.requests.contribute:data.shop[slug],variantId,contribution)});
      }).catch(()=>{if(!run.signal.aborted)setResult({key,value:{state:'unavailable'}});});
    };
    refresh();
    window.addEventListener('focus', refresh);
    return ()=>{ controller?.abort(); window.removeEventListener('focus', refresh); };
  },[key,slug,variantId,contribution]);
  return result?.key===key?result.value:{state:'loading'};
}
