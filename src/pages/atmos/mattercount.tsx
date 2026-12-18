import React, { useCallback, useEffect, useRef, useState } from 'react';
import PageMeta from '../../components/PageMeta';
import ProductBuyBox from '../../components/ProductBuyBox';
import RotatingHero from '../../components/RotatingHero';
import { homeHeroWords } from '../../lib/publicHeroRotation';
import PublicControlShelf from '../../components/public/PublicControlShelf';
import { PUBLIC_CONTROL_SELECTION_EVENT, readMatterCountTool } from '../../lib/publicControlRoutes';
import EnergyCalculator from '../../components/mattercount/EnergyCalculator';
import PermitTracker from '../../components/mattercount/PermitTracker';
import Scope12Inventory from '../../components/mattercount/Scope12Inventory';
import CbamPack from '../../components/mattercount/CbamPack';
import CasesWorkspace from '../../components/mattercount/CasesWorkspace';
import Scope3Inventory from '../../components/mattercount/Scope3Inventory';
import ResourceLedger from '../../components/mattercount/ResourceLedger';
import ReportingWorkspace from '../../components/mattercount/ReportingWorkspace';
import FactorEstimate from '../../components/mattercount/FactorEstimate';
import type {EstimateForm,EstimateReport} from '../../lib/mattercount/factorEstimate';
import type {BatchSource} from '../../lib/mattercount/accountingBatch';
import EnvironmentalProgramme from '../../components/mattercount/EnvironmentalProgramme';
import CbamCalculation from '../../components/mattercount/CbamCalculation';
import IndustrialWorkspace from '../../components/mattercount/IndustrialWorkspace';
import type {IndustrialForm,IndustrialSourceKind,IndustrialSourceReport} from '../../lib/mattercount/industrialWorkspace';
import { MatterCountOverview, MatterCountMethods } from '../../components/mattercount/MatterCountOverview';
import type { Scope12Inventory as Scope12Report } from '../../lib/mattercount/scope12';
import type { Scope3Report } from '../../lib/mattercount/scope3';
import { emptyMatterCountProfile } from '../../lib/mattercount/workspaceProfile';
import { MATTERCOUNT_PATH, MATTERCOUNT_TOOLS } from '../../content/mattercountTools';
import { symbol } from '../../config/materialSymbols';
import { PRODUCT_NAME } from '../../lib/mattercount/productName';
import type { ReportModel } from '../../lib/mattercount/report';
import type {RecordKind,RebuiltRecord} from '../../lib/mattercount/recordModel';

type ToolId = typeof MATTERCOUNT_TOOLS[number]['id'];

const DEFAULT_TOOL: ToolId = 'overview';
const ORDER: ToolId[] = ['overview','scope-1-2-inventory','scope-3-inventory','energy-calculator','resources','cbam-supplier-pack','cbam-calculation','permit-tracker','reports','cases','methods','estimates','management','industrial'];
const ORDERED_TOOLS = ORDER.map( id => MATTERCOUNT_TOOLS.find( tool => tool.id === id )! );
const TOOL_CONTEXT: Record<ToolId, string> = {
  overview: 'Workspace', 'scope-1-2-inventory': 'Measure', 'scope-3-inventory': 'Measure',
  'energy-calculator': 'Calculate', resources: 'Manage', 'cbam-supplier-pack': 'Compliance',
  'cbam-calculation': 'Calculate', 'permit-tracker': 'Compliance', reports: 'Review',
  cases: 'Organise', methods: 'Reference', estimates: 'Estimate', management: 'Manage', industrial: 'Manage',
};
const TABS = ORDERED_TOOLS.map( tool => ( {
  id: tool.id,
  label: tool.tab,
  contextLabel: TOOL_CONTEXT[tool.id],
  description: tool.description,
  keywords: [tool.label, ...(tool.id === 'scope-1-2-inventory' ? ['carbon', 'greenhouse gas', 'direct emissions', 'electricity'] : tool.id === 'scope-3-inventory' ? ['carbon', 'greenhouse gas', 'supply chain', 'value chain'] : tool.id === 'cbam-calculation' || tool.id === 'cbam-supplier-pack' ? ['carbon', 'border adjustment', 'embedded emissions'] : [])],
  accessibleLabel: tool.label.toLowerCase().includes( tool.tab.toLowerCase() ) ? tool.label : `${ tool.tab }: ${ tool.label }`,
  tabId: 'mc-tab-' + tool.id,
  panelId: 'mc-panel-' + tool.id,
  icon: <span className="pcs-material" aria-hidden="true">{ symbol( tool.icon ) }</span>,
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
  return readMatterCountTool(window.location.search);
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
    window.dispatchEvent(new Event(PUBLIC_CONTROL_SELECTION_EVENT));
    setVisited( previous => previous.has( id ) ? previous : new Set( [ ...previous, id ] ) );
    setActive( id );
  };

  const openTool = ( id: ToolId ) => {
    select( id );
    document.getElementById( 'mc-tab-' + id )?.focus({ preventScroll: true });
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
        <div className="mc-hero gl-no-print"><RotatingHero insideMain compact mobileFoundation ariaLabel={ PRODUCT_NAME }
          badgeLabel={ PRODUCT_NAME + ' by WECARE.DIGITAL' } frame="Understand your"
          words={ homeHeroWords(['Emissions','Energy','Footprint','Reporting']) }
          sub="Explore environmental measurements and sustainability records." /></div>
        <p className="mc-privacy">Free, no login. The tools run in your browser and nothing you enter leaves this device unless you sign in and choose to save a private copy. Results are estimates from your figures, not an audit or certification.</p>
        <section className="mc-paid gl-no-print" aria-labelledby="mc-paid-heading">
          <h2 id="mc-paid-heading">Environmental records support</h2>
          <p>Environmental records and sustainability support, offered as a paid service. The tools on this page stay free to use.</p>
          <ProductBuyBox slug="atmos-mattercount" />
        </section>
        <PublicControlShelf items={ TABS } activeTab={ active } onChange={ id => {
          const tool = MATTERCOUNT_TOOLS.find( item => item.id === id );
          if ( tool ) select( tool.id );
        } } searchLabel="Search tools" placeholder="Find a tool" ariaLabel="MatterCount tools" />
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
        .mc-page{max-width:var(--public-travel-measure);margin-inline:auto;padding:calc(var(--public-shell-header-height) + var(--public-hero-top)) var(--public-responsive-gutter) var(--public-card-padding);min-width:0}
        .mc-hero :global(.rh-shell){padding-top:0;min-height:0}
        .mc-hero :global(.rh-layout){padding:0 0 var(--public-hero-section-gap);max-width:none}
        .mc-privacy{margin:0 0 var(--public-card-padding);max-width:var(--public-reading-max);color:var(--public-muted);font-size:var(--public-supporting-size);line-height:1.5}
        .mc-paid{margin:0 0 var(--public-card-padding);max-width:var(--public-reading-max)}
        .mc-paid h2{margin:0 0 var(--space-2);color:var(--public-heading);font-size:var(--public-feature-heading-size);line-height:1.3}
        .mc-paid p{margin:0;color:var(--public-muted);font-size:var(--public-supporting-size);line-height:1.5}
        h1{margin:0 0 var(--space-2);color:var(--public-heading);font-size:var(--public-section-size);line-height:var(--public-section-leading)}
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
        @media print{
          h1,.mc-privacy{display:none}
          .mc-page{padding:0;max-width:none}
        }
      `}</style>
    </>
  );
}
