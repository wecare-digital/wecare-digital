import React, { useState } from 'react';
import Select from '../ui/Select';
import Tabs from '../ui/Tabs';
import Table from '../ui/Table';
import ActionLink from '../ui/ActionLink';
import ActionDisclosure from '../ui/ActionDisclosure';
import EmptyState from '../ui/EmptyState';
import PublicDataResults, { type PublishedRecord } from './PublicDataResults';
import { BHARAT_STATES, BHARAT_POPULATION_YEAR, BHARAT_NATIONAL_POPULATION, type BharatState } from '../../lib/bharatGeography';

const sections = [
  {id:'overview',label:'Overview',fields:['State identity','Population','Administrative type']},
  {id:'population',label:'Population',fields:['Census year','Population','Households','Age groups','Literacy','Rural and urban counts']},
  {id:'administration',label:'Administration',fields:['Districts','Subdivisions','Subdistricts','Blocks','Villages','Municipal bodies','Panchayats','Wards']},
  {id:'representatives',label:'Representatives',fields:['State leadership','MPs','MLAs','MLCs (where applicable)','Councillors','Panchayat members']},
  {id:'officers',label:'Officers',fields:['Chief secretary','Department secretaries','Directorates','District magistrates or collectors','SDOs / SDMs','BDOs','Police officers','Municipal officers','Panchayat officials']},
  {id:'offices',label:'Offices',fields:['Secretariat','Departments','Directorates','District offices','Local government offices','Public authorities','Official contact channels']},
  {id:'schemes',label:'Schemes',fields:['State schemes','Applicable Union schemes','Benefits','Eligibility','Requirements']},
  {id:'economy',label:'Economy',fields:['GSDP','Income','Employment','Industries','State budget']},
  {id:'development',label:'Development',fields:['Public projects','Development funds','Expenditure','Progress']},
  {id:'facilities',label:'Facilities',fields:['Schools','Health facilities','Police and fire services','Utilities','Transport']},
  {id:'culture',label:'Culture',fields:['Languages','Heritage','Tourism','District Product (ODOP and GI products)']},
  {id:'environment',label:'Environment',fields:['Land use','Forests','Rivers','Climate']},
] as const;
const format = (n:number)=>new Intl.NumberFormat('en-IN').format(n);
const options = BHARAT_STATES.map(s=>({value:s.id,label:s.name+(s.aliases.includes('Kerala')?' (Kerala)':'')}));
const related = [{id:'economy',name:'Economy'},{id:'statistics',name:'Statistics'},{id:'yojana',name:'Yojana'},{id:'jan-suvidha',name:'Jan Suvidha'},{id:'registry',name:'Registry'},{id:'ip',name:'IP'}];
export function BharatStateSelector({value,onChange}:{value:string;onChange:(id:string)=>void}) {
  return <div className="bharat-state-scope">
    <Select label="State or union territory" value={value} onChange={onChange} options={[{value:'',label:'All states & UTs'},...options]} placeholder="Choose a state or UT" menuClassName="public-checkout-select" />
    <p>Choose a shared public location context. Further location-specific records require verified sources; this selection does not query a government API.</p>
    <style jsx>{`.bharat-state-scope{max-width:var(--public-task-measure);margin-block:var(--space-3);min-width:0}.bharat-state-scope p{color:var(--public-muted);font-size:var(--public-supporting-size);line-height:1.5}`}</style>
  </div>;
}
function stateRecord(state:BharatState):PublishedRecord {
  return {id:state.id,title:state.name,summary:state.boundaryNote,fields:[
    {label:'Administrative type',value:state.type},{label:'Population (Census '+BHARAT_POPULATION_YEAR+')',value:format(state.population)},
  ],provenance:[{label:'Publication',value:state.sourceName},{label:'Source domain',value:new URL(state.sourceUrl).hostname},{label:'Source URL',value:state.sourceUrl},
    {label:'Reference year',value:String(BHARAT_POPULATION_YEAR)},{label:'Data status',value:'Historical count; not a current estimate'},
    {label:'Boundary note',value:state.boundaryNote}]};
}
export function BharatStateDirectory({query,onSelect}:{query:string;onSelect:(id:string)=>void}) {
  const q=query.trim().toLocaleLowerCase();
  const rows=BHARAT_STATES.filter(s=>!q||[s.name,...s.aliases].some(n=>n.toLocaleLowerCase().includes(q)));
  return <section aria-label="State and union territory directory">
    <h3>States &amp; union territories</h3>
    <p className="state-profile-meta">Historical Census 2011 counts, with separately published adjustments for reorganised boundaries. Select a profile to view its source.</p>
    {rows.length ? <Table appearance="public" ariaLabel="State populations" keyField="id" data={rows} columns={[
      {key:'name',header:'State / UT',rowHeader:true,render:s=><ActionLink href={'/bharat-search/geography/?tab=states-and-uts&state='+encodeURIComponent(s.id)} variant="secondary" onClick={e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();onSelect(s.id)}}}>{s.name}</ActionLink>},
      {key:'type',header:'Type',render:s=>s.type},{key:'population',header:'Population (2011)',render:s=>format(s.population)},
    ]}/> : <EmptyState compact icon="search" title="No matching state or union territory" />}
    <style jsx>{`.state-profile-meta{font-size:var(--public-supporting-size);color:var(--public-muted);line-height:1.5}`}</style>
  </section>;
}
export function BharatNationalProfile() {
  return <PublicDataResults title="India" data={{state:'ready',records:[{id:'india',title:'India',fields:[{label:'States',value:'28'},{label:'Union territories',value:'8'},{label:'Population (Census 2011)',value:format(BHARAT_NATIONAL_POPULATION)}],provenance:[{label:'Publisher',value:'Registrar General & Census Commissioner, India'},{label:'Reporting year',value:'2011'},{label:'Data status',value:'Historical count, not a current estimate'},{label:'State identity',value:'Current state and UT directory; historical counts use reported boundary adjustments'}]}]}}/>;
}
export default function BharatStateProfile({stateId,onSelect,query}:{stateId:string;onSelect:(id:string)=>void;query:string}) {
  const [active,setActive]=useState('overview');
  const state=BHARAT_STATES.find(s=>s.id===stateId);
  if(!state) return <BharatStateDirectory query={query} onSelect={onSelect}/>;
  return <section className="bharat-state-profile" aria-label={state.name+' profile'}>
    <div className="state-profile-heading"><h3>{state.name}</h3><p>{state.type} · Census {BHARAT_POPULATION_YEAR}</p></div>
    <div className="state-profile-metrics"><div><span>Population (2011)</span><strong>{format(state.population)}</strong></div><div><span>Administrative type</span><strong>{state.type}</strong></div></div>
    <div className="state-profile-rail"><Tabs variant="sub" ariaLabel={state.name+' profile sections'} activeTab={active}
      items={sections.map(section=>({id:section.id,label:section.label,tabId:'bsp-tab-'+section.id,panelId:'bsp-panel-'+section.id}))} onChange={setActive}/></div>
    {sections.map(section=><div key={section.id} id={'bsp-panel-'+section.id} role="tabpanel" aria-labelledby={'bsp-tab-'+section.id} hidden={active!==section.id} tabIndex={0}>
      {active===section.id&&<>
        {(section.id==='overview'||section.id==='population') ? <>
          <PublicDataResults title={state.name+' population'} data={{state:'ready',records:[stateRecord(state)]}}/>
          {section.id==='population'&&<p className="state-profile-meta">Other demographic indicators, current estimates and projections have not been published here.</p>}
        </> : <>
          <PublicDataResults title={section.label} data={{state:'unpublished'}}/>
          <ActionDisclosure summary="Planned information fields" size="sm"><ul>{section.fields.map(field=><li key={field}>{field}</li>)}</ul></ActionDisclosure>
        </>}
      </>}
    </div>)}
    <ActionDisclosure summary="Explore this state across Bharat Search" size="sm">
      <div className="state-profile-links">{related.map(p=><ActionLink key={p.id} variant="secondary" href={'/bharat-search/'+p.id+'/?state='+encodeURIComponent(state.id)}>{p.name}</ActionLink>)}</div>
      <p className="state-profile-meta">These are internal pages with the same selected state. Source-specific geographical codes and actual data filters will be mapped when datasets are connected.</p>
    </ActionDisclosure>
    <style jsx>{`
      .bharat-state-profile{min-width:0;display:grid;gap:var(--space-3)}
      .state-profile-heading h3{font-size:var(--public-section-size);color:var(--public-heading);margin:0}
      .state-profile-heading p,.state-profile-meta{margin:var(--space-1) 0;color:var(--public-muted);font-size:var(--public-supporting-size);line-height:1.5}
      .state-profile-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:var(--space-2)}
      .state-profile-metrics>div{display:flex;flex-direction:column;gap:var(--space-1);padding:var(--public-card-padding);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);background:var(--public-home-surface);min-width:0;overflow-wrap:anywhere}
      .state-profile-metrics span{font-size:var(--public-supporting-size);color:var(--public-muted)}
      .state-profile-metrics strong{font-size:var(--public-feature-heading-size);color:var(--public-heading);font-variant-numeric:tabular-nums}
      .state-profile-rail{min-width:0;overflow-x:auto}
      .state-profile-rail :global([role=tablist]){flex-wrap:nowrap;min-width:max-content}
      [role=tabpanel][hidden]{display:none}
      .state-profile-links{display:flex;flex-wrap:wrap;gap:var(--space-2)}
    `}</style>
  </section>;
}
