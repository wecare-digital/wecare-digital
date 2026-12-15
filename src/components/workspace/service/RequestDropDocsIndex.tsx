import React from 'react';
import Link from 'next/link';
import * as api from '../../../api/client';
import Button from '../../ui/Button';
import Table from '../../ui/Table';
import { isOrderNumber } from '../../../lib/paymentVocabulary';

/** Read-only metadata directory. Review, download and payment remain in the
 * existing protected order-specific operations; this never uses raw S3 keys.
 */
export default function RequestDropDocsIndex({requestPath}: {requestPath?: '/workspace/request' | '/ws/request'} = {}) {
  const [channel, setChannel] = React.useState<api.RequestDropDocsChannel>('website');
  const [cursor, setCursor] = React.useState<string | undefined>();
  const [revision, refresh] = React.useState(0);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [page, setPage] = React.useState<api.RequestDropDocsIndexPage | null>(null);
  React.useEffect(() => {
    let live = true;
    setPage(null); setState('loading');
    void (async () => {
      try {
        const answer = await api.listRequestDropDocsIndex(channel, cursor);
        if (!live) return;
        if (!answer.ok || answer.data.contract !== api.REQUEST_DROP_DOCS_INDEX_CONTRACT
            || answer.data.channel !== channel || !Array.isArray(answer.data.documents)
            || answer.data.documents.length > 25
            || !Number.isSafeInteger(answer.data.unavailableCount) || answer.data.unavailableCount < 0
            || !(answer.data.nextCursor === null || (typeof answer.data.nextCursor === 'string'
                && /^[A-Za-z0-9_-]{1,128}$/.test(answer.data.nextCursor) && answer.data.nextCursor !== cursor))
            || answer.data.documents.some(row => !row || typeof row.documentId !== 'string'
                || !isOrderNumber(row.orderNumber) || typeof row.name !== 'string'
                || typeof row.status !== 'string' || typeof row.requestReference !== 'string'
                || typeof row.paymentReference !== 'string' || typeof row.contentType !== 'string'
                || !Number.isSafeInteger(row.createdAt) || row.createdAt < 0 || row.createdAt > 253402300799)) {
          setState('error'); return;
        }
        setPage(answer.data); setState('ready');
      } catch { if (live) setState('error'); }
    })();
    return () => { live = false; };
  }, [channel, cursor, revision]);
  const switchTo = (next: api.RequestDropDocsChannel) => {
    if (next === channel) return;
    setPage(null); setState('loading'); setCursor(undefined); setChannel(next);
  };
  const go = (next?: string) => { setPage(null); setState('loading'); setCursor(next); };
  return <section className="request-dd-index" data-public-task-frame={state === 'loading'?'checking':'idle'} data-public-task-frame-spacing="roomy" aria-label="Cross-order Drop Docs register">
    <h2>Customer files across orders</h2>
    <p>Browse recorded paid customer uploads by channel. This register lists metadata only. Use the existing order-specific review below to verify and access a file. The index is paginated, not date-sorted.</p>
    <nav aria-label="Upload channel">
      <Button variant={channel === 'website' ? 'primary' : 'secondary'} aria-pressed={channel === 'website'} onClick={() => switchTo('website')}>Website</Button>
      <Button variant={channel === 'whatsapp' ? 'primary' : 'secondary'} aria-pressed={channel === 'whatsapp'} onClick={() => switchTo('whatsapp')}>WhatsApp</Button>
      <Button variant="secondary" onClick={() => refresh(n => n + 1)} disabled={state === 'loading'}>Refresh</Button>
    </nav>
    {state === 'loading' && <p role="status">Checking document register…</p>}
    {state === 'error' && <div role="alert">Cross-order document register unavailable. The order-specific tools below remain available. <Button variant="secondary" onClick={() => refresh(n => n + 1)}>Try again</Button>{cursor && <Button variant="secondary" onClick={() => go()}>First page</Button>}</div>}
    {state === 'ready' && page && <>
      {page.unavailableCount > 0 && <p role="alert">{page.unavailableCount} candidate record(s) could not be linked safely and are omitted from this page.</p>}
      {page.documents.length > 0 && <Table ariaLabel="Customer files across orders table" keyField="documentId" data={page.documents}
        caption={`${channel === 'website' ? 'Website' : 'WhatsApp'} · ${page.documents.length} records on this page`}
        columns={[
          { key: 'name', header: 'Document', rowHeader: true, render: row => <>{row.name}<small>{row.contentType}</small></> },
          { key: 'orderNumber', header: 'Order', render: row => <Link href={requestPath ? {pathname:requestPath,query:{order:row.orderNumber}} : {pathname:'/workspace/commerce',query:{view:'orders',search:row.orderNumber}}}>{row.orderNumber}</Link> },
          { key: 'requestReference', header: 'Request', render: row => row.requestReference || 'Not recorded' },
          { key: 'paymentReference', header: 'Payment reference', render: row => row.paymentReference || 'Not recorded' },
          { key: 'createdAt', header: 'Uploaded', render: row => row.createdAt ? new Date(row.createdAt * 1000).toLocaleString('en-IN') : 'Not recorded' },
          { key: 'status', header: 'Review status' },
        ]} />}
      {!page.documents.length && <p role="status">No linked files on this page.{page.nextCursor ? ' More index records are available.' : ''}</p>}
      <nav aria-label="Document register pages">
        {cursor && <Button variant="secondary" onClick={() => go()}>First page</Button>}
        {page.nextCursor && <Button variant="secondary" onClick={() => go(page.nextCursor || undefined)}>Next page</Button>}
      </nav>
    </>}
    <style jsx>{`
      .request-dd-index{min-width:0;display:grid;gap:var(--space-4);background:var(--surface)}
      .request-dd-index h2,.request-dd-index p{margin:0}
      .request-dd-index nav{display:flex;flex-wrap:wrap;gap:8px}
      small{display:block;color:var(--text-muted);margin-top:4px}
    `}</style>
  </section>;
}
