/**
 * Customer Drop Docs operations (paid F003). Customer uploads originate from
 * WhatsApp's owner-bound Flow; staff NEVER upload a file from this surface.
 * Vault's SecureFiles workspace is the staff upload/publish path.
 *
 * Everything here is read-only except deliberate staff document-review actions.
 * Payment quotes, approved template names/IDs and media come from the canonical
 * /ecommerce/service-prices projection, not browser constants.
 */
import React from 'react';
import * as api from '../../../api/client';
import type { ApiFailure, Document as ServiceDocument } from '../../../api/client';
import { openExternal } from '../../../lib/capacitor';
import { fetchServicePrices, rupeesFromPaise, type ServicePrice } from '../../../lib/servicePricing';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import ServiceDataState from '../../../components/service/ServiceDataState';
import PaymentTemplateMedia from '../pay/PaymentTemplateMedia';
import WebsiteDropDocsOrders from './WebsiteDropDocsOrders';
import RequestDropDocsIndex from './RequestDropDocsIndex';
import Button from '../../ui/Button';

function maskedPhone(value?: string): string {
  const digits = (value || '').replace(/\D/g, '');
  return digits ? '••••' + digits.slice(-4) : 'Not recorded';
}

function money(paise?: number): string {
  return typeof paise === 'number' && Number.isSafeInteger(paise) && paise >= 0
    ? '₹' + rupeesFromPaise(paise) : 'Unavailable';
}

