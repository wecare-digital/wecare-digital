/**
 * F001 Subscribe control surface (WD-F001-SUBSCRIBE-PROFILE).
 *
 * One place where staff can see what launches F001, who may launch it, what it reads, writes
 * and protects, what the customer and staff see, its history and its health, and change the
 * parts that are meant to change without a deploy: manual Subscribe message copy, the
 * opening/confirmation copy, the FlowRegistry row and approved form content.
 *
 * Every launch rule is enforced server-side (lambda_utils.flow_launch); this page shows the
 * server's own decision from /wa-business/flow-launch-status rather than recomputing it.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Button from '../../ui/Button';
import WorkspaceSearchField from '../../ui/WorkspaceSearchField';
import FieldFeedbackFrame from '../../ui/FieldFeedback';
import Table from '../../ui/Table';
import * as api from '../../../api/client';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useConfirm } from '../../../contexts/ConfirmContext';
import ConsentPanel from '../customers/ConsentPanel';
import FlowFunnel from './flow-funnel';
import { CANONICAL_FLOWS, CANONICAL_CONTRACTS } from '../../../lib/canonicalFlows';

import { approvedFlowAssets } from '../../../lib/whatsappFlowAssets';

const CAPABILITY = 'subscribe';
const CONTRACT = CANONICAL_CONTRACTS[ CAPABILITY ];
const FLOW = CANONICAL_FLOWS[ CAPABILITY ];
const F001_FLOW_ID = FLOW.flowId || '';
const CONFIG_KEY = 'subscribe_messages_config';
const ENDPOINT = 'https://wecare.digital/api/wa-business/flow-data';
const FLOW_HUB_LINK = '/ws/operations/communications?view=manage&section=flows';
/**
 * The F001 field contract: Flow field -> backend key -> canonical Contact field, where the
 * prefill comes from, whether the customer may change it, the server-side validation, who
 * owns the value, whether approval is needed and where staff see it.
 */
const FIELD_CONTRACT: readonly ( readonly [ string, string, string, string, string, string, string, string, string ] )[] = [
  [ 'Full name', 'full_name', 'name', 'Contact row', 'Yes', 'Required, max 200, no control characters', 'Customer-declared', 'No', 'Inbox profile, Customers' ],
  [ 'WhatsApp username', 'username', 'profileUsername', 'Contact row', 'Yes', 'Optional, max 50', 'Customer-declared; never the Meta username', 'No', 'Inbox "WECARE.DIGITAL profile name"' ],
  [ 'Organization', 'company_name', 'companyName', 'Contact row', 'Yes', 'Optional, max 200', 'Customer-declared', 'No', 'Inbox profile, Customers' ],
  [ 'Job title', 'designation', 'designation', 'Contact row', 'Yes', 'Optional, max 200', 'Customer-declared', 'No', 'Inbox profile, Customers' ],
  [ 'Street address', 'address_line1', 'checkoutDeliveryAddress.addressLine1', 'Saved address', 'Yes', 'Required, max 200 (website validator)', 'Customer-declared', 'No', 'Inbox address' ],
  [ 'Apartment / suite / unit', 'address_line2', 'checkoutDeliveryAddress.addressLine2', 'Saved address', 'Yes', 'Optional, max 200', 'Customer-declared', 'No', 'Inbox address' ],
  [ 'Landmark / neighborhood', 'locality', 'checkoutDeliveryAddress.locality', 'Saved address', 'Yes', 'Optional, max 100', 'Customer-declared', 'No', 'Inbox address' ],
  [ 'City', 'city', 'checkoutDeliveryAddress.city', 'Saved address', 'Yes', 'Required, max 100', 'Customer-declared', 'No', 'Inbox address' ],
  [ 'State / region', 'state', 'checkoutDeliveryAddress.state', 'Saved address', 'Yes', 'Required, max 100', 'Customer-declared', 'No', 'Inbox address' ],
  [ 'Postal code', 'postal_code', 'checkoutDeliveryAddress.postalCode', 'Saved address', 'Yes', 'Required, max 100, any country', 'Customer-declared', 'No', 'Inbox address' ],
  [ 'Country', 'country', 'checkoutDeliveryAddress.country / countryCode', 'Saved ISO code; India for new', 'Yes', 'One of 195 listed countries; ISO code set by the server', 'Customer-declared', 'No', 'Inbox address' ],
  [ 'Linked WhatsApp number', 'phone_number', 'phone', 'Server-issued session', 'No', 'Display only; never read as identity', 'WhatsApp-verified identity', 'Never written', 'Inbox identity' ],
  [ 'Customer ID', 'customer_id', 'customerUuid (shown as C-…)', 'Contact row', 'No', 'Display only', 'Server-minted once', 'Never written', 'Inbox identity' ],
  [ '(hidden) revision guard', 'profile_revision, updated_at', 'subscribeProfileRevision, updatedAt', 'Contact row', 'No', 'Must match the row at save', 'System', '—', '—' ],
  [ '(not in Flow) Meta username, BSUID', '—', 'username, bsuid, parentBsuid', '—', 'No', '—', 'Meta', 'Never written', 'Inbox identity' ],
  [ '(not in Flow) Retention lock', '—', 'locked, lockedReason', '—', 'No', 'Not an edit freeze: locked and paid customers still save', 'System', 'Never written', 'Customers' ],
  [ '(not in Flow) Consent', '—', 'consentLedger, optIn*, allowlist*', '—', 'No', 'Separate evidence workflow below', 'Evidence ledger', 'Never written', 'Customer consent panel' ],
];

