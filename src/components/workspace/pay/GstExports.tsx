import React from 'react';
import Button from '../../ui/Button';
import Select from '../../ui/Select';
import Checkbox from '../../ui/Checkbox';
import { authFetch } from '../../../api/core';
import { API_BASE } from '../../../config/constants';
import { formatMoneyMajor } from '../../../lib/formatting';

type Draft = {
  payload: { gstin: string; fp: string; b2cs?: unknown[]; doc_issue?: unknown };
  summary: { invoiceCount: number; includedInvoiceCount: number; documentCount: number; cancelledCount: number; taxableValue: number; recordedGst: number; exportedGst: number };
  warnings: { code: string; invoiceNumber: string; message: string }[];
  fingerprint: string; filingReady: false; exportId?: string;
};

function currentQuarter() {
  const date = new Date(Date.now() + 19800000);
  return String(Math.ceil((date.getUTCMonth() + 1) / 3) * 3).padStart(2, '0') + date.getUTCFullYear();
}
const formatMoney = (value: number) => formatMoneyMajor(value, 'INR');

export default function GstExports() {
  const [period, setPeriod] = React.useState(currentQuarter);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [acknowledged, setAcknowledged] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const inFlight = React.useRef(false);
  const year = Number(currentQuarter().slice(2));
  const options = Array.from({length: 4}, (_, i) => year - i).flatMap(y => [
    {value: '03' + y, label: 'Jan–Mar ' + y}, {value: '06' + y, label: 'Apr–Jun ' + y},
    {value: '09' + y, label: 'Jul–Sep ' + y}, {value: '12' + y, label: 'Oct–Dec ' + y},
  ]).filter(o => Number(o.value.slice(2)) * 100 + Number(o.value.slice(0, 2)) <= year * 100 + Number(currentQuarter().slice(0, 2)));
  async function run(action: 'preview' | 'export') {
    if (inFlight.current || (action === 'export' && (!draft || !acknowledged))) return;
    inFlight.current = true;
    setBusy(true); setNotice('');
    if (action === 'preview') { setDraft(null); setAcknowledged(false); }
    try {
      const response = await authFetch(API_BASE + '/gst/exports', {
        method: 'POST', cache: 'no-store', body: JSON.stringify({
          action, period, ...(action === 'export' ? {fingerprint: draft?.fingerprint, acknowledgeDraft: true} : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) { setDraft(null); setAcknowledged(false); }
        throw new Error(typeof data.error === 'string' ? data.error : 'GST export unavailable.');
      }
      if (!data.payload || data.filingReady !== false || !Array.isArray(data.warnings)) throw new Error('Unexpected GST response.');
      setDraft(data as Draft);
      if (action === 'export') {
        if (!data.exportId) throw new Error('Export audit record was not returned.');
        const url = URL.createObjectURL(new Blob([JSON.stringify(data.payload, null, 2) + '\n'], {type: 'application/json'}));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'GSTR1_' + data.payload.gstin + '_' + period + '_DRAFT.json';
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setNotice('Draft downloaded. Audit ID: ' + data.exportId);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'GST export unavailable.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <section className="gst-exports" aria-labelledby="gst-title">
    <header><h2 id="gst-title">GST exports</h2><p>Quarterly GSTR-1 draft: B2C Others and documents issued. No automatic filing or invoice changes.</p></header>
    <Select label="Return quarter" options={options} value={period} disabled={busy}
      onChange={value => {setPeriod(value); setDraft(null); setAcknowledged(false); setNotice('');}} />
    <Button variant="primary" icon="refresh" loading={busy} disabled={busy} onClick={() => void run('preview')}>Review GST draft</Button>
    {notice && <p role="status">{notice}</p>}
    {draft && <>
      <dl className="gst-metrics">
        <div><dt>Numbered invoices</dt><dd>{draft.summary.invoiceCount}</dd></div>
        <div><dt>Table 13 documents</dt><dd>{draft.summary.documentCount} ({draft.summary.cancelledCount} cancelled)</dd></div>
        <div><dt>B2C taxable value</dt><dd>{formatMoney(draft.summary.taxableValue)}</dd></div>
        <div><dt>Recorded GST (included)</dt><dd>{formatMoney(draft.summary.recordedGst)}</dd></div>
        <div><dt>Exported GST</dt><dd>{formatMoney(draft.summary.exportedGst)}</dd></div>
      </dl>
      <h3>Review required</h3>
      <ul>{draft.warnings.map((warning, index) => <li key={warning.code + '-' + index}>
        {warning.invoiceNumber && <strong>{warning.invoiceNumber}: </strong>}{warning.message}
      </li>)}</ul>
      <p>HSN/SAC, B2B, credit/debit notes, exempt supplies and other return sections are not generated. Do not file this partial draft as a complete return.</p>
      <label className="gst-ack"><Checkbox checked={acknowledged} disabled={busy}
        onChange={event => setAcknowledged(event.target.checked)} /> I understand this is a partial draft and will reconcile the full return before filing.</label>
      <Button icon="download" loading={busy} disabled={busy || !acknowledged || (!draft.payload.b2cs && !draft.payload.doc_issue)}
        onClick={() => void run('export')}>Download GSTR-1 draft JSON</Button>
    </>}
    <style jsx>{'.gst-exports{display:grid;gap:16px;max-width:920px;min-width:0}.gst-exports h2,.gst-exports h3{margin:0}.gst-exports p,.gst-exports li,.gst-exports dt{font-size:13px;line-height:1.6;color:var(--text-muted)}.gst-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:0}.gst-metrics div{padding:14px;border:1px solid var(--border);border-radius:10px}.gst-metrics dd{margin:5px 0 0;font-weight:700}.gst-ack{display:flex;align-items:flex-start;gap:10px;font-size:13px;line-height:1.6}.gst-exports ul{margin:0;padding-left:22px}.gst-exports li{margin:5px 0}'}</style>
  </section>;
}
