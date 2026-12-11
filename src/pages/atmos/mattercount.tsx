import React, { useCallback, useEffect, useRef, useState } from 'react';
import PageMeta from '../../components/PageMeta';
import Tabs from '../../components/ui/Tabs';
import EnergyCalculator from '../../components/greenLedger/EnergyCalculator';
import PermitTracker from '../../components/greenLedger/PermitTracker';
import Scope12Inventory from '../../components/greenLedger/Scope12Inventory';
import CbamPack from '../../components/greenLedger/CbamPack';
import CasesWorkspace from '../../components/mattercount/CasesWorkspace';
import Scope3Inventory from '../../components/greenLedger/Scope3Inventory';
import ResourceLedger from '../../components/greenLedger/ResourceLedger';
import ReportingWorkspace from '../../components/mattercount/ReportingWorkspace';
import FactorEstimate from '../../components/mattercount/FactorEstimate';
import type {EstimateForm,EstimateReport} from '../../lib/mattercount/factorEstimate';
import type {BatchSource} from '../../lib/mattercount/accountingBatch';
import EnvironmentalProgramme from '../../components/mattercount/EnvironmentalProgramme';
import CbamCalculation from '../../components/mattercount/CbamCalculation';
import IndustrialWorkspace from '../../components/mattercount/IndustrialWorkspace';
import type {IndustrialForm,IndustrialSourceKind,IndustrialSourceReport} from '../../lib/mattercount/industrialWorkspace';
import { MatterCountOverview, MatterCountMethods } from '../../components/mattercount/MatterCountOverview';
import type { Scope12Inventory as Scope12Report } from '../../lib/greenLedger/scope12';
import type { Scope3Report } from '../../lib/greenLedger/scope3';
import { emptyMatterCountProfile } from '../../lib/mattercount/workspaceProfile';
import { MATTERCOUNT_PATH, MATTERCOUNT_TOOLS } from '../../content/mattercountTools';
import { symbol } from '../../config/materialSymbols';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';
import type { ReportModel } from '../../lib/greenLedger/report';
import type {RecordKind,RebuiltRecord} from '../../lib/mattercount/recordModel';

type ToolId = typeof MATTERCOUNT_TOOLS[number]['id'];

const DEFAULT_TOOL: ToolId = 'overview';
const ORDER: ToolId[] = ['overview','scope-1-2-inventory','scope-3-inventory','energy-calculator','resources','cbam-supplier-pack','cbam-calculation','permit-tracker','reports','cases','methods','estimates','management','industrial'];
const ORDERED_TOOLS = ORDER.map( id => MATTERCOUNT_TOOLS.find( tool => tool.id === id )! );
const TABS = ORDERED_TOOLS.map( tool => ( {
  id: tool.id,
  label: tool.tab,
  accessibleLabel: tool.label.toLowerCase().includes( tool.tab.toLowerCase() ) ? tool.label : `${ tool.tab }: ${ tool.label }`,
  tabId: 'mc-tab-' + tool.id,
  panelId: 'mc-panel-' + tool.id,
  icon: <span className="mc-icon" aria-hidden="true">{ symbol( tool.icon ) }</span>,
} ) );
const RECORD_TOOL:Record<RecordKind,ToolId>={scope12:'scope-1-2-inventory',scope3:'scope-3-inventory',resources:'resources',permits:'permit-tracker',cbam:'cbam-supplier-pack',corporate:'reports',estimate:'estimates',programme:'management',cbamcalc:'cbam-calculation',industrial:'industrial',cbamcert:'cbam-calculation'};
type OpenedRecords=Partial<Record<RecordKind,{revision:number;record:RebuiltRecord}>>;
const TOOL_COMPONENTS = {
  'energy-calculator': EnergyCalculator,
  'permit-tracker': PermitTracker,
  'scope-1-2-inventory': Scope12Inventory,
  'cbam-supplier-pack': CbamPack,
  cases: CasesWorkspace,
  'scope-3-inventory': Scope3Inventory,
  resources: ResourceLedger,
  methods: MatterCountMethods,
  reports: ReportingWorkspace,
};

function currentTool(): ToolId {
  const query = new URLSearchParams( window.location.search ).get( 'tool' );
  return MATTERCOUNT_TOOLS.find( tool => tool.id === query )?.id ?? DEFAULT_TOOL;
}

