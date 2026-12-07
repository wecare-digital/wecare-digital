import { useEffect, useState } from 'react';
import { fetchShopCataloguePrices } from './servicePricing';
import { matchProductPrice, type ProductCataloguePrice } from './productPriceMatch';
export type { ProductCataloguePrice } from './productPriceMatch';

/** Match a current live row; abort obsolete reads and refresh on return to the tab. */
export function useProductCataloguePrice (slug: string, variantId: string, contribution = false): ProductCataloguePrice {
  const key = JSON.stringify([slug,variantId,contribution]);
  const [result,setResult] = useState<{key:string;value:ProductCataloguePrice} | null>(null);
  useEffect(()=>{
    if (!slug || !variantId) {
      setResult({key,value:{state:'unavailable'}});
      return;
    }
    let controller:AbortController | undefined;
    const refresh=()=>{
      controller?.abort();
      const run=new AbortController();
      controller=run;
      setResult({key,value:{state:'loading'}});
      void fetchShopCataloguePrices(run.signal).then(data=>{
        if(!run.signal.aborted) setResult({key,value:matchProductPrice(contribution?data.requests.contribute:data.shop[slug],variantId,contribution)});
      }).catch(()=>{if(!run.signal.aborted)setResult({key,value:{state:'unavailable'}});});
    };
    refresh();
    const onFocus=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('focus',onFocus);
    return ()=>{controller?.abort();window.removeEventListener('focus',onFocus);};
  },[key,slug,variantId,contribution]);
  return result?.key===key?result.value:{state:'loading'};
}
