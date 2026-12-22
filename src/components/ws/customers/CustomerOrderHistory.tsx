import React from 'react';
import { listOrdersResult, type Order } from '../../../api/client';
import { canonicalOrderPhone, matchingCustomerOrders } from '../../../lib/customerOrderHistory';

/** Read-only order history. Never query an unverified or blank customer phone. */
export default function CustomerOrderHistory({ phone, verified }: { phone: string; verified: boolean }) {
  const eligible = verified && !!canonicalOrderPhone(phone);
  const key = eligible ? canonicalOrderPhone(phone) : '';
  const [result, setResult] = React.useState<{ key: string; orders: Order[]; error: boolean } | null>(null);
  React.useEffect(() => {
    if (!key) return;
    let active = true;
    void listOrdersResult({ phone, limit: 50 }).then(response => {
      if (!active) return;
      setResult(response.ok
        ? { key, orders: matchingCustomerOrders(phone, response.data.orders || []), error: false }
        : { key, orders: [], error: true });
    }).catch(() => { if (active) setResult({ key, orders: [], error: true }); });
    return () => { active = false; };
  }, [key, phone]);
  const current = result?.key === key ? result : null;
  return <section aria-label="Customer order history" className="customer-orders">
    <h3>Order history</h3>
    {!eligible ? <p>Link a verified phone to view matching website and WhatsApp orders.</p>
      : !current ? <p role="status">Loading orders…</p>
      : current.error ? <p role="status">Order history could not be loaded.</p>
      : <>
        <p>Recent orders matched to the verified phone (up to 50).</p>
        {current.orders.length === 0 && <p>No matching orders returned.</p>}
        {current.orders.map(order => <article key={order.orderId}>
          <strong>{order.orderNumber || order.orderId}</strong>
          {order.orderNumber && <code>{order.orderId}</code>}
          {order.itemsSummary && <span>{order.itemsSummary}</span>}
          <span>{[order.channel, order.orderStatus || order.status, order.paymentStatus].filter(Boolean).join(' · ') || 'Status not available'}</span>
          {typeof order.totalAmount === 'number' && Number.isFinite(order.totalAmount)
            && <span>{order.currency || ''} {order.totalAmount.toLocaleString('en-IN')}</span>}
        </article>)}
      </>}
    <style jsx>{`
      .customer-orders{display:grid;gap:10px;min-width:0}.customer-orders h3,.customer-orders p{margin:0}
      article{display:grid;gap:6px;border:1px solid var(--border);border-radius:10px;padding:12px;min-width:0}
      article code,article span{overflow-wrap:anywhere;font-size:var(--text-sm)}
    `}</style>
  </section>;
}