type Scenario = 'newCustomer' | 'returningCustomer';
type Copy = { body: string; flowCta: string; confirmation: string };
type Messages = Record<Scenario, Copy>;
/** Mirrors lambda_utils/subscribe_messages.py DEFAULTS, used when nothing is saved. */
const DEFAULTS: Messages = {
  newCustomer: {
    body: 'Welcome to WECARE.DIGITAL. Add your full name, optional WhatsApp username, organization and job title, then your address.',
    flowCta: 'Subscribe', confirmation: 'Your WECARE.DIGITAL profile and address have been saved.',
  },
  returningCustomer: {
    body: 'Welcome back to WECARE.DIGITAL. Review the same profile and address fields, then update anything that has changed.',
    flowCta: 'Update details', confirmation: 'Your WECARE.DIGITAL profile and address have been updated.',
  },
};
const SCENARIOS: Scenario[] = [ 'newCustomer', 'returningCustomer' ];
const FIELDS = [ 'body', 'flowCta', 'confirmation' ] as const;

const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 12, padding: 16, margin: '12px 0', background: '#fff' };
const button: React.CSSProperties = { minHeight: 40, padding: '8px 14px', border: '1px solid var(--border)', borderRadius: 8, background: '#fff', cursor: 'pointer', fontWeight: 600 };
const input: React.CSSProperties = { display: 'block', width: '100%', padding: 10, border: '1px solid var(--border)', borderRadius: 8, fontSize: 16 };
const cell: React.CSSProperties = { textAlign: 'left', padding: 8, borderBottom: '1px solid var(--border)', verticalAlign: 'top' };

const formatEpoch = ( value?: number ) => value ? new Date( value * 1000 ).toLocaleString( 'en-US' ) : '—';

type Check = { label: string; state: string; ok: boolean; requirement: string };
type HistoryRow = { code: string; total: number | null; error: string };

const fetchStatus = () => api.getFlowLaunchStatus( CAPABILITY );

/** Saved copy over DEFAULTS; a failed or malformed read is an error, never silent defaults. */
async function fetchMessages (): Promise<{ messages: Messages | null; error: string }> {
  const result = await api.getSystemConfigResult( CONFIG_KEY );
  if ( !result.ok ) return { messages: null, error: result.failure.message || 'Could not load Subscribe messages.' };
  const stored = result.data.config;
  if ( stored !== null && ( typeof stored !== 'object' || Array.isArray( stored ) ) )
    return { messages: null, error: 'Saved Subscribe messages have an invalid format.' };
  const next: Messages = { newCustomer: { ...DEFAULTS.newCustomer }, returningCustomer: { ...DEFAULTS.returningCustomer } };
  for ( const scenario of SCENARIOS ) for ( const field of FIELDS )
  {
    const value = stored?.[ scenario ]?.[ field ];
    if ( typeof value === 'string' ) next[ scenario ][ field ] = value;
  }
  return { messages: next, error: '' };
}

