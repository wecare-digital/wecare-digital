import React from 'react';
import type { CheckoutQuote } from '../../lib/checkoutQuote';
import { formatPaiseINR } from '../../lib/money';

/** Presentation only: every monetary value comes from the validated server quote. */
interface CheckoutReceiptProps {
  quote: CheckoutQuote;
  consolidateGst?: boolean;
  itemSku?: string;
  paid?: boolean;
  requestSummary?: boolean;
  /** Invoice-aligned totals; the cart already displays its items. */
  invoiceSummary?: boolean;
}

export default function CheckoutReceipt ( { quote, consolidateGst = false, itemSku, paid = false, requestSummary = false, invoiceSummary = false }: CheckoutReceiptProps ): React.ReactElement {
  const { charges, items } = quote;
  const money = ( paise: number ) => formatPaiseINR( paise, quote.currency );
  return (
    <div className={ requestSummary ? "receipt receipt--request" : "receipt" }>
      { !invoiceSummary && <ul className="receipt-items" aria-label="Order items">
        { items.map( ( item, index ) => (
          <li key={ `${index}-${item.name}` }>
            <div>
              <strong>{ item.name }</strong>
              { requestSummary ? <small>SKU: <span data-wc-no-translate="true">{ itemSku }</span>{ item.quantity > 1 ? ` · Qty ${ item.quantity }` : null }</small> : <>
                { itemSku && items.length === 1 && <small data-wc-no-translate="true">{ itemSku }</small> }
                <small>Qty { item.quantity } · { money( item.unitPricePaise ) } each</small>
              </> }
            </div>
            { !requestSummary && <span data-wc-no-translate="true">{ money( item.totalPaise ) }</span> }
          </li>
        ) ) }
      </ul> }
      { ( invoiceSummary || requestSummary ) ? <dl className="receipt-charges">
        <div><dt>Items Subtotal</dt><dd data-wc-no-translate="true">{ money( charges.merchandisePaise ) }</dd></div>
        { charges.discountPaise > 0 && <div><dt>{ charges.discountLabel && charges.discountLabel !== 'Delight' ? 'Discount' : 'Delight' }</dt><dd data-wc-no-translate="true">−{ money( charges.discountPaise ) }</dd></div> }
        { charges.deliveryPaise > 0 && <div><dt>Express</dt><dd data-wc-no-translate="true">{ money( charges.deliveryPaise ) }</dd></div> }
        { charges.convenienceFeePaise > 0 && <div><dt>Convenience Fee</dt><dd data-wc-no-translate="true">{ money( charges.convenienceFeePaise ) }</dd></div> }
        { charges.supplyGstPaise + charges.convenienceGstPaise > 0 && <div><dt>GST</dt><dd data-wc-no-translate="true">{ money( charges.supplyGstPaise + charges.convenienceGstPaise ) }</dd></div> }
        <div className="receipt-total"><dt>{ paid ? 'Amount paid' : 'Amount payable' }</dt><dd data-wc-no-translate="true">{ money( charges.totalPaise ) }</dd></div>
      </dl> : <dl className="receipt-charges">
        { !requestSummary && <div><dt>{ items.length === 1 ? 'Price' : 'Items subtotal' }</dt><dd data-wc-no-translate="true">{ money( charges.merchandisePaise ) }</dd></div> }
        { !consolidateGst && <div><dt>Supply GST (18%)</dt><dd data-wc-no-translate="true">+{ money( charges.supplyGstPaise ) }</dd></div> }
        <div><dt>{ !requestSummary && charges.discountLabel === 'Delight' ? 'Delight (0.5%)' : ( charges.discountLabel || 'Delight' ) }</dt><dd data-wc-no-translate="true">−{ money( charges.discountPaise ) }</dd></div>
        <div><dt>{ charges.deliveryLabel || 'Delivery' }</dt><dd data-wc-no-translate="true">{ charges.deliveryPaise > 0 ? `+${money( charges.deliveryPaise )}` : money( 0 ) }</dd></div>
        <div><dt>{ requestSummary ? 'Convenience fee' : 'Convenience fee (2.5%)' }</dt><dd data-wc-no-translate="true">+{ money( charges.convenienceFeePaise ) }</dd></div>
        { consolidateGst
          ? <div><dt>GST</dt><dd data-wc-no-translate="true">+{ money( charges.supplyGstPaise + charges.convenienceGstPaise ) }</dd></div>
          : <div><dt>GST on convenience fee (18%)</dt><dd data-wc-no-translate="true">+{ money( charges.convenienceGstPaise ) }</dd></div> }
        <div className="receipt-total"><dt>{ requestSummary ? ( paid ? 'Amount paid' : 'Total payable' ) : <>Final total<small>{ paid ? 'Amount paid' : 'Amount payable' }</small></> }</dt><dd data-wc-no-translate="true">{ money( charges.totalPaise ) }</dd></div>
      </dl> }

      <style jsx>{`
        .receipt{min-width:0;color:var(--public-text);font-family:var(--font-sans)}
        .receipt-items{list-style:none;margin:0 0 12px;padding:0;background:var(--public-lime-tint);border-radius:var(--public-card-radius)}
        .receipt-items li{display:flex;justify-content:space-between;gap:14px;padding:13px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));border-bottom:1px solid var(--public-hairline)}
        .receipt-items li:last-child{border-bottom:0}.receipt-items li>div{min-width:0}.receipt-items strong{font-size:var(--public-supporting-size);overflow-wrap:anywhere}.receipt-items small{display:block;margin-top:5px;font-size:max(12px,var(--public-phone-text-floor));color:var(--public-muted)}.receipt-items li>span{min-width:0;overflow-wrap:anywhere;text-align:end;font-variant-numeric:tabular-nums}
        .receipt-charges{margin:0}.receipt-charges>div{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:12px 4px;border-bottom:1px dashed var(--public-hairline);font-size:var(--public-supporting-size);line-height:1.5}.receipt-charges dt{min-width:0;overflow-wrap:anywhere}.receipt-charges dd{margin:0;min-width:0;overflow-wrap:anywhere;text-align:end;font-variant-numeric:tabular-nums;color:var(--public-heading)}
        .receipt-charges .receipt-total{align-items:center;margin-top:20px;padding:16px;border:0;border-radius:var(--public-card-radius);background:var(--public-brand-lime);color:var(--public-brand-green)}.receipt-total dt{font-size:var(--public-supporting-size);font-weight:var(--public-card-weight)}.receipt-total small{display:block;font-size:max(12px,var(--public-phone-text-floor));font-weight:500;margin-top:3px}.receipt-total dd{font-size:clamp(24px,3vw,34px);font-weight:var(--public-card-weight);letter-spacing:-.03em;color:var(--public-brand-green)}
        .receipt-note{margin:16px 0 0;padding:12px;border-radius:var(--public-control-radius);background:var(--public-lime-tint);font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-brand-green)}
        @media(max-width:380px){.receipt-charges>div{font-size:max(13px,var(--public-phone-text-floor));gap:10px}.receipt-charges .receipt-total{padding:12px}.receipt-total dt{font-size:max(14px,var(--public-phone-text-floor))}.receipt-total dd{font-size:24px}.receipt-items li{padding:10px;font-size:max(13px,var(--public-phone-text-floor));gap:8px}}
        @media(max-width:279px){.receipt-items li,.receipt-charges>div{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}.receipt-items li>span,.receipt-charges dd{text-align:start}.receipt-charges .receipt-total{padding:10px}}
      `}</style>
    </div>
  );
}
