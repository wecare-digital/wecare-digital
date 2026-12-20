import WorkspaceSearchField from '../../../components/ui/WorkspaceSearchField';
import React, { useState } from 'react';
import Link from 'next/link';
import Table from '../../ui/Table';
import ITEMS from '../../../content/cataloguePricing20261207.json';
import { formatPaiseINR } from '../../../lib/money';

/** Owner-approved price register. Actual payment always requires a fresh server quote. */
export default function FixedInvoiceItems (): React.ReactElement {
  const [ search, setSearch ] = useState( '' );
  const shown = ITEMS.filter( item => [item.name,item.sku,item.referenceSku||''].some(value=>value.toLowerCase().includes( search.trim().toLowerCase() )) );
  const money = ( paise: number ) => formatPaiseINR( paise, 'INR' );
  const hrefFor = (item: typeof ITEMS[number]) => `/ws/operations/payments?view=collect&tab=create&item=${item.fixedPresetId}`;
  return (
    <section className="fixed-items" aria-labelledby="fixed-items-title">
      <header><div><h2 id="fixed-items-title">Catalogue pricing <span>{ITEMS.length}</span></h2><p>Reviewed ₹49 Express register. Draft and retired products are not payable; live quotes control payments.</p></div>
        <WorkspaceSearchField label="Find an item" value={search} onChange={setSearch} />
      </header>
      <Table<typeof ITEMS[number]> ariaLabel="All fixed invoice prices, scroll horizontally for more columns" caption={`${shown.length} of ${ITEMS.length} catalogue entries · amounts in INR`} keyField="slug" data={shown} emptyMessage="No items match. Try another name." columns={[
        { key: 'name', header: 'Item', rowHeader: true },
        { key: 'sku', header: 'SKU', render: item => <span data-wc-no-translate="true">{item.sku}</span> },
        { key: 'basePaise', header: 'Base', render: item => <span data-wc-no-translate="true">{money(item.basePaise)}</span> },
        { key: 'supplyGstPaise', header: 'GST 18%', render: item => <span data-wc-no-translate="true">{money(item.supplyGstPaise)}</span> },
        { key: 'delightPaise', header: 'Delight −', render: item => <span data-wc-no-translate="true">{money(item.delightPaise)}</span> },
        { key: 'expressPaise', header: 'Express +', render: item => <span data-wc-no-translate="true">{money(item.expressPaise)}</span> },
        { key: 'convenienceFeePaise', header: 'Conv. +', render: item => <span data-wc-no-translate="true">{money(item.convenienceFeePaise)}</span> },
        { key: 'convenienceGstPaise', header: 'Fee GST +', render: item => <span data-wc-no-translate="true">{money(item.convenienceGstPaise)}</span> },
        { key: 'totalPayablePaise', header: 'Final', render: item => <span data-wc-no-translate="true"><strong>{money(item.totalPayablePaise)}</strong></span> },
        { key: 'action', header: 'Action', render: item => item.status==='free' ? <span>Free · no invoice</span> : item.status==='draft' ? <span>Draft · not payable</span> : item.status==='retired' ? <span>Retired · not payable</span> : item.fixedPresetId ? <Link href={hrefFor(item)} aria-label={`Use ${item.name}`}>Use item</Link> : <span>Not payable</span> },
      ]} />
      <style jsx>{`
        .fixed-items{min-width:0}.fixed-items header{display:flex;align-items:end;justify-content:space-between;gap:24px;margin-bottom:20px}.fixed-items h2{font-size:24px;margin:0 0 8px}.fixed-items h2 span{font-size:14px;padding:4px 8px;background:var(--lime);border-radius:8px}.fixed-items p{font-size:13px;line-height:1.6;color:var(--text-muted);max-width:650px}.fixed-items label{display:grid;gap:6px;font-size:12px}.fixed-items input{min-height:44px;border:1px solid var(--border);border-radius:8px;padding:10px;font:inherit;background:var(--surface);color:var(--text-primary)}.fixed-table{max-width:100%;overflow-x:auto;border:1px solid var(--border);border-radius:12px}.fixed-table:focus-visible{outline:3px solid var(--accent)}.fixed-items :global(table){width:100%;border-collapse:collapse;font-size:12px}.fixed-items :global(caption){text-align:left;padding:12px;color:var(--text-muted)}.fixed-items :global(th),.fixed-items :global(td){text-align:right;white-space:nowrap}.fixed-items :global(th:first-child),.fixed-items :global(td:first-child){text-align:left;min-width:170px;white-space:normal}.fixed-items :global(thead){background:var(--bg-secondary)}.fixed-items :global(td a){display:inline-flex;align-items:center;min-height:40px;padding:6px 10px;border:1px solid var(--border);border-radius:8px;color:var(--text-primary);text-decoration:none}.fixed-items :global(td a:hover){background:var(--lime)}@media(max-width:700px){.fixed-items header{display:grid;gap:12px}.fixed-items label{max-width:100%}}
      `}</style>
    </section>
  );
}
