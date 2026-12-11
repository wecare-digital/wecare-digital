import React from 'react';
import Button from '../ui/Button';
import Select from '../ui/Select';
import type {MatterCountProfile} from '../../lib/mattercount/workspaceProfile';
import type {Boundary} from '../../lib/greenLedger/scope3';
import GreenLedgerStyles from '../greenLedger/GreenLedgerStyles';
import GlTable from '../greenLedger/GlTable';
import { FACTOR_SOURCE_CANDIDATES } from '../../lib/greenLedger/registry/sourceCandidates';
import { PRODUCTION_BUNDLE } from '../../lib/greenLedger/registry/productionBundle';
import { availableScope3Factors } from '../../lib/greenLedger/scope3';
import type { Scope3Report } from '../../lib/greenLedger/scope3';
import type { Scope12Inventory } from '../../lib/greenLedger/scope12';

type Tool = 'energy-calculator'|'permit-tracker'|'scope-1-2-inventory'|'cbam-supplier-pack'|'cases'|'scope-3-inventory'|'methods'|'resources'|'reports';
const tools: {id:Tool;title:string;description:string}[] = [
  {id:'scope-1-2-inventory',title:'Scope 1 and 2 inventory',description:'Direct and purchased energy activity data, two Scope 2 methods.'},
  {id:'scope-3-inventory',title:'Scope 3 value chain',description:'Review all 15 categories, sources and evidence.'},
  {id:'energy-calculator',title:'Energy savings',description:'Estimate annual energy and cost savings, payback and NPV.'},
  {id:'resources',title:'Water and waste records',description:'Collect site resource data and treatment records.'},
  {id:'cbam-supplier-pack',title:'Products and suppliers',description:'Prepare CBAM supplier information; no embedded emissions calculation yet.'},
  {id:'permit-tracker',title:'Permits and obligations',description:'Track conditions, measurements and renewal dates.'},
  {id:'reports',title:'Organisation and reporting',description:'Facility consolidation, intensity, reduction scenarios and disclosure evidence.'},
  {id:'cases',title:'Evidence and reports',description:'Local cases, private environmental records and malware-scanned evidence.'},
  {id:'methods',title:'Methods and factors',description:'Inspect registry readiness and the approved source catalogue.'},
];
export function MatterCountOverview({onOpen,scope12,scope3,profile,onProfileChange}:{onOpen:(id:Tool)=>void;scope12:Scope12Inventory|null;scope3:Scope3Report|null;profile:MatterCountProfile;onProfileChange:(p:MatterCountProfile)=>void}) {
  const s1=scope12?.totals.find(t=>t.basis==='scope1');
  const location=scope12?.totals.find(t=>t.basis==='scope2_location');
  const market=scope12?.totals.find(t=>t.basis==='scope2_market');
  const amount=(v:string|null|undefined,u:string|null|undefined)=>v==null?'UNKNOWN':v+' '+(u??'');
  return <div className="gl-wrap" data-gl-tool="overview">
    <GreenLedgerStyles/>
    <h2>Environmental accounting workspace</h2>
    <p>Collect activity data, review missing records and build traceable environmental assessments. Start without signing in. Sign in only when saving or opening private cloud records.</p>
    <p className="gl-hint">Draft results from this tab only. Scope 1, 2 and 3 are not combined here. Confirm matching organisation, period, boundary and methods before using any figures together.</p>
    <div className="mc-overview-metrics">
      <section className="mc-overview-card"><h3>Scope 1</h3><strong>{amount(s1?.value,s1?.unit_out)}</strong><p>Direct emissions</p><p className="gl-hint">{scope12?'Recorded activities only':'No inventory built'}</p></section>
      <section className="mc-overview-card"><h3>Scope 2</h3><p>Location-based</p><strong>{amount(location?.value,location?.unit_out)}</strong><p>Market-based</p><strong>{amount(market?.value,market?.unit_out)}</strong><p className="gl-hint">Separate results, never added together.</p></section>
      <section className="mc-overview-card"><h3>Scope 3</h3><strong>{amount(scope3?.total,'tCO2e')}</strong><p>Value chain</p><p className="gl-hint">{scope3?scope3.inputs.categories.filter(c=>c.state!=='unassessed').length+' of 15 category decisions entered':'No inventory built'}</p></section>
    </div>
    <div className="mc-overview-status"><strong>Factor registry: {PRODUCTION_BUNDLE.entries.filter(e=>e.status==='ACTIVE'&&!e.synthetic&&!e.id.startsWith('SYN-')&&e.commercial_use_allowed==='yes'&&e.derivative_use_allowed==='yes'&&e.redistribution_allowed==='yes').length} active, licensed entries</strong><p className="gl-hint">No emissions are inferred from missing data. Energy economics and activity records remain available without factors.</p><Button variant="secondary" onClick={()=>onOpen('methods')}>Inspect methods and factors</Button></div>
    <fieldset className="gl-fieldset"><legend>Workspace organisation profile (optional)</legend>
      <p className="gl-hint">Set common details here, then choose Use workspace profile inside an inventory. The profile stays in this page session and does not overwrite any existing records automatically. Export your work before closing or reloading the page.</p>
      <div className="gl-grid">
        {([{key:'organisation',label:'Organisation',max:120},{key:'periodStart',label:'Reporting start (YYYY-MM-DD)',max:10},{key:'periodEnd',label:'Reporting end (YYYY-MM-DD)',max:10},{key:'geography',label:'Default activity geography (e.g. IN)',max:40},{key:'boundaryNote',label:'Included entities and sites',max:500}] as const).map(f=><div className="gl-field" key={f.key}><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor={'mc-profile-'+f.key}>{f.label}</label><input id={'mc-profile-'+f.key} type="text" data-public-form-field="" className="gl-input" autoComplete="off" maxLength={f.max} value={profile[f.key]} onChange={e=>onProfileChange({...profile,[f.key]:e.target.value})}/></div></div>)}
        <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-profile-boundary" className="gl-label">Consolidation approach</label><Select id="mc-profile-boundary" ariaLabel="Consolidation approach" menuClassName="public-checkout-select" className="gl-input" value={profile.boundary} onChange={v=>onProfileChange({...profile,boundary:v as Boundary})} options={[{value:'',label:'Not stated'},{value:'operational_control',label:'Operational control'},{value:'financial_control',label:'Financial control'},{value:'equity_share',label:'Equity share'}]}/></div></div>
      </div>
    </fieldset>
    <h3>Choose a workflow</h3>
    <div className="mc-overview-grid">{tools.map(t=><section className="mc-overview-card" key={t.id}><h3>{t.title}</h3><p>{t.description}</p><Button variant="secondary" onClick={()=>onOpen(t.id)}>Open {t.title}</Button></section>)}</div>
    <h3>Suggested order</h3><ol className="gl-list"><li>Define your organisation, reporting period and included sites.</li><li>Record direct emissions, purchased energy and relevant value-chain activities.</li><li>Review data gaps and factor applicability.</li><li>Explore energy-saving opportunities and prepare evidence.</li><li>Export the separate records; do not present them as an independently reviewed report.</li></ol>
    <style jsx>{`
      .mc-overview-metrics,.mc-overview-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-3)}
      .mc-overview-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
      .mc-overview-card,.mc-overview-status{border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);padding:var(--public-card-padding);overflow-wrap:anywhere}
      .mc-overview-card h3{margin:0 0 8px}
      .mc-overview-card p{margin:8px 0}
      .mc-overview-card strong{font-size:var(--public-card-size);color:var(--public-heading)}
      .mc-overview-status{margin-block:var(--space-4);background:var(--public-lime-tint)}
      .mc-overview-status :global(button){margin-top:var(--space-2)}
      @media(max-width:640px){.mc-overview-metrics,.mc-overview-grid{grid-template-columns:minmax(0,1fr)}}
    `}</style>
  </div>;
}
export function MatterCountMethods() {
  const entries=PRODUCTION_BUNDLE.entries;
  return <div className="gl-wrap" data-gl-tool="methods">
    <GreenLedgerStyles/>
    <h2>Methods and emission factors</h2>
    <p>Registry version {PRODUCTION_BUNDLE.bundleVersion}. Every calculation must match an authorised factor, activity, unit, geography, period and greenhouse gas basis.</p>
    <p><strong>{entries.length}</strong> registered entries; <strong>{availableScope3Factors().length}</strong> selectable Scope 3 factors.</p>
    {entries.length===0?<p className="gl-headline">No approved factors are currently registered. Emission results remain UNKNOWN.</p>:<GlTable label="Emission factor catalogue" data={entries} columns={[
      {header:'Factor',rowHeader:true,render:e=>e.name+' / '+e.version},
      {header:'Scope and unit',render:e=>e.scope+' / '+e.unit_out+'/'+e.unit_in},
      {header:'Status',render:e=>e.status},
      {header:'Geography and validity',render:e=>e.geography+' / '+e.valid_from+' to '+(e.valid_to??'open-ended')},
      {header:'Source',render:e=>e.source_document+' / '+e.source_locator},
      {header:'Licence',render:e=>e.licence},
    ]}/>}
    <h3>Method rules</h3>
    <ul className="gl-list"><li>Scope 2 location-based and market-based results are separate. Grid project margin factors do not belong in corporate purchased-energy totals.</li><li>Scope 3 uses category-specific boundaries; exclusions and unknowns are not zero.</li><li>Every registered factor requires documented source, validity and reuse permissions, independent review and versioning.</li><li>CO2-only figures are not silently presented as CO2e.</li></ul>
    <h3>Source readiness and review queue</h3>
    <p className="gl-hint">These are publisher references, not approved factors. No numeric values enter the production registry until documented rights and a distinct reviewer are recorded.</p>
    <GlTable label="Source review queue" data={[...FACTOR_SOURCE_CANDIDATES]} columns={[
      {header:'Publisher and dataset',rowHeader:true,render:s=><a href={s.source} target="_blank" rel="noopener noreferrer">{s.publisher}: {s.dataset}</a>},
      {header:'Scope / geography',render:s=>s.scope+' / '+s.geography},
      {header:'Status',render:s=>s.status},
      {header:'Next review',render:s=><>{s.next}{s.terms&&<> <a href={s.terms} target="_blank" rel="noopener noreferrer">Terms</a></>}</>},
    ]}/>
    <h3>Source references for research</h3>
    <ul className="gl-list">
      <li><a href="https://ghgprotocol.org/corporate-standard" target="_blank" rel="noopener noreferrer">GHG Protocol Corporate Standard</a></li>
      <li><a href="https://ghgprotocol.org/scope-2-guidance" target="_blank" rel="noopener noreferrer">GHG Protocol Scope 2 Guidance</a></li>
      <li><a href="https://ghgprotocol.org/scope-3-calculation-guidance-2" target="_blank" rel="noopener noreferrer">GHG Protocol Scope 3 Calculation Guidance</a></li>
      <li><a href="https://cea.nic.in/cdm-co2-baseline-view?mappingId=234&amp;lang=en" target="_blank" rel="noopener noreferrer">Central Electricity Authority grid baseline database</a> (reuse terms and review pending)</li>
      <li><a href="https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026" target="_blank" rel="noopener noreferrer">UK 2026 reporting conversion factors</a> (UK applicability; not automatically applicable to India)</li>
      <li><a href="https://www.ipcc-nggip.iges.or.jp/" target="_blank" rel="noopener noreferrer">IPCC inventory methodology</a> (factor-level review required)</li>
    </ul>
    <p className="gl-hint">References do not imply that a factor has been approved or included. Registry hash: {PRODUCTION_BUNDLE.bundleHash}</p>
  </div>;
}
