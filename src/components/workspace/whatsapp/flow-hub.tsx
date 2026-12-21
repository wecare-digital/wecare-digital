import NextImage from 'next/image';
import { useCallback } from 'react';
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React, { useState, useEffect, useMemo } from 'react';
import * as api from '../../../api/client';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import Spinner from '../../../components/ui/Spinner';
import Select, { type SelectOption } from '../../../components/ui/Select';
import Table from '../../../components/ui/Table';
import { StatusBadge, MaskedPhone } from '../../../components/wa';
import MaybeLayout from '../../../components/MaybeLayout';
import FlowFunnel from './flow-funnel';
import { CANONICAL_CONTRACTS, contractForFlowId } from '../../../lib/canonicalFlows';
import { approvedFlowAsset, approvedFlowCount, approvedFlowOrder } from '../../../lib/whatsappFlowAssets';
import { WHATSAPP_PHONES } from '../../../config/constants';
import { useUserRole } from '../../../hooks/useUserRole';
import { staffReferralResponse } from '../../../lib/staffReferralResponse';
import { staffWebsiteRequestDetail } from '../../../lib/staffWebsiteRequest';
import Checkbox from '../../ui/Checkbox';

import Button from '../../../components/ui/Button';
interface FlowHubProps {
  signOut?: () => void;
  user?: any;
  embedded?: boolean;
  responsesOnly?: boolean;
}

const FLOW_TYPES = [ 'form_submit', 'order_management', 'interactive', 'data_collection', 'payment', 'booking', 'feedback' ];
const PAYMENT_STATUSES = [ 'none', 'pending', 'captured', 'failed', 'refunded' ];
const ENTRY_MODES = [ 'keyword_interactive', 'payment_template', 'internal_event', 'manual', 'none' ];
const SUBMISSION_STATUSES = [ 'open', 'in_progress', 'resolved', 'closed', 'cancelled' ];

const FLOW_TYPE_OPTIONS: SelectOption[] = FLOW_TYPES.map( t => ( { value: t, label: t } ) );
const ENTRY_MODE_OPTIONS: SelectOption[] = ENTRY_MODES.map( value => ( {
  value,
  label: value === 'keyword_interactive' ? 'Keyword → native Flow' : value === 'payment_template' ? 'Payment → approved template' : value === 'internal_event' ? 'Internal event' : value === 'manual' ? 'Manual staff send' : 'Template or service route (no keyword)',
} ) );
const REGISTRY_STATUS_OPTIONS: SelectOption[] = [
  { value: 'DRAFT', label: 'DRAFT' },
  { value: 'PUBLISHED', label: 'PUBLISHED' },
  { value: 'DEPRECATED', label: 'DEPRECATED' },
];
/** The leading '' row is the placeholder ROW the old `<option value="">` was. */
const SUBMISSION_STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'All Statuses' },
  ...SUBMISSION_STATUSES.map( s => ( { value: s, label: s } ) ),
];
const PAYMENT_STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: '', label: 'All Payment' },
  ...PAYMENT_STATUSES.map( s => ( { value: s, label: s } ) ),
];
/** Layout only: the filter rows are flex, and the trigger shows the SELECTED label. */
const FILTER_SELECT_STYLE: React.CSSProperties = { flex: '0 1 220px', minWidth: 0 };
/** Defaults for a NEW registry row; editing an existing row starts from the stored row. */
const NEW_REGISTRY_ROW: Partial<api.FlowRegistryItem> = {
  flowType: 'form_submit', status: 'DRAFT', flowVersion: '7.3', dataApiVersion: '4.0',
  entryMode: 'none', requiresPayment: false, paymentAmount: 0, submissionPrefix: 'WD',
};