export default function MatterCountPage() {
  const [ active, setActive ] = useState<ToolId>( DEFAULT_TOOL );
  const [ profile, setProfile ] = useState(emptyMatterCountProfile);
  const [ scope12Report, setScope12Report ] = useState<Scope12Report|null>( null );
  const [ scope3Report, setScope3Report ] = useState<Scope3Report|null>( null );
  const [pendingIndustrial,setPendingIndustrial]=useState<{kind:IndustrialSourceKind;report:IndustrialSourceReport}|null>(null);
  const [privateReset,setPrivateReset]=useState(0);
  const [supplierBatch,setSupplierBatch]=useState<IndustrialForm|null>(null);
  const [pendingProgrammeEstimate,setPendingProgrammeEstimate]=useState<EstimateReport|null>(null);
  const [pendingFactor,setPendingFactor]=useState<EstimateForm|null>(null);
  const [estimateReset,setEstimateReset]=useState(0);
  const [pendingRecord,setPendingRecord]=useState<RebuiltRecord['record']|null>(null);
  const [opened,setOpened]=useState<OpenedRecords>({});
  const openedRef=useRef<OpenedRecords>({});
  const nextRevision=useRef(0);
  const [cloudNotice,setCloudNotice]=useState('');
  const [reportReset,setReportReset]=useState(0);
  const [ pendingEstimate, setPendingEstimate ] = useState<ReportModel | null>( null );
  const [ visited, setVisited ] = useState<ReadonlySet<ToolId>>( () => new Set( [ DEFAULT_TOOL ] ) );

  useEffect( () => {
    const sync = () => {
      const id = currentTool();
      setActive( id );
      setVisited( previous => previous.has( id ) ? previous : new Set( [ ...previous, id ] ) );
    };
    sync();
    window.addEventListener( 'popstate', sync );
    return () => window.removeEventListener( 'popstate', sync );
  }, [] );

  const select = ( id: ToolId ) => {
    if ( id === active ) return;
    const url = new URL( window.location.href );
    if ( id === DEFAULT_TOOL ) url.searchParams.delete( 'tool' );
    else url.searchParams.set( 'tool', id );
    window.history.pushState( window.history.state, '', url );
    setVisited( previous => previous.has( id ) ? previous : new Set( [ ...previous, id ] ) );
    setActive( id );
  };

  const openTool = ( id: ToolId ) => {
    select( id );
    document.getElementById( 'mc-tab-' + id )?.focus();
  };

  const prepareIndustrial=(kind:IndustrialSourceKind,report:IndustrialSourceReport)=>{setPendingIndustrial({kind,report});openTool('industrial');};
  const scopeBatches:BatchSource[]=[];if(scope12Report)scopeBatches.push({kind:'scope12',form:scope12Report.inputs});if(scope3Report)scopeBatches.push({kind:'scope3',form:scope3Report.inputs});if(supplierBatch)scopeBatches.push({kind:'supplier',form:supplierBatch});
  const prepareProgramme=(report:EstimateReport)=>{setPendingProgrammeEstimate(report);openTool('management');};
  const prepareFactor=(draft:EstimateForm)=>{setPendingFactor(draft);openTool('estimates');};
  const prepareRecord=(record:RebuiltRecord['record'])=>{setPendingRecord(record);openTool('cases');};
  const openRecord=(record:RebuiltRecord)=>{
    const next={...openedRef.current,[record.kind]:{revision:++nextRevision.current,record}};
    openedRef.current=next;setOpened(next);setCloudNotice('Private snapshot opened. Build the report to refresh calculations. Disconnecting private records clears this reopened form.');
    if(record.kind==='scope12')setScope12Report(null);
    if(record.kind==='scope3')setScope3Report(null);
    openTool(RECORD_TOOL[record.kind]);
  };
  const disconnectRecords=useCallback(()=>{
    const prior=openedRef.current;openedRef.current={};setOpened({});setPendingRecord(null);setPendingFactor(null);setPendingProgrammeEstimate(null);setPendingIndustrial(null);setSupplierBatch(null);
    if(prior.scope12)setScope12Report(null);if(prior.scope3)setScope3Report(null);
    if(Object.keys(prior).length){setPrivateReset(v=>v+1);setProfile(emptyMatterCountProfile());setScope12Report(null);setScope3Report(null);setPendingEstimate(null);setEstimateReset(v=>v+1);setReportReset(v=>v+1);setCloudNotice('Private records disconnected. The workspace and unsaved drafts were cleared to prevent private data carried between tools from remaining visible. Saved snapshots remain available after sign-in.');}
  },[]);
  const a=opened.scope12,b=opened.scope3,c=opened.resources,d=opened.permits,e=opened.cbam,g=opened.corporate,h=opened.estimate,j=opened.programme,k=opened.cbamcalc,l=opened.industrial,n=opened.cbamcert;
  return (
    <>
      <PageMeta title={ `${PRODUCT_NAME} | WECARE.DIGITAL` } description="Scope 1, 2 and 3 activity inventories, energy savings, water and waste records, permits, CBAM supplier data and evidence cases in one workspace." path={ MATTERCOUNT_PATH } />
      <main className="gl-page mc-page">
        <h1>{ PRODUCT_NAME }</h1>
        <p className="mc-privacy">Free, no login. The tools run in your browser and nothing you enter leaves this device unless you sign in and choose to save a private copy. Results are estimates from your figures, not an audit or certification.</p>
        <Tabs variant="band" items={ TABS } activeTab={ active } onChange={ id => {
          const tool = MATTERCOUNT_TOOLS.find( item => item.id === id );
          if ( tool ) select( tool.id );
        } } className="mc-tabs" ariaLabel="MatterCount tools" />
        {cloudNotice&&<p role="status" className="gl-hint gl-no-print">{cloudNotice}</p>}
        { ORDERED_TOOLS.map( tool => {
          return (
            <section key={ tool.id+'-'+privateReset } id={ 'mc-panel-' + tool.id } role="tabpanel" aria-labelledby={ 'mc-tab-' + tool.id } hidden={ active !== tool.id }>
              { visited.has( tool.id ) && ( tool.id === 'overview'
                ? <MatterCountOverview onOpen={ openTool } scope12={ scope12Report } scope3={ scope3Report } profile={profile} onProfileChange={setProfile} />
                : tool.id === 'cases'
                  ? <CasesWorkspace onOpenCalculator={ () => openTool( 'energy-calculator' ) } pendingEstimate={ pendingEstimate } onClearEstimate={ () => setPendingEstimate( null ) } pendingRecord={pendingRecord} onClearRecord={()=>setPendingRecord(null)} onOpenRecord={openRecord} onRecordsDisconnect={disconnectRecords} onEstimateActivity={prepareFactor} />
                  : tool.id === 'energy-calculator'
                    ? <EnergyCalculator onPrepareCase={ report => { setPendingEstimate( report ); openTool( 'cases' ); } } />
                    : tool.id === 'scope-1-2-inventory'
                      ? <Scope12Inventory key={a?.revision??'local'} initialForm={a?.record.kind==='scope12'?a.record.record.inputs:undefined} onReport={report=>{if(openedRef.current.scope12?.revision===a?.revision)setScope12Report(report);}} profile={profile} onPrepareRecord={prepareRecord} onEstimateActivity={prepareFactor} />
                      : tool.id === 'scope-3-inventory'
                        ? <Scope3Inventory key={b?.revision??'local'} initialForm={b?.record.kind==='scope3'?b.record.record.inputs:undefined} onReport={report=>{if(openedRef.current.scope3?.revision===b?.revision)setScope3Report(report);}} profile={profile} onPrepareRecord={prepareRecord} onEstimateActivity={prepareFactor} />
                        : tool.id === 'resources'
                          ? <ResourceLedger key={c?.revision??'local'} initialForm={c?.record.kind==='resources'?c.record.record.inputs:undefined} profile={profile} onPrepareRecord={prepareRecord} onUseIndustrial={r=>prepareIndustrial('resources',r)} />
                          : tool.id === 'permit-tracker'
                            ? <PermitTracker key={d?.revision??'local'} initialForm={d?.record.kind==='permits'?d.record.record.inputs:undefined} initialAsOf={d?.record.kind==='permits'?d.record.record.asOf:undefined} onPrepareRecord={prepareRecord} />
                            : tool.id === 'cbam-supplier-pack'
                              ? <CbamPack key={e?.revision??'local'} initialForm={e?.record.kind==='cbam'?e.record.record.inputs:undefined} onPrepareRecord={prepareRecord} />
                          : tool.id === 'cbam-calculation' ? <CbamCalculation key={(k?.revision??'local')+'-'+(n?.revision??'local')} initialForm={k?.record.kind==='cbamcalc'?k.record.record.inputs:undefined} initialCertificate={n?.record.kind==='cbamcert'?n.record.record.inputs:undefined} onPrepareRecord={prepareRecord} onPrepareCertificate={prepareRecord}/>
                          : tool.id === 'reports'
                                ? <ReportingWorkspace key={(g?.revision??'local')+'-'+reportReset} initialForm={g?.record.kind==='corporate'?g.record.record.inputs:undefined} profile={profile} scope12={scope12Report} scope3={scope3Report} onPrepareRecord={prepareRecord} onUseIndustrial={(r,prior)=>prepareIndustrial(prior?'prior':'corporate',r)} />
                                : tool.id === 'estimates' ? <FactorEstimate key={(h?.revision??'local')+'-'+estimateReset} initialForm={h?.record.kind==='estimate'?h.record.record.inputs:undefined} pendingForm={pendingFactor} onClearPending={()=>setPendingFactor(null)} onPrepareRecord={prepareRecord} onUseInProgramme={prepareProgramme}/> : tool.id === 'management' ? <EnvironmentalProgramme key={(j?.revision??'local')+'-'+estimateReset} initialForm={j?.record.kind==='programme'?j.record.record.inputs:undefined} profile={profile} pendingEstimate={pendingProgrammeEstimate} onClearPending={()=>setPendingProgrammeEstimate(null)} onPrepareRecord={prepareRecord} onUseIndustrial={r=>prepareIndustrial('programme',r)} scopeBatches={scopeBatches} onEstimateActivity={prepareFactor}/> : tool.id === 'industrial' ? <IndustrialWorkspace key={l?.revision??'local'} initialForm={l?.record.kind==='industrial'?l.record.record.inputs:undefined} profile={profile} pending={pendingIndustrial} onClearPending={()=>setPendingIndustrial(null)} onUseProfile={setProfile} onEstimateActivity={prepareFactor} onSupplierBatch={f=>{setSupplierBatch(f);openTool('management');}} onPrepareRecord={prepareRecord}/> : <MatterCountMethods /> ) }
            </section>
          );
        } ) }
      </main>
      <style jsx>{`
        .mc-page{max-width:var(--public-travel-measure);margin-inline:auto;padding:calc(var(--public-shell-header-height) + var(--space-4)) var(--public-responsive-gutter) var(--public-card-padding);min-width:0}
        .mc-privacy{margin:0 0 var(--public-card-padding);max-width:var(--public-reading-max);color:var(--public-muted);font-size:var(--public-supporting-size);line-height:1.5}
        h1{margin:0 0 var(--space-2);color:var(--public-heading);font-size:var(--public-section-size);line-height:var(--public-section-leading)}
        .mc-page :global(.mc-tabs){display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;padding:5px;background:var(--public-brand-lime);border-bottom:1px solid rgba(0,0,0,.14);border-radius:24px 24px 0 0}
        .mc-page :global(.mc-tabs) > :global(.tab-btn){position:relative;display:flex;justify-content:center;align-items:center;gap:9px;min-height:52px;min-width:0;padding:6px 4px;border:0;border-radius:13px;background:transparent;color:var(--public-heading);font:inherit;font-weight:700}
        .mc-page :global(.mc-tabs) > :global(.tab-btn:hover){background:var(--public-lime-tint)}
        .mc-page :global(.mc-tabs) > :global(.tab-btn[aria-selected="true"])::after{content:'';position:absolute;inset-inline-start:calc(50% - 9px);bottom:3px;width:18px;height:2px;border-radius:99px;background:currentColor}
        .mc-page :global(.mc-tabs) > :global(.tab-btn:focus-visible){outline:2px solid var(--public-heading);outline-offset:-2px}
        .mc-page :global(.mc-icon){display:grid;place-items:center;flex:none;width:28px;height:28px;border-radius:9px;background:rgba(17,21,18,.07);font:500 19px/1 'Material Symbols Rounded';font-variation-settings:'FILL' 0,'wght' 500,'GRAD' 0,'opsz' 24}
        .mc-page :global(.gl-wrap){padding:var(--public-card-padding) 0 0}
        .mc-page :global(.gl-import){margin-block-end:var(--public-card-padding)}
        .mc-page :global(.gl-energy-start){display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:8px 16px}
        .mc-page :global(.gl-energy-start h2),.mc-page :global(.gl-energy-start .gl-import){margin:0}
        .mc-page :global(.gl-import-disclosure input){margin-block-start:8px}
        .mc-page :global(.gl-estimate-transfer){margin-block-end:var(--public-card-padding);padding:var(--public-card-padding);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);background:var(--public-lime-tint)}
        .mc-page :global(.gl-estimate-transfer p){margin-block:6px}
        .mc-page :global(.gl-estimate-transfer .gl-actions){margin-block-end:0}
        .mc-page :global(.gl-field .public-outlined-field){inline-size:100%;max-inline-size:100%}
        [role="tabpanel"][hidden]{display:none}
        @media (max-width:640px){
          .mc-page :global(.mc-tabs){grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;padding-inline:3px}
          .mc-page :global(.mc-tabs) > :global(.tab-btn){flex-direction:column;gap:3px;padding:4px 1px 8px;min-height:52px;font-size:clamp(12px,3.2vw,14px);overflow-wrap:anywhere}
          .mc-page :global(.mc-icon){width:25px;height:25px;font-size:17px}
        }
        @media print{
          .mc-page :global(.mc-tabs),h1,.mc-privacy{display:none}
          .mc-page{padding:0;max-width:none}
        }
      `}</style>
    </>
  );
}