/** Submission counts under the canonical code and the code earlier F001 rows used. */
async function fetchHistory (): Promise<HistoryRow[]> {
  const codes = [ CONTRACT.flowCode, ...CONTRACT.legacyFlowCodes ];
  return Promise.all( codes.map( async code => {
    const result = await api.getFlowSubmissionStatsResult( code );
    return result.ok
      ? { code, total: result.data.total, error: '' }
      : { code, total: null, error: result.failure.kind === 'forbidden' ? 'Operator role required' : result.failure.message };
  } ) );
}

export default function SubscribeSettings () {
  const current = approvedFlowAssets.find(asset => asset.number === 54);
  if (current?.flowId === F001_FLOW_ID && current.status === 'PUBLISHED') return <PublishedSubscribeSettings />;
  return <section style={card} aria-label="Subscribe Flow"><strong>{current?.flowName || 'Subscribe'}</strong><p>Draft · not activated</p>{current && <p>Flow ID: <code>{current.flowId}</code></p>}<Link href={FLOW_HUB_LINK}>Open Flow Hub for submissions</Link></section>;
}

function PublishedSubscribeSettings () {
  const { toast, feedback } = useInlineNotice();
  const confirm = useConfirm();
  const [ status, setStatus ] = useState<api.FlowLaunchStatus | null>( null );
  const [ statusError, setStatusError ] = useState( '' );
  const [ statusLoading, setStatusLoading ] = useState( true );
  const [ registrySaving, setRegistrySaving ] = useState( false );
  const [ keywordText, setKeywordText ] = useState( CONTRACT.defaultKeywords.join( ', ' ) );
  const [ messages, setMessages ] = useState<Messages>( DEFAULTS );
  const [ messagesReady, setMessagesReady ] = useState( false );
  const [ messagesError, setMessagesError ] = useState( '' );
  const [ messagesSaving, setMessagesSaving ] = useState( false );
  const [ messageFieldError, setMessageFieldError ] = useState<{ key: string; message: string } | null>( null );
  const [ history, setHistory ] = useState<HistoryRow[]>( [] );
  const [ customerQuery, setCustomerQuery ] = useState( '' );
  const [ customerMatches, setCustomerMatches ] = useState<api.Contact[]>( [] );
  const [ customerSearchMessage, setCustomerSearchMessage ] = useState( '' );
  const [ searchingCustomers, setSearchingCustomers ] = useState( false );
  const [ selectedContact, setSelectedContact ] = useState<api.Contact | null>( null );

  const applyStatus = useCallback( ( result: Awaited<ReturnType<typeof fetchStatus>> ) => {
    if ( result.ok )
    {
      setStatus( result.data );
      setStatusError( '' );
      setKeywordText( result.data.runtime.keywords.join( ', ' ) );
    } else
    {
      setStatus( null );
      setStatusError( result.failure.message || 'Launch status could not be read.' );
    }
    setStatusLoading( false );
  }, [] );

  const applyMessages = useCallback( ( loaded: Awaited<ReturnType<typeof fetchMessages>> ) => {
    setMessagesError( loaded.error );
    setMessagesReady( !loaded.error );
    if ( loaded.messages ) setMessages( loaded.messages );
  }, [] );

  // State is applied only after the requests resolve, and dropped after unmount.
  useEffect( () => {
    let cancelled = false;
    ( async () => {
      const [ loadedStatus, loadedMessages, loadedHistory ] = await Promise.all( [ fetchStatus(), fetchMessages(), fetchHistory() ] );
      if ( cancelled ) return;
      applyStatus( loadedStatus );
      applyMessages( loadedMessages );
      setHistory( loadedHistory );
    } )();
    return () => { cancelled = true; };
  }, [ applyStatus, applyMessages ] );

  const refreshStatus = async () => {
    setStatusLoading( true );
    applyStatus( await fetchStatus() );
  };

  const retryMessages = async () => {
    setMessagesError( '' );
    applyMessages( await fetchMessages() );
  };

  const registry = status?.registry || null;
  const registryPublished = registry?.status === 'PUBLISHED';
  const canonicalPublished = status?.canonical.status === 'PUBLISHED';

  const checks: Check[] = useMemo( () => {
    if ( !status ) return [];
    const meta = registry?.metaStatus || '';
    return [
      { label: 'Canonical Flow record (code)', state: status.canonical.status, ok: canonicalPublished, requirement: 'PUBLISHED' },
      { label: 'FlowRegistry row', state: status.registryError ? `Unreadable (${status.registryError})` : registry ? registry.status : 'Missing', ok: registryPublished, requirement: 'PUBLISHED' },
      { label: 'Meta status (last sync)', state: meta ? `${meta} · ${formatEpoch( registry?.lastSyncedAt )}` : 'Not synced yet', ok: !meta || meta === 'PUBLISHED' || meta === 'THROTTLED', requirement: 'PUBLISHED when synced' },
      { label: 'Registry matches the F001 contract', state: status.registryProblems.length ? status.registryProblems.join( ' · ' ) : registry ? 'Consistent' : '—', ok: !!registry && status.registryProblems.length === 0, requirement: 'No contradictions' },
      { label: 'Saved keyword switch (historical)', state: status.runtime.readError ? `Unreadable (${status.runtime.readError})` : status.runtime.enabled ? 'ON' : 'OFF', ok: !status.keywordLaunch.allowed, requirement: 'Automatic launch remains retired' },
    ];
  }, [ status, registry, registryPublished, canonicalPublished ] );

  const saveRegistry = async ( patch: Partial<api.FlowRegistryItem>, success: string ) => {
    setRegistrySaving( true );
    const result = await api.upsertFlowRegistry( { flowId: F001_FLOW_ID, ...patch } );
    setRegistrySaving( false );
    if ( result.ok )
    {
      toast.success( success );
      void refreshStatus();
    } else toast.error( result.failure.kind === 'forbidden' ? 'Changing FlowRegistry requires the Admin role.' : result.failure.message );
  };

  const registerF001 = () => saveRegistry( {
    flowCode: CONTRACT.flowCode, flowName: CONTRACT.label, flowType: CONTRACT.flowType,
    wabaId: CONTRACT.wabaId, status: 'DRAFT', entryMode: CONTRACT.entryMode, entryTemplateName: '',
    requiresPayment: false, paymentAmount: 0, submissionPrefix: CONTRACT.submissionPrefix,
    endpointUri: ENDPOINT, flowVersion: '7.3', dataApiVersion: '3.0',
  }, 'F001 registered in FlowRegistry as DRAFT.' );

  const setRegistryStatus = async ( next: 'DRAFT' | 'PUBLISHED' ) => {
    const ok = await confirm( {
      title: next === 'PUBLISHED' ? 'Publish F001 in FlowRegistry?' : 'Return F001 to DRAFT?',
      message: next === 'PUBLISHED'
        ? 'Publishing the registry does not enable retired automatic keyword launch.'
        : 'Saved profiles and history are not changed.',
      confirmText: next === 'PUBLISHED' ? 'Mark PUBLISHED' : 'Return to DRAFT',
      danger: next === 'DRAFT',
    } );
    if ( ok ) await saveRegistry( { status: next }, next === 'PUBLISHED' ? 'FlowRegistry status is PUBLISHED.' : 'FlowRegistry status is DRAFT.' );
  };

  const saveMessages = async ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( !messagesReady ) return;
    setMessageFieldError( null );
    const next: Messages = { newCustomer: { ...messages.newCustomer }, returningCustomer: { ...messages.returningCustomer } };
    for ( const scenario of SCENARIOS ) for ( const field of FIELDS )
    {
      next[ scenario ][ field ] = next[ scenario ][ field ].trim();
      const limit = field === 'flowCta' ? 20 : 1024;
      if ( !next[ scenario ][ field ] || next[ scenario ][ field ].length > limit )
      {
        setMessageFieldError( { key: scenario + '-' + field, message: !next[ scenario ][ field ] ? 'Enter a message.' : 'Use at most ' + limit + ' characters.' } ); return;
      }
    }
    setMessagesSaving( true );
    try
    {
      if ( !await api.updateSystemConfig( CONFIG_KEY, next ) ) throw new Error( 'Save could not be confirmed. Your edits are still here.' );
      setMessages( next );
      toast.success( 'Subscribe messages saved.' );
    } catch { toast.error( 'Save could not be confirmed. Your edits are still here; retry.' ); }
    finally { setMessagesSaving( false ); }
  };

  const searchCustomers = async ( event: React.FormEvent ) => {
    event.preventDefault();
    const query = customerQuery.trim();
    setSelectedContact( null );
    setCustomerMatches( [] );
    setCustomerSearchMessage( '' );
    if ( !query ) return;
    setSearchingCustomers( true );
    try
    {
      const result = await api.searchContactsResult( query );
      if ( !result.ok ) { setCustomerSearchMessage( result.failure.message || 'Customer search unavailable.' ); return; }
      setCustomerMatches( result.data );
      if ( result.data.length === 0 ) setCustomerSearchMessage( 'No matching customers found.' );
    } finally { setSearchingCustomers( false ); }
  };

  return <section aria-label="F001 Subscribe control surface">
    { feedback }
    <h3 style={ { marginBottom: 4 } }>{ CONTRACT.flowNumber } · { CONTRACT.label }</h3>
    <p style={ { marginTop: 0 } }>
      Saves a customer&apos;s WECARE.DIGITAL profile (name, profile name, organization, job title and one address) on their
      contact record, and records each save in Flow history. It is not a marketing subscription: it never grants consent.
    </p>

    <div style={ card } aria-label="Launch status">
      <div style={ { display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' } }>
        <strong>Launch status</strong>
        <Button variant="secondary" size="sm" type="button" onClick={ () => void refreshStatus() } disabled={ statusLoading }>{ statusLoading ? 'Checking…' : 'Refresh status' }</Button>
      </div>
      { statusError && <p role="alert">Launch status unavailable: { statusError }</p> }
      { status && <>
        <p role="status" style={ { fontSize: 15 } }>
          <strong>Customer keyword launch: { status.keywordLaunch.allowed ? 'ON' : 'OFF' }.</strong> { status.keywordLaunch.allowed ? 'Customers who type a keyword below receive the service website link.' : status.keywordLaunch.explanation }
          <br />
          <strong>Profile form settings and submission history</strong>
        </p>
        <div style={ { overflowX: 'auto' } }>
          <Table<any> ariaLabel="Subscription readiness checks" keyField="label" data={ checks } columns={ [
            { key: 'label', header: 'Control', rowHeader: true, render: ( check: any ) => <span style={ { fontWeight: 500 } }>{ check.label }</span> },
            { key: 'state', header: 'Current state' },
            { key: 'requirement', header: 'Needed' },
            { key: 'ok', header: '', headerAriaLabel: 'Result', render: ( check: any ) => <span aria-label={ check.ok ? 'Satisfied' : 'Not satisfied' }>{ check.ok ? '✓' : '✗' }</span> },
          ] } />
        </div>
        <div style={ { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 } }>
          { !registry && !status.registryError && <Button variant="secondary" size="sm" type="button" disabled={ registrySaving } onClick={ () => void registerF001() }>Register F001 in FlowRegistry (DRAFT)</Button> }
          { registry && !registryPublished && canonicalPublished && <Button variant="secondary" size="sm" type="button" disabled={ registrySaving } onClick={ () => void setRegistryStatus( 'PUBLISHED' ) }>Mark registry PUBLISHED</Button> }
          { registry && registryPublished && <Button variant="secondary" size="sm" type="button" disabled={ registrySaving } onClick={ () => void setRegistryStatus( 'DRAFT' ) }>Return registry to DRAFT</Button> }
        </div>
        <p style={ { fontSize: 12, color: 'var(--text-muted)' } }>Registry changes need the Admin role. Meta status comes from “Sync from Meta” and never changes the registry status by itself.</p>
      </> }
    </div>

    <div style={ card } aria-label="Flow identity">
      <strong>Flow identity</strong>
      <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10, marginTop: 10, fontSize: 13 } }>
        { [
          [ 'Flow code', CONTRACT.flowCode ],
          [ 'Meta Flow ID', F001_FLOW_ID ],
          [ 'Meta name', FLOW.metaName || '—' ],
          [ 'WABA', `WABA 1 · ${CONTRACT.wabaId}` ],
          [ 'Entry model', 'Keyword → service website link' ],
          [ 'Approved template', 'None. Keyword Flows never use a template' ],
          [ 'Payment', 'Not required (contract)' ],
          [ 'Internal events', 'None' ],
          [ 'Endpoint', status?.endpoint || ENDPOINT ],
          [ 'Submission prefix', CONTRACT.submissionPrefix ],
          [ 'History flow code', CONTRACT.flowCode ],
          [ 'Flow link lifetime', status ? `${Math.round( status.session.ttlSeconds / 3600 )} hours, one save` : '—' ],
          [ 'Meta JSON version', registry?.jsonVersion || '—' ],
          [ 'Registry last changed', registry ? `${formatEpoch( registry.updatedAt )}${registry.updatedBy ? ` by ${registry.updatedBy}` : ''}` : '—' ],
        ].map( ( [ label, value ] ) => <div key={ label }><strong>{ label }</strong><br /><span style={ { wordBreak: 'break-word' } }>{ value }</span></div> ) }
      </div>
    </div>

    <div style={ card } aria-label="Who can launch F001">
      <strong>Who can launch it</strong>
      <ul style={ { margin: '8px 0 0', paddingLeft: 20, fontSize: 14 } }>
        <li>Automatic customer keyword launch remains retired; use the supported manual Subscribe Flow.</li>
        <li>Approved template forms and their incoming submissions remain available.</li>
        <li>Never through payment, an approved template or an internal event. The F001 contract rejects those settings.</li>
        <li>Each Flow message carries a one-time link valid for 24 hours. An unknown, expired or already-used link is refused and its button is disabled.</li>
      </ul>
    </div>

    <section style={ card } aria-label="Keyword entry">
      <strong>Historical keyword entry (read-only)</strong>
      <p>Automatic keyword launch is retired. These saved keywords are displayed for reference only.</p>
      <p>{ status ? ( keywordText || 'No saved keywords' ) : 'Launch status unavailable.' }</p>
    </section>

    <form onSubmit={ saveMessages } style={ {...card,border:0,padding:undefined} } data-public-task-frame={messagesSaving?'checking':'idle'} data-public-task-frame-spacing="roomy" aria-label="Subscribe messages">
      <strong>What the customer sees</strong>
      <p style={ { fontSize: 13 } }>
        Opening message and button (the customer is “Returning” when a saved address exists), then the screens Subscribe → Address → Review → Subscribed.
        Correction messages name the screen to fix. The confirmation below appears on the final screen with the Customer ID.
      </p>
      { messagesError && <p role="alert">{ messagesError } <Button type="button" size="sm" variant="secondary" onClick={ () => void retryMessages() }>Retry loading messages</Button></p> }
      { !messagesReady && !messagesError && <p>Loading Subscribe messages…</p> }
      <fieldset disabled={ !messagesReady || messagesSaving } style={ { border: 0, padding: 0, margin: 0 } }>
        { SCENARIOS.map( scenario => <fieldset key={ scenario } style={ { margin: '12px 0', padding: 12, border: '1px solid var(--border)', borderRadius: 12 } }>
          <legend>{ scenario === 'newCustomer' ? 'New customer' : 'Returning customer' }</legend>
          { FIELDS.map( field => {
            const key = scenario + '-' + field;
            const correction = messageFieldError?.key === key ? messageFieldError.message : undefined;
            return <div key={ field } style={ { marginBottom: 12 } }><FieldFeedbackFrame state={ correction ? 'invalid' : undefined } message={ correction } id={ key + '-error' }>
              <label data-public-integrated-field=""><span>{ field === 'body' ? 'Opening message' : field === 'flowCta' ? 'Button text' : 'Confirmation inside Flow' }</span>
                <textarea aria-label={ `${scenario} ${field}` } required maxLength={ field === 'flowCta' ? 20 : 1024 } aria-invalid={ !!correction || undefined } aria-describedby={ correction ? key + '-error' : undefined }
                  rows={ field === 'flowCta' ? 1 : 3 } value={ messages[ scenario ][ field ] }
                  onChange={ event => { if ( correction ) setMessageFieldError( null ); setMessages( previous => ( { ...previous, [ scenario ]: { ...previous[ scenario ], [ field ]: event.target.value } } ) ); } } />
              </label>
            </FieldFeedbackFrame></div>;
          } ) }
        </fieldset> ) }
        <Button variant="primary" size="md" type="submit">{ messagesSaving ? 'Saving…' : 'Save Subscribe messages' }</Button>
      </fieldset>
    </form>

    <div style={ card } aria-label="Customer consent lookup">
      <strong>Customer consent lookup</strong>
      <p style={ { fontSize: 13 } }>Controlled QA and support. Operator or Admin only.</p>
      <form onSubmit={ searchCustomers } data-public-task-frame={searchingCustomers?'checking':'idle'} data-public-task-frame-spacing="roomy">
        <WorkspaceSearchField label="Find customer" value={ customerQuery } style={ { marginBottom: 8 } }
          onChange={ query => { setCustomerQuery( query ); setSelectedContact( null ); setCustomerMatches( [] ); setCustomerSearchMessage( '' ); } } />
        <Button variant="secondary" size="sm" type="submit" disabled={ searchingCustomers || !customerQuery.trim() }>{ searchingCustomers ? 'Searching…' : 'Search customers' }</Button>
      </form>
      { customerSearchMessage && <p role="status">{ customerSearchMessage }</p> }
      { customerMatches.length > 0 && <div aria-label="Customer search results" style={ { display: 'grid', gap: 8, marginTop: 12 } }>
        { customerMatches.map( contact => <Button variant="secondary" glyph={ false } key={ contact.contactId } style={ { ...button, textAlign: 'left', borderColor: selectedContact?.contactId === contact.contactId ? 'var(--accent)' : 'var(--border)' } }
          aria-pressed={ selectedContact?.contactId === contact.contactId } onClick={ () => setSelectedContact( contact ) }>
          { contact.name || 'Unnamed customer' } · { contact.customerDisplayId || contact.customerUuid || 'No Customer ID yet' }
        </Button> ) }
      </div> }
    </div>

    <div style={ card } aria-label="Health and history">
      <strong>Health and history</strong>
      <div style={ { margin: '8px 0 12px', fontSize: 13 } }>
        { history.map( row => <div key={ row.code }>
          Submissions filed as <code>{ row.code }</code>{ row.code !== CONTRACT.flowCode ? ' (before the canonical code)' : '' }: { row.total ?? `unavailable (${row.error})` }
        </div> ) }
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href={ FLOW_HUB_LINK }>Open Flow Hub for submissions, journeys and logs</a>
      </div>
      <FlowFunnel flowCode={ CONTRACT.flowCode } days={ 7 } />
    </div>

    <div style={ card } aria-label="Field contract">
      <strong>What F001 reads, writes and protects</strong>
      <p style={ { fontSize: 13 } }>
        The contact record is the current profile; Flow history is a record of each save and is never used to prefill. Prefill and save use the customer the
        server-issued Flow link belongs to, never a phone number or Customer ID sent in the form. A save is refused when the profile changed since the Flow opened.
      </p>
      <div style={ { overflowX: 'auto' } }>
        <Table<any> ariaLabel="Flow field contract" keyField="_k" data={ FIELD_CONTRACT.map( row => ( { _k: row[ 0 ], row } ) ) } columns={ [ 'Flow field', 'Backend key', 'Contact field', 'Prefill from', 'Customer edits', 'Validation', 'Owner / trust', 'Approval', 'Staff see it in' ].map( ( heading, index ) => ( { key: String( index ), header: heading, rowHeader: index === 0, render: ( { row }: any ) => index === 0 ? <span style={ { fontWeight: 500 } }>{ row[ index ] }</span> : row[ index ] } ) ) } />
      </div>
    </div>

    <div style={ card } aria-label="Customer consent">
      <strong>Customer consent</strong>
      <p style={ { fontSize: 13 } }>Saving profile details never changes consent. Review or record consent evidence for the customer selected above.</p>
      { selectedContact ? <ConsentPanel contactId={ selectedContact.contactId } /> : <p style={ { fontSize: 13, color: 'var(--text-muted)' } }>Search for a customer above to open their consent ledger.</p> }
    </div>
  </section>;
}