function FlowHubPageBody ( { embedded, responsesOnly = false }: FlowHubProps ) {
  const { toast, feedback } = useInlineNotice();
  const { role, loading: roleLoading } = useUserRole();
  const internalStaff = !roleLoading && ( role === 'Admin' || role === 'Operator' || role === 'Viewer' );
  // Registry Meta status is populated only by a verified provider sync.
  const [ activeTab, setActiveTab ] = useState<'registry' | 'submissions' | 'payments' | 'stats' | 'journey'>( responsesOnly ? 'submissions' : 'registry' );

  // Registry state
  const [ registry, setRegistry ] = useState<api.FlowRegistryItem[]>( [] );
  const [ registryLoading, setRegistryLoading ] = useState( false );
  const [ metaSyncing, setMetaSyncing ] = useState( false );
  // Current approved inventory includes drafts. Historical rows remain in the original registry for submission filters.
  const visibleRegistry = registry.filter( f => f.status !== 'DEPRECATED' && !!approvedFlowAsset( String( f.flowId || '' ) ) )
    .sort( ( a, b ) => approvedFlowOrder( a.flowId ) - approvedFlowOrder( b.flowId ) );

  // Submissions state
  const [ submissions, setSubmissions ] = useState<api.FlowSubmissionItem[]>( [] );
  const [ subsLoading, setSubsLoading ] = useState( false );
  const [ subsFlowFilter, setSubsFlowFilter ] = useState( () =>
    typeof window !== 'undefined' && new URLSearchParams( window.location.search ).get( 'flow' ) === 'F009'
      ? CANONICAL_CONTRACTS.flight_search.flowCode : '' );
  const [ subsStatusFilter, setSubsStatusFilter ] = useState( '' );
  const [ subsPaymentFilter, setSubsPaymentFilter ] = useState( '' );
  const [ flightTarget, setFlightTarget ] = useState( () => subsFlowFilter === 'WD-F009-FLIGHT'
    ? new URLSearchParams( window.location.search ).get( 'submission' ) || '' : '' );
  const [ flightQuery, setFlightQuery ] = useState( '' );
  const [ expandedSub, setExpandedSub ] = useState<string | null>( flightTarget || null );
  const flightFilter = subsFlowFilter === 'WD-F009-FLIGHT';
  const rows = flightFilter ? submissions.filter( s =>
    ( !subsStatusFilter || s.status === subsStatusFilter ) &&
    ( !subsPaymentFilter || s.paymentStatus === subsPaymentFilter ) &&
    [ s.submissionId, s.senderName, s.formData ].join( ' ' ).toLowerCase().includes( flightQuery.trim().toLowerCase() )
  ) : submissions;

  // Stats state
  const [ stats, setStats ] = useState<api.FlowSubmissionStats | null>( null );
  const [ statsLoading, setStatsLoading ] = useState( false );
  const [ statsFlowFilter, setStatsFlowFilter ] = useState( '' );

  // Customer Journey state
  const [ journeyPhone, setJourneyPhone ] = useState( '' );
  const [ journey, setJourney ] = useState<api.CustomerJourney | null>( null );
  const [ journeyLoading, setJourneyLoading ] = useState( false );

  // SLA check state
  const [ slaRunning, setSlaRunning ] = useState( false );
  const [ slaResult, setSlaResult ] = useState<any>( null );

  // CSV export state
  const [ exporting, setExporting ] = useState( false );

  /* Derived from the FETCHED registry, so memoised on it rather than rebuilt inline. Shared by
     the submissions filter and the stats filter, which listed the same flows. */
  const flowFilterOptions: SelectOption[] = useMemo( () => {
    const options: SelectOption[] = [ { value: '', label: 'All Flows' } ];
    const seen = new Set<string>();
    for ( const f of registry )
    {
      if ( !f.flowCode || seen.has( f.flowCode ) ) continue;
      seen.add( f.flowCode );
      options.push( { value: f.flowCode, label: `${ f.flowCode } — ${ f.flowName }` } );
    }
    // Native submissions remain discoverable even without a synchronized Meta registry.
    // These are record filters, not attestations that a provider asset is currently published.
    for ( const contract of Object.values( CANONICAL_CONTRACTS ) ) {
      if ( !seen.has( contract.flowCode ) ) {
        seen.add( contract.flowCode );
        options.push( { value: contract.flowCode, label: `${ contract.flowCode } — ${ contract.label }` } );
      }
    }
    // Rows written before a Flow's canonical code stay filterable under their old code.
    for ( const contract of Object.values( CANONICAL_CONTRACTS ) )
      for ( const legacy of contract.legacyFlowCodes )
        if ( !seen.has( legacy ) )
        {
          seen.add( legacy );
          options.push( { value: legacy, label: `${ legacy } — ${ contract.flowNumber } ${ contract.label } (earlier rows)` } );
        }
    for ( const [ value, label ] of [ ['01.WD_SR', 'Submit Request'], ['WD_AMEND', 'Request Amendment'], ['WD-PU', 'Pickup Request'], ['shipments', 'Track'] ] ) {
      if ( !seen.has( value ) ) { seen.add( value ); options.push( { value, label: value + ' — ' + label } ); }
    }
    return options;
  }, [ registry ] );

  // Register flow form
  const [ showRegForm, setShowRegForm ] = useState( false );
  const [ regForm, setRegForm ] = useState<Partial<api.FlowRegistryItem>>( { ...NEW_REGISTRY_ROW } );

  const loadRegistry = useCallback( async () => {
    setRegistryLoading( true );
    try { setRegistry( await api.listFlowRegistry( true ) ); }
    catch ( e ) { console.error( e ); toast.error( 'Failed to load flow registry' ); }
    finally { setRegistryLoading( false ); }
  }, [toast] );

  const syncMeta = async () => {
    setMetaSyncing( true );
    try {
      const response = await api.syncFlows( WHATSAPP_PHONES.primary.wabaId );
      if ( !response?.success ) throw new Error( typeof response?.error === 'string' ? response.error : 'Meta sync failed' );
      toast.success( `Live Meta status synchronized for ${ response.synced ?? 0 } retained Flows` );
      await loadRegistry();
    } catch ( e: any ) {
      toast.error( e?.message || 'Failed to synchronize Meta status' );
    } finally {
      setMetaSyncing( false );
    }
  };

  const loadSubmissions = useCallback( async () => {
    setSubsLoading( true );
    try
    {
      const result = await api.listFlowSubmissionsResult( {
        flightSubmission: flightTarget || undefined,
        flowCode: subsFlowFilter || undefined,
        status: subsStatusFilter || undefined,
        paymentStatus: subsPaymentFilter || undefined,
      } );
      if ( !result.ok ) throw new Error( 'Submission read failed' );
      setSubmissions( result.data?.submissions || [] );
    } catch { setSubmissions( [] ); toast.error( 'Failed to load submissions' ); }
    finally { setSubsLoading( false ); }
  }, [flightTarget, subsFlowFilter, subsPaymentFilter, subsStatusFilter, toast] );

  const loadStats = useCallback( async () => {
    setStatsLoading( true );
    try { setStats( await api.getFlowSubmissionStats( statsFlowFilter || undefined ) ); }
    catch ( e ) { console.error( e ); }
    finally { setStatsLoading( false ); }
  }, [statsFlowFilter] );

  useEffect( () => scheduleRequest( () => { if ( !responsesOnly ) loadRegistry(); } ), [loadRegistry, responsesOnly] );
  useEffect( () => scheduleRequest( () => { if ( activeTab === 'submissions' ) loadSubmissions(); } ), [activeTab, subsFlowFilter, subsStatusFilter, subsPaymentFilter, flightTarget, loadSubmissions] );
  useEffect( () => scheduleRequest( () => { if ( activeTab === 'stats' || activeTab === 'payments' ) loadStats(); } ), [activeTab, loadStats, statsFlowFilter] );

  const loadJourney = async () => {
    if ( !journeyPhone ) { toast.error( 'Enter a phone number' ); return; }
    setJourneyLoading( true );
    try { setJourney( await api.getCustomerJourney( journeyPhone ) ); }
    catch ( e ) { console.error( e ); toast.error( 'Failed to load journey' ); }
    finally { setJourneyLoading( false ); }
  };

  const handleSlaCheck = async () => {
    setSlaRunning( true );
    try { const r = await api.runSlaCheck(); setSlaResult( r ); toast.success( 'SLA check complete' ); }
    catch ( e ) { console.error( e ); toast.error( 'SLA check failed' ); }
    finally { setSlaRunning( false ); }
  };

  const handleExportCsv = async () => {
    setExporting( true );
    try
    {
      const csv = await api.exportSubmissionsCsv( { flowCode: subsFlowFilter || undefined, paymentStatus: subsPaymentFilter || undefined } );
      if ( csv )
      {
        const blob = new Blob( [ csv ], { type: 'text/csv' } );
        const url = URL.createObjectURL( blob );
        const a = document.createElement( 'a' );
        a.href = url; a.download = `flow-submissions-${new Date().toISOString().slice( 0, 10 )}.csv`;
        a.click(); URL.revokeObjectURL( url );
        toast.success( 'CSV exported' );
      }
    } catch ( e ) { console.error( e ); toast.error( 'Export failed' ); }
    finally { setExporting( false ); }
  };

  /** Load an existing row into the form. The server merges the save into the stored row. */
  const editFlow = ( f: api.FlowRegistryItem ) => {
    setRegForm( { ...f } );
    setShowRegForm( true );
  };

  const handleRegisterFlow = async () => {
    if ( !regForm.flowId || !regForm.flowCode || !regForm.flowName )
    {
      toast.error( 'Flow ID, Code, and Name are required' ); return;
    }
    // Mirrors of the server rules (lambda_utils.flow_launch), for an immediate explanation.
    // The server re-checks the merged row and is the authority.
    const template = regForm.entryMode === 'payment_template' ? ( regForm.entryTemplateName || '' ).trim() : '';
    if ( regForm.entryMode === 'payment_template' && !template )
    {
      toast.error( 'Payment-template Flows require an approved Meta template name.' ); return;
    }
    if ( regForm.entryMode === 'payment_template' && !regForm.requiresPayment )
    {
      toast.error( 'Payment-template Flows must be marked Requires Payment.' ); return;
    }
    if ( regForm.entryMode === 'keyword_interactive' && regForm.requiresPayment )
    {
      toast.error( 'Keyword-native Flows cannot be payment-gated. Use Payment → approved template or Internal event.' ); return;
    }
    const contract = contractForFlowId( regForm.flowId );
    if ( contract && ( regForm.entryMode !== contract[ 1 ].entryMode || regForm.flowCode !== contract[ 1 ].flowCode
      || !!regForm.requiresPayment !== contract[ 1 ].requiresPayment ) )
    {
      toast.error( `${ contract[ 1 ].flowNumber } ${ contract[ 1 ].label } uses code ${ contract[ 1 ].flowCode }, entry ${ contract[ 1 ].entryMode } and no payment. Manage it from Auto response → Subscribe.` );
      return;
    }
    // Only the payment-template mode carries a template; a hidden leftover value is dropped.
    const result = await api.upsertFlowRegistry( { ...regForm, entryTemplateName: template } );
    if ( result.ok ) { toast.success( 'Flow registry saved' ); setShowRegForm( false ); loadRegistry(); }
    else toast.error( result.failure.kind === 'forbidden' ? 'Changing FlowRegistry requires the Admin role.' : result.failure.message );
  };

  const formatPaise = ( p: number ) => `₹${( p / 100 ).toFixed( 0 )}`;
  const formatDate = ( ts: number ) => ts ? new Date( ts * 1000 ).toLocaleString( 'en-IN' ) : '—';
  const statusColor = ( s: string ) => {
    const m: Record<string, string> = { open: '#3b82f6', in_progress: '#6b7280', resolved: '#10b981', closed: 'var(--text-muted)', cancelled: '#52635a' };
    return m[ s ] || 'var(--text-muted)';
  };
  const payColor = ( s: string ) => {
    const m: Record<string, string> = { none: '#9ca3af', pending: '#6b7280', captured: '#10b981', failed: '#52635a', refunded: '#8b5cf6' };
    return m[ s ] || '#9ca3af';
  };

  return (
    <div style={ { padding: embedded ? 0 : '1.5rem' } }>
        { feedback }
      { !embedded && <h2 style={ { marginBottom: '1rem' } }>Flows Hub</h2> }

      {/* The dedicated Responses route is read-only. Registry and operational actions stay in the existing full hub. */}
      { !responsesOnly && <div style={ { display: 'flex', gap: '0.5rem', marginBottom: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' } }>
        { ( [ 'registry', 'submissions', 'payments', 'stats', 'journey' ] as const ).map( tab => (
          <Button variant={ activeTab === tab ? 'primary' : 'secondary' } size="sm" key={ tab } onClick={ () => setActiveTab( tab ) }>
            { tab === 'registry' ? 'Registry' : tab === 'submissions' ? 'Submissions' : tab === 'payments' ? 'Payments' : tab === 'stats' ? 'Analytics' : 'Journey' }
          </Button>
        ) ) }
      </div> }

      {/* Registry Tab */ }
      { activeTab === 'registry' && (
        <div>
          <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' } }>
            <span style={ { fontSize: '0.85rem', color: 'var(--text-muted)' } }>{ visibleRegistry.length } of { approvedFlowCount } approved customer Flows</span>
            <div style={ { display: 'flex', gap: '0.5rem' } }>
              <Button variant="secondary" size="sm" type="button" onClick={ syncMeta } disabled={ metaSyncing || registryLoading }>
                { metaSyncing ? 'Syncing Meta...' : 'Sync live Meta status' }
              </Button>
              <Button variant="secondary" size="sm" type="button" onClick={ loadRegistry } disabled={ registryLoading }>
                { registryLoading ? 'Loading...' : 'Refresh' }
              </Button>
            </div>
          </div>

          { showRegForm && (
            <div style={ { background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1rem', marginBottom: '1rem' } }>
              <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem', fontSize: '0.8rem' } }>
                <div data-public-integrated-field="">
                  <label style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Flow ID (Meta)</label>
                  <input type="text" value={ regForm.flowId || '' } readOnly aria-label="Retained Meta Flow ID" data-public-ui="" />
                </div>
                <label data-public-integrated-field="">
                  <span style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Flow Code</span>
                  <input type="text" value={ regForm.flowCode || '' } onChange={ e => setRegForm( { ...regForm, flowCode: e.target.value } ) }
                    placeholder="01.WD_SR" data-public-ui="" data-public-neutral-placeholder="" />
                </label>
                <label data-public-integrated-field="">
                  <span style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Flow Name</span>
                  <input type="text" value={ regForm.flowName || '' } onChange={ e => setRegForm( { ...regForm, flowName: e.target.value } ) }
                    placeholder="Submit Request" data-public-ui="" data-public-neutral-placeholder="" />
                </label>
                <div>
                  <label style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Flow Type</label>
                  <Select ariaLabel="Flow Type" value={ regForm.flowType || '' }
                    onChange={ v => setRegForm( { ...regForm, flowType: v } ) }
                    options={ FLOW_TYPE_OPTIONS } />
                </div>
                <label data-public-integrated-field="">
                  <span style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>WABA ID</span>
                  <input type="text" value={ regForm.wabaId || '' } onChange={ e => setRegForm( { ...regForm, wabaId: e.target.value } ) }
                    placeholder="2094615664435155" data-public-ui="" data-public-neutral-placeholder="" />
                </label>
                <label data-public-integrated-field="">
                  <span style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Submission Prefix</span>
                  <input type="text" value={ regForm.submissionPrefix || '' } onChange={ e => setRegForm( { ...regForm, submissionPrefix: e.target.value } ) }
                    placeholder="WD-SR" data-public-ui="" data-public-neutral-placeholder="" />
                </label>
                <div>
                  <label style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Status</label>
                  <Select ariaLabel="Status" value={ regForm.status || 'DRAFT' }
                    onChange={ v => setRegForm( { ...regForm, status: v } ) }
                    options={ REGISTRY_STATUS_OPTIONS } />
                </div>
                <div>
                  <label style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Entry mode</label>
                  <Select ariaLabel="Entry mode" value={ regForm.entryMode || 'none' }
                    onChange={ v => setRegForm( { ...regForm, entryMode: v } ) }
                    options={ ENTRY_MODE_OPTIONS } />
                </div>
                <label data-public-integrated-field="">
                  <span style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Entry template</span>
                  <input type="text" value={ regForm.entryTemplateName || '' }
                    onChange={ e => setRegForm( { ...regForm, entryTemplateName: e.target.value } ) }
                    disabled={ regForm.entryMode !== 'payment_template' }
                    placeholder={ regForm.entryMode === 'payment_template' ? 'Approved Meta template name' : 'Not used for this entry mode' } data-public-ui="" data-public-neutral-placeholder="" />
                </label>
                <div>
                  <label style={ { display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.2rem' } }>
                    <Checkbox checked={ regForm.requiresPayment || false }
                      onChange={ e => setRegForm( { ...regForm, requiresPayment: e.target.checked } ) } />
                    Requires Payment
                  </label>
                </div>
                { regForm.requiresPayment && (
                  <label data-public-integrated-field="">
                    <span style={ { display: 'block', marginBottom: '0.25rem', fontWeight: 500 } }>Amount (paise)</span>
                    <input type="number" value={ regForm.paymentAmount || 0 }
                      onChange={ e => setRegForm( { ...regForm, paymentAmount: parseInt( e.target.value ) || 0 } ) } data-public-ui="" />
                  </label>
                ) }
              </div>
              <div style={ { marginTop: '0.75rem', display: 'flex', gap: '0.5rem' } }>
                <Button variant="primary" size="sm" onClick={ handleRegisterFlow }>
                  Save
                </Button>
                <Button variant="ghost" size="sm" onClick={ () => setShowRegForm( false ) }>
                  Cancel
                </Button>
              </div>
            </div>
          ) }

          { registryLoading && <div style={ { textAlign: 'center', padding: '2rem' } }><Spinner size="lg" /></div> }

          { !registryLoading && visibleRegistry.length > 0 && (
            <div style={ { overflowX: 'auto' } }>
              <Table<any> ariaLabel="Flow registry" keyField="flowId" data={ visibleRegistry } columns={ [
                  { key: 'flowCode', header: 'Code', render: ( f: any ) => <span style={ { fontFamily: 'monospace', fontWeight: 600 } }>{ f.flowCode }</span> },
                  { key: 'flowName', header: 'Name' },
                  { key: 'displaySku', header: 'SKU / Ref', render: ( f: any ) => {
                    const asset = approvedFlowAsset( String( f.flowId || '' ) );
                    return asset ? <span style={ { fontFamily: 'monospace', whiteSpace: 'nowrap' } }>{ asset.skuKind === 'reference' ? 'REF: ' : '' }{ asset.displaySku }</span> : '—';
                  } },
                  { key: 'flowType', header: 'Type', render: ( f: any ) => <span style={ { background: '#e0e7ff', color: '#3730a3', padding: '2px 8px', borderRadius: '9999px', fontSize: '0.7rem' } }>{ f.flowType }</span> },
                  { key: 'flowVersion', header: 'Version', render: ( f: any ) => <span style={ { fontFamily: 'monospace' } }>{ f.flowVersion || '—' }</span> },
                  { key: 'status', header: 'Registry', render: ( f: any ) => <StatusBadge status={ f.status } /> },
                  { key: 'metaStatus', header: 'Meta', render: ( f: any ) => f.metaStatus ? <StatusBadge status={ f.metaStatus } /> : <span style={ { color: 'var(--text-muted)' } }>Not synced</span> },
                  { key: 'templates', header: 'Templates', render: ( f: any ) => (
                    <div style={ { minWidth: '180px', fontSize: '0.75rem' } }>
                      { f.templateFlowMappings?.length ? f.templateFlowMappings.map( ( mapping: any ) => (
                        <div key={ mapping.templateId } style={ { marginBottom: '0.35rem' } }>
                          <div style={ { fontWeight: 600 } }>{ mapping.templateName }</div>
                          <div style={ { fontFamily: 'monospace', color: 'var(--text-muted)', fontSize: '0.7rem' } }>{ mapping.templateId }</div>
                        </div>
                      ) ) : <span style={ { color: 'var(--text-muted)' } }>No Flow-button template</span> }
                    </div>
                  ) },
                  { key: 'entry', header: 'Entry', render: ( f: any ) => (
                    <>
                      <div style={ { fontWeight: 600 } }>{ f.status === 'DRAFT' ? 'Not activated' : f.entryMode === 'none' ? 'Template / service route' : f.entryMode || 'none' }</div>
                      { f.entryTemplateName && <div style={ { color: 'var(--text-muted)', fontSize: '0.7rem' } }>{ f.entryTemplateName }</div> }
                    </>
                  ) },
                  { key: 'payment', header: 'Payment', render: ( f: any ) => f.requiresPayment ? ( f.paymentAmount ? formatPaise( f.paymentAmount ) : 'Catalog-priced' ) : '—' },
                  { key: 'flowId', header: 'Flow ID', render: ( f: any ) => <span style={ { fontFamily: 'monospace', fontSize: '0.7rem', color: 'var(--text-muted)' } }>{ f.flowId }</span> },
                  { key: 'updatedAt', header: 'Last change', render: ( f: any ) => <span style={ { fontSize: '0.7rem', color: 'var(--text-muted)' } }>{ f.updatedAt ? formatDate( f.updatedAt ) : '—' }{ f.updatedBy ? ` · ${ f.updatedBy }` : '' }</span> },
                  { key: 'actions', header: 'Actions', render: ( f: any ) => (
                    <Button variant="secondary" size="sm" type="button" onClick={ () => editFlow( f ) } aria-label={ `Edit ${ f.flowCode || f.flowId }` }>
                      Edit
                    </Button>
                  ) },
                ] } />
            </div>
          ) }

          { !registryLoading && visibleRegistry.length === 0 && (
            <div style={ { textAlign: 'center', padding: '3rem', color: '#9ca3af' } }>
              No retained customer Flows are registered. Confirm canonical IDs and Meta status.
            </div>
          ) }
        </div>
      ) }

      {/* Submissions Tab */ }
      { activeTab === 'submissions' && (
        <div>
          <div style={ { display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' } }>
            <Select ariaLabel="Filter by flow" value={ subsFlowFilter }
              onChange={ v => { setFlightTarget( '' ); setSubsFlowFilter( v ); } }
              options={ flowFilterOptions } style={ FILTER_SELECT_STYLE } />
            { flightFilter && <input aria-label="Search loaded flight responses" placeholder="Search loaded flights" value={ flightQuery } onChange={ e => setFlightQuery( e.target.value ) } /> }
            { flightTarget && <button type="button" onClick={ () => setFlightTarget( '' ) }>All flight searches</button> }
            <Select ariaLabel="Filter by status" value={ subsStatusFilter }
              onChange={ v => setSubsStatusFilter( v ) }
              options={ SUBMISSION_STATUS_FILTER_OPTIONS } style={ FILTER_SELECT_STYLE } />
            <Select ariaLabel="Filter by payment status" value={ subsPaymentFilter }
              onChange={ v => setSubsPaymentFilter( v ) }
              options={ PAYMENT_STATUS_FILTER_OPTIONS } style={ FILTER_SELECT_STYLE } />
            <Button variant="secondary" size="sm" onClick={ loadSubmissions } disabled={ subsLoading }>
              { subsLoading ? 'Loading...' : 'Refresh' }
            </Button>
            { !responsesOnly && <Button variant="secondary" size="sm" onClick={ handleExportCsv } disabled={ exporting }>
              { exporting ? 'Exporting...' : '📥 CSV' }
            </Button> }
            { !responsesOnly && <Button variant="secondary" size="sm" onClick={ handleSlaCheck } disabled={ slaRunning }>
              { slaRunning ? 'Running...' : '⏰ SLA Check' }
            </Button> }
            { slaResult && (
              <span style={ { fontSize: '0.75rem', color: 'var(--text-muted)', alignSelf: 'center' } }>
                Auto-assigned: { slaResult?.actions?.auto_assigned || 0 }, Escalated: { slaResult?.actions?.escalated || 0 }, Overdue: { slaResult?.actions?.overdue_payments || 0 }
              </span>
            ) }
            <span style={ { fontSize: '0.8rem', color: 'var(--text-muted)', alignSelf: 'center' } }>{ rows.length } results</span>
          </div>

          { subsLoading && <div style={ { textAlign: 'center', padding: '2rem' } }><Spinner size="lg" /></div> }

          { !subsLoading && rows.length > 0 && (
            <div style={ { overflowX: 'auto' } }>
              <Table<any> ariaLabel="Flow submissions" keyField="submissionId" data={ rows } onRowClick={ ( s: any ) => setExpandedSub( expandedSub === s.submissionId ? null : s.submissionId ) }
                renderExpandedRow={ ( s: any ) => {
                  const isOpen = expandedSub === s.submissionId;
                  if ( !isOpen ) return null;
                  const d = s as any;
                  const referral = isOpen && internalStaff ? staffReferralResponse( s ) : null;
                  const websiteRequest = isOpen && internalStaff ? staffWebsiteRequestDetail( s ) : null;
                  const attachments: any[] = Array.isArray( d.attachments ) ? d.attachments : [];
                  const addrParts = [ d.shippingAddress || d.addressLine1, d.landmark, d.city, d.state, d.postalCode || d.pin ]
                    .filter( Boolean );
                  return (
                    <>
                              <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 24px', fontSize: '0.78rem' } }>
                                <div><b>Request ID:</b> { d.requestId || s.submissionNumber || '—' }</div>
                                <div><b>Customer:</b> { d.customerName || '—' }</div>
                                <div><b>Channel:</b> { s.channel === 'website' ? 'Website' : s.channel === 'whatsapp' ? 'WhatsApp' : s.channel === 'staff' ? 'Staff' : '—' }</div>
                                <div style={ { gridColumn: '1 / -1' } }><b>Address:</b> { addrParts.length ? addrParts.join( ', ' ) : '—' }</div>
                                <div style={ { gridColumn: '1 / -1' } }><b>Description:</b> { d.description || '—' }</div>
                                <div><b>Preferred time:</b> { d.preferredTime || '—' }</div>
                                <div><b>Order #:</b> { d.orderNumber || d.referenceId || '—' }</div>
                              </div>
                              { websiteRequest && <dl style={ { marginTop: 10, display: 'grid', gap: 6, overflowWrap: 'anywhere' } }>
                                { websiteRequest.fields.map( field => <div key={ field.label }><dt><b>{ field.label }</b></dt><dd style={ { margin: 0, whiteSpace: 'pre-wrap' } }>{ field.value }</dd></div> ) }
                              </dl> }
                              { s.flowCode === CANONICAL_CONTRACTS.flight_search.flowCode &&
                                <div>
                                  <FlightDetails raw={ s.formData } />
                                  <p>Meta Flow ID at submission: { s.flowId || 'Not recorded' }</p>
                                  { ( role === 'Admin' || role === 'Operator' ) &&
                                    <Select ariaLabel="Flight request status" value={ s.status }
                                      options={ SUBMISSION_STATUS_FILTER_OPTIONS.slice( 1 ) }
                                      onChange={ async status => {
                                        try {
                                          const result = await api.updateSubmissionStatus( s.submissionId, status );
                                          if ( !result.updated ) throw new Error();
                                          await loadSubmissions();
                                        } catch { toast.error( 'Could not update flight status' ); }
                                      } } /> }
                                </div> }
                              { referral && <div style={ { marginTop: 10, display: 'grid', gap: 6, overflowWrap: 'anywhere' } }>
                                <div><b>Their name:</b> { referral.name }</div>
                                <div><b>WhatsApp number:</b> <MaskedPhone value={ referral.whatsapp } allowReveal={ role === 'Admin' } /></div>
                                <div><b>Tell us more:</b> { referral.details }</div>
                                <div><b>Permission to share their number:</b> Confirmed</div>
                                <div>Sharing permission is not marketing or messaging consent.</div>
                              </div> }
                              <div style={ { marginTop: 10 } }>
                                <b style={ { fontSize: '0.78rem' } }>Attachments { attachments.length ? `(${attachments.length})` : '' }:</b>
                                { attachments.length === 0 && <span style={ { color: '#9ca3af', fontSize: '0.75rem', marginLeft: 6 } }>none</span> }
                                <div style={ { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 } }>
                                  { attachments.map( ( a: any, i: number ) => {
                                    const url = typeof a === 'string' ? a : ( a.url || a.link || '' );
                                    const isImg = /\.(png|jpe?g|gif|webp)(\?|$)/i.test( url ) || ( a.type || '' ).startsWith( 'image' );
                                    return isImg
                                      ? <a key={ i } href={ url } target="_blank" rel="noreferrer"><NextImage unoptimized width={72} height={72} src={ url } alt="attachment" style={ { width: 72, height: 72, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)' } } /></a>
                                      : <a key={ i } href={ url } target="_blank" rel="noreferrer" style={ { fontSize: '0.75rem', color: '#7c3aed', textDecoration: 'underline' } }>{ ( a.filename || a.name || `File ${i + 1}` ) }</a>;
                                  } ) }
                                </div>
                              </div>
                    </>
                  );
                } }
                columns={ [
                  { key: 'phone', header: 'Phone', render: ( s: any ) => <span style={ { fontFamily: 'monospace' } }><MaskedPhone value={ s.phone } allowReveal /></span> },
                  { key: 'flowCode', header: 'Flow', render: ( s: any ) => <span style={ { background: '#e0e7ff', color: '#3730a3', padding: '1px 6px', borderRadius: '9999px', fontSize: '0.7rem' } }>{ s.flowCode }</span> },
                  { key: 'ref', header: 'Ref #', render: ( s: any ) => <span style={ { fontFamily: 'monospace', fontSize: '0.7rem' } }>{ ( s.requestId || s.submissionNumber ) || '—' }</span> },
                  { key: 'subject', header: 'Subject', render: ( s: any ) => s.subject || s.requestType || s.product || '—' },
                  { key: 'status', header: 'Status', render: ( s: any ) => <span style={ { color: statusColor( s.status ), fontWeight: 600, fontSize: '0.75rem' } }>{ s.status }</span> },
                  { key: 'paymentStatus', header: 'Payment', render: ( s: any ) => <span style={ { color: payColor( s.paymentStatus ), fontWeight: 600, fontSize: '0.75rem' } }>{ s.paymentStatus }</span> },
                  { key: 'paymentAmount', header: 'Amount', render: ( s: any ) => s.paymentAmount ? formatPaise( s.paymentAmount ) : '—' },
                  { key: 'waba', header: 'WABA', render: ( s: any ) => {
                    const ft = s.flowToken || '';
                    const wabaLabel = ft.includes( '-waba-2-' ) ? 'Phone 2' : ft.includes( '-waba-1-' ) ? 'Phone 1' : '—';
                    const wabaColor = ft.includes( '-waba-2-' ) ? '#7c3aed' : ft.includes( '-waba-1-' ) ? '#2563eb' : '#9ca3af';
                    return <span style={ { color: wabaColor, fontWeight: 600, fontSize: '0.7rem' } }>{ wabaLabel }</span>;
                  } },
                  { key: 'createdAt', header: 'Date', render: ( s: any ) => <span style={ { fontSize: '0.7rem', color: 'var(--text-muted)' } }>{ formatDate( s.createdAt ) }{ expandedSub === s.submissionId ? ' ▲' : ' ▼' }</span> },
                ] } />
            </div>
          ) }

          { !subsLoading && rows.length === 0 && (
            <div style={ { textAlign: 'center', padding: '3rem', color: '#9ca3af' } }>No submissions found.</div>
          ) }
        </div>
      ) }

      {/* Payments Tab */ }
      { activeTab === 'payments' && (
        <div>
          { statsLoading && <div style={ { textAlign: 'center', padding: '2rem' } }><Spinner size="lg" /></div> }
          { stats && (
            <>
              <div style={ { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', marginBottom: '1.5rem' } }>
                <div style={ { background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.5rem', padding: '1rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.5rem', fontWeight: 700, color: '#166534' } }>{ formatPaise( stats.capturedAmount ) }</div>
                  <div style={ { fontSize: '0.75rem', color: '#15803d' } }>Captured</div>
                </div>
                <div style={ { background: 'var(--warning-bg)', border: '1px solid var(--border-dark)', borderRadius: '0.5rem', padding: '1rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.5rem', fontWeight: 700, color: 'var(--warning)' } }>{ formatPaise( stats.pendingAmount ) }</div>
                  <div style={ { fontSize: '0.75rem', color: 'var(--warning)' } }>Pending</div>
                </div>
                <div style={ { background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.5rem', fontWeight: 700, color: '#374151' } }>{ stats.total }</div>
                  <div style={ { fontSize: '0.75rem', color: 'var(--text-muted)' } }>Total Submissions</div>
                </div>
                <div style={ { background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.5rem', fontWeight: 700, color: '#374151' } }>
                    { stats.byPaymentStatus?.captured || 0 }/{ ( stats.byPaymentStatus?.captured || 0 ) + ( stats.byPaymentStatus?.pending || 0 ) }
                  </div>
                  <div style={ { fontSize: '0.75rem', color: 'var(--text-muted)' } }>Conversion</div>
                </div>
              </div>

              <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' } }>
                <div style={ { background: '#fff', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1rem' } }>
                  <div style={ { fontWeight: 600, marginBottom: '0.5rem', fontSize: '0.85rem' } }>By Status</div>
                  { Object.entries( stats.byStatus ).map( ( [ k, v ] ) => (
                    <div key={ k } style={ { display: 'flex', justifyContent: 'space-between', padding: '0.25rem 0', fontSize: '0.8rem' } }>
                      <span style={ { color: statusColor( k ) } }>{ k }</span>
                      <span style={ { fontWeight: 600 } }>{ v }</span>
                    </div>
                  ) ) }
                </div>
                <div style={ { background: '#fff', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '1rem' } }>
                  <div style={ { fontWeight: 600, marginBottom: '0.5rem', fontSize: '0.85rem' } }>By Payment</div>
                  { Object.entries( stats.byPaymentStatus ).map( ( [ k, v ] ) => (
                    <div key={ k } style={ { display: 'flex', justifyContent: 'space-between', padding: '0.25rem 0', fontSize: '0.8rem' } }>
                      <span style={ { color: payColor( k ) } }>{ k }</span>
                      <span style={ { fontWeight: 600 } }>{ v }</span>
                    </div>
                  ) ) }
                </div>
              </div>
            </>
          ) }
        </div>
      ) }

      {/* Stats/Analytics Tab */ }
      { activeTab === 'stats' && (
        <div>
          <div style={ { display: 'flex', gap: '0.5rem', marginBottom: '1rem' } }>
            <Select ariaLabel="Filter by flow" value={ statsFlowFilter }
              onChange={ v => setStatsFlowFilter( v ) }
              options={ flowFilterOptions } style={ FILTER_SELECT_STYLE } />
            <Button variant="secondary" size="sm" onClick={ loadStats } disabled={ statsLoading }>
              { statsLoading ? 'Loading...' : 'Refresh' }
            </Button>
          </div>
          { statsLoading && <div style={ { textAlign: 'center', padding: '2rem' } }><Spinner size="lg" /></div> }
          { stats && !statsLoading && (
            <div style={ { fontSize: '0.85rem', color: '#374151' } }>
              <p>Total submissions: { stats.total }</p>
              <p>Captured revenue: { formatPaise( stats.capturedAmount ) }</p>
              <p>Pending revenue: { formatPaise( stats.pendingAmount ) }</p>
            </div>
          ) }
          { statsFlowFilter
            ? <div style={ { marginTop: '1rem' } }><FlowFunnel flowCode={ statsFlowFilter } days={ 7 } showDays /></div>
            : <p style={ { fontSize: '0.8rem', color: 'var(--text-muted)' } }>Choose a Flow to see its launch-to-COMPLETE funnel (recorded for Flows that report funnel stages, starting with F001).</p> }
        </div>
      ) }

      {/* Customer Journey Tab */ }
      { activeTab === 'journey' && (
        <div>
          <div style={ { display: 'flex', gap: '0.5rem', marginBottom: '1rem' } }>
            <input data-public-ui="" data-public-neutral-placeholder="" aria-label="Journey phone number" type="text" value={ journeyPhone } onChange={ e => setJourneyPhone( e.target.value ) }
              placeholder="Phone number (e.g. 919876543210)"
              onKeyDown={ e => e.key === 'Enter' && loadJourney() } />
            <Button variant="primary" size="sm" onClick={ loadJourney } disabled={ journeyLoading }>
              { journeyLoading ? 'Loading...' : 'View Journey' }
            </Button>
          </div>
          { journeyLoading && <div style={ { textAlign: 'center', padding: '2rem' } }><Spinner size="lg" /></div> }
          { journey && !journeyLoading && (
            <div>
              <div style={ { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.75rem', marginBottom: '1rem' } }>
                <div style={ { background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.5rem', padding: '0.75rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.25rem', fontWeight: 700 } }>{ journey.summary.totalSubmissions }</div>
                  <div style={ { fontSize: '0.7rem', color: 'var(--text-muted)' } }>Submissions</div>
                </div>
                <div style={ { background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '0.5rem', padding: '0.75rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.25rem', fontWeight: 700 } }>{ journey.summary.flowsCompleted.length }</div>
                  <div style={ { fontSize: '0.7rem', color: 'var(--text-muted)' } }>Flows Used</div>
                </div>
                <div style={ { background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.5rem', padding: '0.75rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.25rem', fontWeight: 700 } }>{ formatPaise( journey.summary.totalPaid ) }</div>
                  <div style={ { fontSize: '0.7rem', color: 'var(--text-muted)' } }>Total Paid</div>
                </div>
                <div style={ { background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '0.75rem', textAlign: 'center' } }>
                  <div style={ { fontSize: '1.25rem', fontWeight: 700 } }>{ journey.summary.totalInteractions }</div>
                  <div style={ { fontSize: '0.7rem', color: 'var(--text-muted)' } }>Interactions</div>
                </div>
              </div>
              { journey.contact && Object.keys( journey.contact ).length > 0 && (
                <div style={ { background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '0.5rem', padding: '0.75rem', marginBottom: '1rem', fontSize: '0.8rem' } }>
                  <div style={ { fontWeight: 600, marginBottom: '0.5rem' } }>Contact Profile</div>
                  <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.25rem' } }>
                    { journey.contact.name && <span>Name: { journey.contact.name }</span> }
                    { journey.contact.email && <span>Email: { journey.contact.email }</span> }
                    { journey.contact.city && <span>City: { journey.contact.city }</span> }
                    { journey.contact.pincode && <span>Pincode: { journey.contact.pincode }</span> }
                    { journey.contact.companyName && <span>Company: { journey.contact.companyName }</span> }
                  </div>
                </div>
              ) }
              { journey.submissions.length > 0 && (
                <div style={ { marginBottom: '1rem' } }>
                  <div style={ { fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.5rem' } }>Submissions ({ journey.submissions.length })</div>
                  <div style={ { overflowX: 'auto' } }>
                    <Table<any> ariaLabel="Journey submissions" keyField="submissionId" data={ journey.submissions } columns={ [
                        { key: 'flowCode', header: 'Flow', render: ( s: any ) => <span style={ { background: '#e0e7ff', color: '#3730a3', padding: '1px 6px', borderRadius: '9999px', fontSize: '0.7rem' } }>{ s.flowCode }</span> },
                        { key: 'submissionNumber', header: 'Ref', render: ( s: any ) => <span style={ { fontFamily: 'monospace', fontSize: '0.7rem' } }>{ s.submissionNumber || '—' }</span> },
                        { key: 'subject', header: 'Subject', render: ( s: any ) => s.subject || s.requestType || '—' },
                        { key: 'status', header: 'Status', render: ( s: any ) => <span style={ { color: statusColor( s.status ), fontWeight: 600, fontSize: '0.75rem' } }>{ s.status }</span> },
                        { key: 'paymentStatus', header: 'Payment', render: ( s: any ) => <span style={ { color: payColor( s.paymentStatus ), fontWeight: 600, fontSize: '0.75rem' } }>{ s.paymentStatus }</span> },
                        { key: 'createdAt', header: 'Date', render: ( s: any ) => <span style={ { fontSize: '0.7rem', color: 'var(--text-muted)' } }>{ formatDate( s.createdAt ) }</span> },
                      ] } />
                  </div>
                </div>
              ) }
              <div style={ { fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.5rem' } }>Flows Used: { journey.summary.flowsCompleted.join( ', ' ) || 'None' }</div>
            </div>
          ) }
          { !journey && !journeyLoading && (
            <div style={ { textAlign: 'center', padding: '3rem', color: '#9ca3af' } }>Enter a phone number to view the customer&apos;s complete flow journey.</div>
          ) }
        </div>
      ) }

      {/* The Version Health tab rendered here. Removed with its endpoint — see the
          note on the activeTab union above. */ }
    </div>
  );
}
/** Shell-only view of the props: not all six pages declare these. */
type AnyShellProps = { user?: unknown; signOut?: () => void };


/**
 * Standalone shell. This page renders no chrome of its own - it was written as an
 * embedded tab body - so as a live route it had no sidebar, no breadcrumb and no
 * back link, and the sidebar was the only way out. MaybeLayout renders children
 * bare when `embedded`, so every hub that embeds it is unaffected.
 */
const FlowHubPage: React.FC<FlowHubProps> = ( props ) => (
  <MaybeLayout embedded={ props.embedded } user={ ( props as AnyShellProps ).user }
    onSignOut={ ( props as AnyShellProps ).signOut }>
    <FlowHubPageBody { ...props } />
  </MaybeLayout>
);

export default FlowHubPage;


function FlightDetails ( { raw }: { raw: unknown } ) {
  if ( typeof raw !== 'string' || raw.length > 4096 ) return null;
  let form: Record<string, unknown>;
  try { form = JSON.parse( raw ); } catch { return null; }
  if ( typeof form?.itinerary !== 'string' || typeof form.trip !== 'string' || typeof form.cabin !== 'string' ) return null;
  return <div style={ { overflowWrap: 'anywhere' } }>
    <strong>{ String( form.trip ) } · { String( form.cabin ) }</strong>
    <p>{ String( form.itinerary ) }</p>
    <p>Adults { String( form.adults ) } · Children { String( form.children ) } · Lap infants { String( form.infants ) } · Seated infants { String( form.infant_seats ) }</p>
  </div>;
}
