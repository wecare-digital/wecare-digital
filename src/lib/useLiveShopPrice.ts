import { useEffect, useState } from 'react';
import { fetchShopCataloguePrices, type ServicePrice } from './servicePricing';
import { formatPaiseINR } from './money';

/** Presentation only. Never substitute a snapshot amount, draft or different SKU. */
export function matchLiveShopPrice ( row: (ServicePrice & { sku?: string }) | undefined, sku: string ): string {
  if ( !sku || row?.available !== true || row.sku !== sku
    || row.breakdown?.itemSubtotalPaise !== row.paise ) return '';
  return formatPaiseINR( row.paise, 'INR' );
}

export function useLiveShopPrice ( slug: string, sku: string ): string {
  const key = slug + ':' + sku;
  const [ result, setResult ] = useState( { key: '', price: '' } );
  useEffect( () => {
    if ( !slug || !sku ) return;
    let controller: AbortController | undefined;
    const refresh = async () => {
      controller?.abort();
      const run = new AbortController();
      controller = run;
      setResult( { key, price: '' } );
      const data = await fetchShopCataloguePrices( run.signal );
      if ( !run.signal.aborted ) setResult( { key, price: matchLiveShopPrice( data.shop[slug], sku ) } );
    };
    void refresh();
    window.addEventListener( 'focus', refresh );
    return () => { controller?.abort(); window.removeEventListener( 'focus', refresh ); };
  }, [ slug, sku, key ] );
  return result.key === key ? result.price : '';
}
