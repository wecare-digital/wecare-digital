import { useEffect, useState } from 'react';
import { fetchShopCataloguePrices } from './servicePricing';
import { matchProductPrice, matchShopProductPrice, type ProductCataloguePrice } from './productPriceMatch';
export type { ProductCataloguePrice } from './productPriceMatch';

/** Match a current live row; abort obsolete reads and refresh on return to the tab. */
export function useProductCataloguePrice (slug: string, variantId: string, contribution = false): ProductCataloguePrice {
  const key = JSON.stringify([slug,variantId,contribution]);
  const [result,setResult] = useState<{key:string;value:ProductCataloguePrice} | null>(null);
  const missing = !slug || !variantId;
  useEffect(()=>{
    if (missing) return;
    // Older WebViews lack AbortController; fall back to a plain cancelled flag (no request signal).
    type Run={signal?:AbortSignal;cancelled:boolean;abort:()=>void};
    let controller:Run | undefined;
    const refresh=(announce=true)=>{
      controller?.abort();
      const native=typeof AbortController==='function'?new AbortController():undefined;
      const run:Run={signal:native?.signal,cancelled:false,abort:()=>{run.cancelled=true;native?.abort();}};
      controller=run;
      if(announce)setResult({key,value:{state:'loading'}});
      void fetchShopCataloguePrices(run.signal).then(data=>{
        if(!run.cancelled) setResult({key,value:contribution ? matchProductPrice(data.requests.contribute,variantId,true) : matchShopProductPrice(data.shop,slug,variantId)});
      }).catch(()=>{if(!run.cancelled)setResult({key,value:{state:'unavailable'}});});
    };
    refresh(false);
    const onFocus=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('focus',onFocus);
    return ()=>{controller?.abort();window.removeEventListener('focus',onFocus);};
  },[key,missing,slug,variantId,contribution]);
  if (missing) return {state:'unavailable'};
  return result?.key===key?result.value:{state:'loading'};
}
