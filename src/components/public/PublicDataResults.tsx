import DataCoverageNotice from '../ui/DataCoverageNotice';
import {loadedPageWindow, recordSurfaceStyle} from '../../lib/recordPresentation';
import {dataStateCopy, resolveDataState} from '../../lib/dataState';
import React, {useState} from 'react';
import Table from '../ui/Table';
import Pagination from '../ui/Pagination';
import ActionDisclosure from '../ui/ActionDisclosure';
import EmptyState from '../ui/EmptyState';
import DataLoading from '../ui/DataLoading';

export interface PublishedField {label:string;value:string}
export interface PublishedRecord {id:string;title:string;summary?:string;fields:PublishedField[];provenance:PublishedField[]}
export type PublishedResults =
  | {state:'unpublished'}
  | {state:'loading'}
  | {state:'empty'}
  | {state:'error';message:string}
  | {state:'unavailable';message:string}
  | {state:'access-restricted';message?:string}
  | {state:'partial';message:string;records:PublishedRecord[]}
  | {state:'stale';message:string;records:PublishedRecord[]}
  | {state:'ready';records:PublishedRecord[]};

/** Present authorized public values only. No provider requests or external actions. */
export default function PublicDataResults(props:{data:PublishedResults;title:string}) {
  return <PublicDataContent {...props}/>;
}
function PublicDataContent({data,title}:{data:PublishedResults;title:string}) {
  const [position,setPosition]=useState<{scope:string;page:number}>({scope:'',page:1});
  if(data.state==='unpublished') return <EmptyState icon="search" compact announce={false} title="No published data yet" description="The result layout is ready. Information will appear here after an approved data source is connected and validated." />;
  if(data.state==='loading') return <DataLoading label="Loading published results…" panel />;
  if(data.state==='access-restricted') return <div data-public-data-results="" data-result-state="access-restricted"><EmptyState compact tone="error" title={dataStateCopy('access-restricted').title} description={data.message||dataStateCopy('access-restricted').description} /></div>;
  if(data.state==='error'||data.state==='unavailable') return <div data-public-data-results="" data-result-state="unavailable"><EmptyState compact tone="error" title="Results unavailable" description={data.message} /></div>;
  if(data.state==='empty') return <div data-public-data-results="" data-result-state="empty"><EmptyState compact icon="search" title="No matching results" description="Try a different search or topic." /></div>;
  // A partial/stale response with zero rows cannot establish an empty dataset.
  const incomplete=data.state==='partial'||data.state==='stale';
  const resolved=resolveDataState({rowCount:data.records.length,coverage:data.state==='partial'?'partial':'complete',stale:data.state==='stale'});
  if(resolved==='unavailable') return <div data-public-data-results="" data-result-state="unavailable"><EmptyState compact title={data.state==='partial'?'Incomplete results':'Last published results unavailable'} description={'message' in data?data.message:''}/></div>;
  const scope=JSON.stringify([title,...data.records.map(record=>record.id)]);
  const {pages,page:current,first,last}=loadedPageWindow(data.records.length,10,position.scope===scope?position.page:1);
  return <section aria-label={title+' results'} data-public-data-results="" data-result-state={data.state}>
    {incomplete&&<DataCoverageNotice label={data.state==='partial'?'Partial results':'Stale results'} message={'message' in data?data.message:''}/> }
    <p className="pdr-count" role="status">{pages>1
      ? `Showing ${first}–${last} of ${data.records.length} loaded records`
      : `${data.records.length} ${data.records.length===1?'record':'records'}${incomplete?' shown':''}`}</p>
    <ul className="pdr-list">{data.records.slice((current-1)*10,current*10).map(record=><li key={record.id} data-record-surface="record" style={recordSurfaceStyle("record")}>
      <h3>{record.title}</h3>
      {record.summary&&<p>{record.summary}</p>}
      <FieldTable label={record.title+' details'} fields={record.fields}/>
      {record.provenance.length ? <>
        <dl className="pdr-source" aria-label="Source and coverage">
          {record.provenance.filter((field,index)=>index===0||/^(reporting year|reference year|data status|coverage|last updated|published|reporting period)$/i.test(field.label)).map((field,index)=><div key={index}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}
        </dl>
        <ActionDisclosure summary="Source information" size="sm">
          <FieldTable label="Data provenance" fields={record.provenance}/>
        </ActionDisclosure>
      </> : <p className="pdr-source">Source information is unavailable.</p>}
    </li>)}</ul>
    {pages>1&&<Pagination currentPage={current} totalPages={pages} onPageChange={page=>setPosition({scope,page})} ariaLabel="Published result pages"/>}
    <style jsx>{`
      .pdr-count,.pdr-source{font-size:var(--public-supporting-size);color:var(--public-muted)}
      .pdr-source{display:grid;gap:var(--space-2);margin:var(--space-3) 0;overflow-wrap:anywhere}
      .pdr-source div{display:grid;gap:var(--space-1)}
      .pdr-source dt{font-weight:600}
      .pdr-source dd{margin:0}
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