function when(ts?: number): string {
  if (!ts) return 'Not recorded';
  return new Date(ts < 1e12 ? ts * 1000 : ts).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export default function CustomerDropDocs() {
  const { toast, feedback } = useInlineNotice();
  const [rows, setRows] = React.useState<ServiceDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [failure, setFailure] = React.useState<ApiFailure | null>(null);
  const [price, setPrice] = React.useState<ServicePrice | null>(null);
  const [priceLoading, setPriceLoading] = React.useState(true);
  const [saving, setSaving] = React.useState('');

  const refresh = React.useCallback(async () => {
    setLoading(true);
    const { data, failures } = await api.collectApiFailures(
      () => api.listDocuments({ source: 'flow' }),
    );
    const documents = data.documents || [];
    // Never mix manual Vault uploads or unrelated Flows into paid F003.
    const paidF003 = documents.filter(doc =>
      doc.source === 'flow' && !!doc.dropDocsRequestId
      && !!doc.dropDocsPaymentAttemptId,
    );
    setRows(paidF003);
    setFailure(documents.length === 0 && failures.length ? failures[0] : null);
    setLoading(false);
  }, []);

  React.useEffect(() => { void refresh(); }, [refresh]);
  React.useEffect(() => {
    let active = true;
    void fetchServicePrices().then(prices => {
      if (active) { setPrice(prices['drop-docs'] || null); setPriceLoading(false); }
    }).catch(() => { if (active) { setPrice(null); setPriceLoading(false); } });
    return () => { active = false; };
  }, []);

  const review = async (doc: ServiceDocument, status: string) => {
    if (saving) return;
    setSaving(doc.documentId);
    try {
      const ok = await api.updateDocument(doc.documentId, { status });
      if (!ok) { toast.error('Could not update the document review status'); return; }
      toast.success('Document review status updated');
      await refresh();
    } finally { setSaving(''); }
  };

  const download = async (doc: ServiceDocument) => {
    const url = await api.getDocumentDownloadUrl(doc.documentId);
    if (url) void openExternal(url);
    else toast.error('Private document download unavailable');
  };

  const live = price?.available === true;
  const breakdown = live ? price.breakdown : undefined;
  const templates = live ? price.templates : undefined;
  const ids = templates?.templateIds;
  const journey = [
    { label: 'Review & Pay', template: templates?.nativePay, id: ids?.nativePay,
      gate: 'Customer authorizes one server-priced payment' },
    { label: 'Order status: processing → completed', template: templates?.orderStatus, id: ids?.orderStatus,
      gate: 'Provider-verified capture; two distinct status sends' },
    { label: 'GST invoice image + Leave Review', template: templates?.receipt, id: ids?.receipt,
      gate: 'One paid invoice; captured payment and stored image' },
    { label: 'Customer uploads documents (F003)', template: templates?.delivery, id: ids?.delivery,
      gate: 'Only after invoice-send gate; owner-bound paid Flow session' },
  ];

  return (
    <section className="cdd">
      { feedback }
      <header className="cdd-head">
        <div>
          <p className="cdd-eyebrow">Service / Drop Docs / Customer uploads</p>
          <h1>Drop Docs</h1>
          <p>Staff review paid website and WhatsApp Drop Docs uploads here. <strong>Staff file uploads and publication belong in Vault.</strong></p>
        </div>
        <Button variant="secondary" size="sm" icon="refresh" onClick={() => { void refresh(); }} disabled={loading}>Refresh submissions</Button>
      </header>

      <section className="cdd-panel" aria-label="Live Drop Docs price and payable amount">
        <h2>Live customer amount</h2>
        <div className="cdd-prices">
          <div><small>Catalog price (one service)</small><strong>{priceLoading ? 'Loading…' : live ? money(price.paise) : 'Unavailable'}</strong></div>
          <div><small>Estimated total payable</small><strong>{priceLoading ? 'Loading…' : breakdown ? money(breakdown.totalPayablePaise) : 'At checkout'}</strong></div>
        </div>
        {breakdown && (
          <dl className="cdd-breakdown">
            <div><dt>GST on service</dt><dd>{money(breakdown.supplyGstPaise)}</dd></div>
            <div><dt>Delight discount</dt><dd>−{money(breakdown.delightPaise)}</dd></div>
            <div><dt>Express</dt><dd>{money(breakdown.expressPaise)}</dd></div>
            <div><dt>Convenience fee</dt><dd>{money(breakdown.convenienceFeePaise)}</dd></div>
            <div><dt>GST on fee</dt><dd>{money(breakdown.convenienceGstPaise)}</dd></div>
          </dl>
        )}
        <p>Read-only ProductsTable quote. The checkout independently verifies the exact amount in paise; no payment can start from this screen.</p>
      </section>

      <section className="cdd-panel" aria-label="WhatsApp customer templates, IDs and timing">
        <h2>Payment, invoice and customer-upload sequence</h2>
        <ol className="cdd-journey">
          {journey.map(step => (
            <li key={step.label}>
              <strong>{step.label}</strong>
              <span>{step.template || 'Server template unavailable'} · Registered Meta ID: {step.id || 'Not available'}</span>
              <small>{step.gate}</small>
            </li>
          ))}
        </ol>
        <p><strong>Timing:</strong> Transitions are triggered by verified payment and invoice state, not a promised number of seconds. Provider acceptance, delivery and read are different events; any message spacing cannot guarantee handset order.</p>
        <p>Registered template IDs are read-only audit metadata; a listed ID does not prove current Meta approval or that its Flow button points to a working published Flow.</p>
        <PaymentTemplateMedia serviceLabel="Drop Docs" templates={templates} />
      </section>

      <RequestDropDocsIndex />
      <WebsiteDropDocsOrders />
      <section className="cdd-panel" aria-label="Customer-submitted Drop Docs files">
        <div className="cdd-rowhead">
          <div><h2>WhatsApp-submitted files</h2>
            <p>Only F003 document records linked to a paid request, payment attempt and customer are shown. Manual Vault uploads are excluded.</p>
          </div>
          <span>{loading ? 'Loading…' : String(rows.length) + ' document(s)'}</span>
        </div>
        <ServiceDataState loading={loading} failure={failure}
          empty={rows.length === 0} emptyLabel="No paid customer Drop Docs uploads found" onRetry={refresh}>
          <div className="cdd-table-scroll" role="region" aria-label="WhatsApp Drop Docs table" tabIndex={0}>
            <table className="cdd-table">
              <caption>Paid WhatsApp customer uploads returned by the current document list.</caption>
              <thead><tr><th scope="col">Document</th><th scope="col">Order / request</th><th scope="col">Customer</th><th scope="col">Uploaded</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
              <tbody>{rows.map(doc => (
                <tr key={doc.documentId}>
                  <th scope="row">{doc.fileName || doc.documentRef || 'Customer document'}{doc.notes && <small>{doc.notes}</small>}</th>
                  <td>{doc.orderNumber || 'Order linked to request'}<small>{doc.dropDocsRequestId}</small></td>
                  <td>{doc.customerName || 'Customer'}<small>{maskedPhone(doc.customerPhone)}</small></td>
                  <td>{when(doc.createdAt)}</td><td>{doc.status || 'unknown'}</td>
                  <td><div className="cdd-record-actions">
                    <Button variant="secondary" size="sm" icon="download" onClick={() => { void download(doc); }}>Download for review</Button>
                    {!doc.archivedAt && doc.status !== 'approved' && <Button variant="secondary" size="sm" disabled={!!saving} onClick={() => { void review(doc, 'approved'); }}>Approve</Button>}
                    {!doc.archivedAt && doc.status !== 'rejected' && <Button variant="secondary" size="sm" disabled={!!saving} onClick={() => { void review(doc, 'rejected'); }}>Reject</Button>}
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </ServiceDataState>
      </section>
      <style jsx>{`
        .cdd{max-width:1150px;display:grid;gap:18px;color:var(--text)}
        .cdd-head{display:flex;align-items:start;justify-content:space-between;gap:18px}
        .cdd-head h1{font-size:32px;margin:3px 0 9px}
        .cdd-head p{line-height:1.55;max-width:760px;color:var(--text-muted)}
        .cdd-eyebrow{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em}
        .cdd-panel{border:1px solid var(--border);border-radius:13px;padding:18px;background:var(--surface)}
        .cdd-panel h2{font-size:19px;margin:0 0 14px}
        .cdd-panel p{color:var(--text-muted);line-height:1.5;margin:12px 0}
        .cdd-prices{display:flex;flex-wrap:wrap;gap:25px}
        .cdd-prices div{display:grid;gap:4px}
        .cdd-prices small,.cdd-journey small{color:var(--text-muted)}
        .cdd-prices strong{font-size:25px}
        .cdd-breakdown{display:flex;flex-wrap:wrap;gap:8px 22px;margin:14px 0}
        .cdd-breakdown div{display:flex;gap:8px}
        .cdd-breakdown dt{color:var(--text-muted)}
        .cdd-breakdown dd{margin:0;font-weight:700}
        .cdd-journey{display:grid;gap:9px;padding-left:22px}
        .cdd-journey li{padding:10px 12px;background:var(--bg-secondary);border-radius:9px}
        .cdd-journey li strong,.cdd-journey li span,.cdd-journey li small{display:block;line-height:1.55}
        .cdd-journey li span{overflow-wrap:anywhere;font-size:13px}
        .cdd-rowhead{display:flex;align-items:start;justify-content:space-between;gap:12px}
        .cdd-rowhead h2{margin-bottom:2px}
        .cdd-table-scroll{max-width:100%;overflow-x:auto}
        .cdd-table{width:100%;border-collapse:collapse;text-align:start}
        .cdd-table caption{text-align:start;color:var(--text-muted);padding:8px 0}
        .cdd-table th,.cdd-table td{padding:12px;vertical-align:top;border-bottom:1px solid var(--border);overflow-wrap:anywhere;text-align:start}
        .cdd-table small{display:block;color:var(--text-muted);margin-top:4px}
        .cdd-table-scroll:focus-visible{outline:2px solid currentColor;outline-offset:2px}
        .cdd-record-actions{display:flex;align-items:start;flex-wrap:wrap;gap:7px}
        @media(max-width:700px){.cdd-head{flex-direction:column}.cdd-record-actions{width:100%}}
      `}</style>
    </section>
  );
}
