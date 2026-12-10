import React from 'react';
import Link from 'next/link';
import OrderServiceFrame from './OrderServiceFrame';
import { type Due } from './CustomerDues';
import { requestHref } from '../../lib/orderActionRoute';
import { dueCheckoutHref } from '../../lib/orderRequestSelection';
import { formatPaiseINR } from '../../lib/money';
import Button from '../ui/Button';

/** Multiple account dues require an explicit exact-invoice choice. Never bind
 * an unrelated invoice to the order whose menu opened this panel. */
export default function OrderDueChooser ( { dues, onClose, requestPage = false }: { dues: readonly Due[]; onClose: () => void; requestPage?: boolean } ): React.ReactElement {
  return <OrderServiceFrame title="Review &amp; Pay" heading="Choose invoice" description="Outstanding invoices for your account.">
    <div className="osf-fields">
      { dues.length === 0 && <p role="status">No outstanding invoices are available.</p> }
      { dues.map( due => {
        const href = requestPage ? requestHref( { action: 'review-pay', invoice: due.invoiceId } ) : dueCheckoutHref( due.invoiceId );
        return href && <div className="osf-linked" key={ due.invoiceId }>
          <strong data-wc-no-translate>{ due.invoiceNumber }</strong>
          <span data-wc-no-translate>{ formatPaiseINR( due.amountPaise, due.currency ) }</span>
          <Link className="osf-action" data-wc-action="secondary" href={ href }>Review &amp; Pay</Link>
        </div>;
      } ) }
      <Button variant="secondary" glyph={ false } className="osf-action" onClick={ onClose }>Cancel</Button>
    </div>
  </OrderServiceFrame>;
}
