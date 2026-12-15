import React, {useState} from 'react';
import Table from '../ui/Table';
import Pagination from '../ui/Pagination';
import ActionDisclosure from '../ui/ActionDisclosure';
import EmptyState from '../ui/EmptyState';
import DataLoading from '../ui/DataLoading';
import StatusBadge from '../ui/StatusBadge';

export interface PublishedField {label:string;value:string}
export interface PublishedRecord {id:string;title:string;summary?:string;fields:PublishedField[];provenance:PublishedField[]}
export type PublishedResults =
  | {state:'unpublished'}
  | {state:'loading'}
  | {state:'empty'}
  | {state:'error';message:string}
  | {state:'unavailable';message:string}
  | {state:'partial';message:string;records:PublishedRecord[]}
  | {state:'stale';message:string;records:PublishedRecord[]}
  | {state:'ready';records:PublishedRecord[]};

/** Present authorized public values only. No provider requests or external actions. */
export default function PublicDataResults(props:{data:PublishedResults;title:string}) {
  return <div data-public-task-frame={props.data.state==='loading'?'checking':'idle'} data-public-task-frame-inset="inside" data-public-task-frame-spacing="roomy">
    <PublicDataContent {...props}/>
  </div>;
}
function PublicDataContent({data,title}:{data:PublishedResults;title:string}) {
  const [page,setPage]=useState(1);
  if(data.state==='unpublished') return <EmptyState icon="search" compact announce={false} title="No published data yet" description="The result layout is ready. Information will appear here after an approved data source is connected and validated." />;
  if(data.state==='loading') return <DataLoading label="Loading published results…" panel />;
  if(data.state==='error'||data.state==='unavailable') return <EmptyState compact tone="error" title="Results unavailable" description={data.message} />;
  if(data.state==='empty') return <EmptyState compact icon="search" title="No matching results" description="Try a different search or topic." />;
  // A partial/stale response with zero rows cannot establish an empty dataset.
  const incomplete=data.state==='partial'||data.state==='stale';
  if(!data.records.length) return incomplete
    ? <EmptyState compact title={data.state==='partial'?'Incomplete results':'Last published results unavailable'} description={data.message}/>
    : <EmptyState compact icon="search" title="No matching results" description="Try a different search or topic." />;
  const pages=Math.max(1,Math.ceil(data.records.length/10));
  const current=Math.min(page,pages);
  return <section aria-label={title+' results'} data-public-data-results="" data-result-state={data.state}>
    {incomplete&&<div role="status" className="pdr-coverage"><StatusBadge tone="pending">{data.state==='partial'?'Partial results':'Stale results'}</StatusBadge><p>{data.message}</p></div>}
    <p className="pdr-count">{data.records.length} {data.records.length===1?'record':'records'}{incomplete?' shown':''}</p>
    <ul className="pdr-list">{data.records.slice((current-1)*10,current*10).map(record=><li key={record.id}>
      <h3>{record.title}</h3>
      {record.summary&&<p>{record.summary}</p>}
      <FieldTable label={record.title+' details'} fields={record.fields}/>
      <ActionDisclosure summary="Source information" size="sm">
        {record.provenance.length?<FieldTable label="Data provenance" fields={record.provenance}/>:<p>Source information is unavailable.</p>}
      </ActionDisclosure>
    </li>)}</ul>
    {pages>1&&<Pagination currentPage={current} totalPages={pages} onPageChange={setPage} ariaLabel="Published result pages"/>}
    <style jsx>{`
      .pdr-count{font-size:var(--public-supporting-size);color:var(--public-muted)}
      .pdr-coverage{padding:var(--space-3);border:1px solid var(--public-hairline);border-radius:var(--public-outlined-radius);background:var(--public-status-neutral-surface)}
      .pdr-coverage p{margin:var(--space-2) 0 0;font-size:var(--public-supporting-size)}
      .pdr-list{list-style:none;padding:0;margin:0;display:grid;gap:var(--space-3)}
      .pdr-list li{min-width:0;padding:var(--public-card-padding);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius)}
      h3{margin:0 0 var(--space-2);font-size:var(--public-feature-heading-size);color:var(--public-heading);overflow-wrap:anywhere}
      p{overflow-wrap:anywhere}
    `}</style>
  </section>;
}
function FieldTable({label,fields}:{label:string;fields:PublishedField[]}) {
  return <Table appearance="public" ariaLabel={label} hideHeader keyField="label" data={fields} columns={[
    {key:'label',header:'Field',rowHeader:true,render:field=>field.label},
    {key:'value',header:'Value',render:field=>field.value},
  ]}/>;
}
