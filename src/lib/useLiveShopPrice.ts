import { useEffect, useState } from 'react';
import { fetchShopCataloguePrices, type ServicePrice } from './servicePricing';

type AvailablePrice = Extract<ServicePrice, { available: true }>;
type PriceState = { key: string; price: AvailablePrice | null };

/** The public price is display-only. A matching live SKU is required; the
 * authenticated checkout always obtains its own authoritative order quote. */
export function useLiveShopPrice ( slug: string, sku?: string | null ) {
  const key = sku ? slug + ':' + sku : '';
  const [ state, setState ] = useState<PriceState | null>( null );
  useEffect( () => {
    if ( !key || !sku ) return;
    let active = true;
    const read = async () => {
      const { shop } = await fetchShopCataloguePrices();
      const row = shop[slug];
      if ( active ) setState( { key, price: row?.available && row.sku === sku ? row : null } );
    };
    void read();
    const refresh = () => { if ( document.visibilityState === 'visible' ) void read(); };
    window.addEventListener( 'focus', refresh );
    return () => { active = false; window.removeEventListener( 'focus', refresh ); };
  }, [ key, sku, slug ] );
  return {
    loading: Boolean( key && state?.key !== key ),
    price: key && state?.key === key ? state.price : null,
  };
}
