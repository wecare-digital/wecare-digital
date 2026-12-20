import { scheduleRequest } from '../../../lib/scheduleRequest';
import { useInputsChanged } from '../../../lib/useInputsChanged';
import WorkspaceSearchField from '../../../components/ui/WorkspaceSearchField';
import EmptyState from '../../../components/ui/EmptyState';
/**
 * SMS workspace for AWS End User Messaging, campaigns, and the TRAI DLT registry.
 */
import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import PageShell, { ShellTab } from '../../../components/PageShell';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Table from '../../../components/ui/Table';
import Pagination from '../../../components/ui/Pagination';
import Select, { type SelectOption } from '../../../components/ui/Select';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useConfirm } from '../../../contexts/ConfirmContext';
import * as api from '../../../api/client';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }
interface Contact { contactId: string; name: string; phone: string; }
interface SmsMessage {
  messageId: string; contactId: string; contactName?: string; phone: string;
  content: string; status: string; direction: string; messageType?: string;
  campaignId?: string; campaignName?: string; timestamp: string;
}
interface Campaign { id: string; name: string; recipients: number; sent: number; delivered: number; failed: number; createdAt: string; }
interface DLTTemplate { templateId: string; name: string; content: string; messageType: string; senderId: string; entityId: string; variables: string[]; status: string; createdAt: number; }

/**
 * Approved TRAI DLT template keys, for the send form's dropdown.
 *
 * The authoritative mapping is lambda_utils/comms/dlt.py on the server; the send
 * request carries only the KEY, and the server resolves the template id, entity
 * and sender. The ids below are shown to the operator for confirmation, never
 * sent. The registry at /sms-aws/dlt-templates reports builtinKeys so this list
 * can be checked against the server.
 */
const DLT_TEMPLATE_OPTIONS: { key: string; id: string; label: string }[] = [
  { key: 'Alert', id: '1777179463224608235', label: 'Alert — customer contact acknowledgement' },
  { key: 'AlertWA', id: '1777179461096551225', label: 'AlertWA — WhatsApp update notice' },
];

/*
 * The option lists, hoisted. Each holds exactly the <option> rows it replaced, in the same
 * order, with the same values and the same visible text. The DLT list is derived from
 * DLT_TEMPLATE_OPTIONS above so the two can never drift: the send request carries only the
 * KEY and the server resolves the template id, entity and sender.
 */
const SEND_TYPE_OPTIONS: SelectOption[] = [
  { value: 'PROMOTIONAL', label: 'Promotional' },
  { value: 'TRANSACTIONAL', label: 'Transactional' },
];
const DLT_KEY_OPTIONS: SelectOption[] = DLT_TEMPLATE_OPTIONS.map(
  t => ( { value: t.key, label: t.label } )
);
const TPL_MESSAGE_TYPE_OPTIONS: SelectOption[] =
  [ 'SERVICE_EXPLICIT', 'SERVICE_IMPLICIT', 'TRANSACTIONAL', 'PROMOTIONAL' ]
    .map( t => ( { value: t, label: t } ) );


/** +91XXXXXXXXXX (12 digits incl. country code) routes via ap-south-1 + DLT. */
const isIndianDestination = ( phone: string ): boolean => {
  const digits = ( phone || '' ).replace( /\D/g, '' );
  return digits.startsWith( '91' ) && digits.length === 12;
};

const ITEMS_PER_PAGE = 25;
const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';

const TABS: ShellTab[] = [
  { id: 'aws', label: 'AWS SMS' },
  { id: 'campaign', label: 'Campaign' },
  { id: 'templates', label: 'DLT Templates' },
];

const SmsPage: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
  // AWS End User Messaging state
  const [ messages, setMessages ] = useState<SmsMessage[]>( [] );
  const [ campaigns, setCampaigns ] = useState<Campaign[]>( [] );
  const [ loading, setLoading ] = useState( true );
  const [ loadError, setLoadError ] = useState( false );
  const [ page, setPage ] = useState( 1 );
  const [ searchQuery, setSearchQuery ] = useState( '' );
  const [ directionFilter, setDirectionFilter ] = useState<'all' | 'inbound' | 'outbound'>( 'all' );
  const [ showSendModal, setShowSendModal ] = useState( false );
  const [ sendPhone, setSendPhone ] = useState( '' );
  const [ sendContent, setSendContent ] = useState( '' );
  const [ sendMessageType, setSendMessageType ] = useState( 'PROMOTIONAL' );
  const [ sendDltTemplateKey, setSendDltTemplateKey ] = useState( 'Alert' );
  const [ sending, setSending ] = useState( false );
  const [ showCampaignModal, setShowCampaignModal ] = useState( false );
  const [ campaignName, setCampaignName ] = useState( '' );
  const [ campaignContent, setCampaignContent ] = useState( '' );
  const [ selectedContacts, setSelectedContacts ] = useState<string[]>( [] );
  const [ campaignSending, setCampaignSending ] = useState( false );
  const [ contacts, setContacts ] = useState<Contact[]>( [] );
  const [ showContactPicker, setShowContactPicker ] = useState<'single' | 'campaign' | null>( null );
  const [ contactSearch, setContactSearch ] = useState( '' );
  const [ loadingContacts, setLoadingContacts ] = useState( false );
  const [ clearing, setClearing ] = useState( false );

  // DLT Templates state
  const [ dltTemplates, setDltTemplates ] = useState<DLTTemplate[]>( [] );
  const [ templatesLoading, setTemplatesLoading ] = useState( false );
  const [ showTemplateModal, setShowTemplateModal ] = useState( false );
  const [ tplId, setTplId ] = useState( '' );
  const [ tplName, setTplName ] = useState( '' );
  const [ tplContent, setTplContent ] = useState( '' );
  const [ tplMessageType, setTplMessageType ] = useState( 'SERVICE_EXPLICIT' );
  const [ tplSaving, setTplSaving ] = useState( false );
  // Edit template state
  const [ editingTemplate, setEditingTemplate ] = useState<DLTTemplate | null>( null );
  const [ showEditTemplateModal, setShowEditTemplateModal ] = useState( false );
  const [ editTplName, setEditTplName ] = useState( '' );
  const [ editTplContent, setEditTplContent ] = useState( '' );
  const [ editTplMessageType, setEditTplMessageType ] = useState( 'SERVICE_IMPLICIT' );
  const [ editTplSaving, setEditTplSaving ] = useState( false );
  const [ seeding, setSeeding ] = useState( false );


  const { toast, feedback } = useInlineNotice();
  const confirm = useConfirm();

  const loadContacts = useCallback( async () => {
    setLoadingContacts( true );
    try
    {
      const data = await api.listContacts();
      setContacts( data.filter( c => c.phone ).map( c => ( { contactId: c.contactId, name: c.name || c.phone || 'Unknown', phone: c.phone || '' } ) ) );
    } catch ( err ) { console.error( 'Load contacts error:', err ); } finally { setLoadingContacts( false ); }
  }, [] );

  const loadAwsData = useCallback( async () => {
    setLoading( true );
    setLoadError( false );
    try
    {
      const [ smsData, contactsData ] = await Promise.all( [ api.listSmsAwsMessages(), api.listContacts() ] );
      const contactMap = new Map<string, api.Contact>();
      contactsData.forEach( c => contactMap.set( c.contactId, c ) );
      let formatted: SmsMessage[];
      if ( smsData.length > 0 )
      {
        formatted = smsData.map( m => ( {
          messageId: m.messageId, contactId: m.contactId, contactName: contactMap.get( m.contactId )?.name,
          phone: m.phoneNumber || contactMap.get( m.contactId )?.phone || '', content: m.content || '', status: m.status || 'unknown',
          direction: m.direction || 'OUTBOUND', messageType: m.messageType, campaignId: ( m as any ).campaignId,
          campaignName: ( m as any ).campaignName, timestamp: m.createdAt ? new Date( m.createdAt * 1000 ).toISOString() : new Date().toISOString()
        } ) );
      } else
      {
        const messagesData = await api.listMessages( undefined, 'SMS' );
        formatted = messagesData.map( m => ( {
          messageId: m.messageId, contactId: m.contactId, contactName: contactMap.get( m.contactId )?.name,
          phone: ( m as any ).phoneNumber || m.senderPhone || m.receivingPhone || contactMap.get( m.contactId )?.phone || '',
          content: m.content || '', status: m.status || 'unknown', direction: m.direction,
          messageType: ( m as any ).messageType, campaignId: ( m as any ).campaignId,
          campaignName: ( m as any ).campaignName, timestamp: m.timestamp
        } ) );
      }
      formatted.sort( ( a, b ) => new Date( b.timestamp ).getTime() - new Date( a.timestamp ).getTime() );
      setMessages( formatted );
      const campaignMap = new Map<string, Campaign>();
      formatted.filter( m => m.campaignId ).forEach( m => {
        const cid = m.campaignId!;
        if ( !campaignMap.has( cid ) ) campaignMap.set( cid, { id: cid, name: m.campaignName || cid, recipients: 0, sent: 0, delivered: 0, failed: 0, createdAt: m.timestamp } );
        const c = campaignMap.get( cid )!; c.recipients++;
        if ( m.status === 'sent' || m.status === 'delivered' ) c.sent++;
        if ( m.status === 'delivered' ) c.delivered++;
        if ( m.status === 'failed' ) c.failed++;
      } );
      setCampaigns( Array.from( campaignMap.values() ).sort( ( a, b ) => new Date( b.createdAt ).getTime() - new Date( a.createdAt ).getTime() ) );
    } catch ( err ) { console.error( 'Load error:', err ); setLoadError( true ); toast.error( 'Failed to load data' ); } finally { setLoading( false ); }
  }, [ toast ] );

  if ( useInputsChanged( searchQuery, directionFilter ) ) { setPage( 1 ); }
  useEffect( () => scheduleRequest( () => { if ( showContactPicker ) loadContacts(); } ), [ showContactPicker, loadContacts ] );

  const filteredContacts = contacts.filter( c => c.name.toLowerCase().includes( contactSearch.toLowerCase() ) || c.phone.includes( contactSearch ) );
  const selectContact = ( contact: Contact ) => {
    if ( showContactPicker === 'single' ) { setSendPhone( contact.phone ); setShowContactPicker( null ); }
    else if ( showContactPicker === 'campaign' && !selectedContacts.includes( contact.contactId ) ) setSelectedContacts( prev => [ ...prev, contact.contactId ] );
    setContactSearch( '' );
  };

  const handleSendSms = async () => {
    if ( !sendPhone || !sendContent ) { toast.error( 'Phone and message required' ); return; }
    setSending( true );
    try
    {
      // Indian destinations route via ap-south-1 with TRAI DLT parameters and
      // require an approved template id. The backend rejects an Indian send
      // with an unmapped template key (422 MISSING_DLT_TEMPLATE) rather than
      // sending unregistered content, so pass the key through explicitly.
      const payload: Parameters<typeof api.sendSmsAws>[ 0 ] & { dltTemplateKey?: string } = {
        phoneNumber: sendPhone,
        content: sendContent,
        messageType: sendMessageType as 'TRANSACTIONAL' | 'PROMOTIONAL',
      };
      if ( isIndianDestination( sendPhone ) ) payload.dltTemplateKey = sendDltTemplateKey;

      const result = await api.sendSmsAws( payload );
      if ( result && ( result.messageId || result.status === 'sent' ) ) { toast.success( 'SMS sent!' ); setShowSendModal( false ); setSendPhone( '' ); setSendContent( '' ); await loadAwsData(); }
      else if ( ( result as any )?.error === 'MISSING_DLT_TEMPLATE' ) toast.error( 'No approved DLT template for this message type' );
      else toast.error( 'Failed to send SMS' );
    } catch ( err ) { toast.error( 'Failed to send SMS' ); } finally { setSending( false ); }
  };

  const handleSendCampaign = async () => {
    if ( !campaignName.trim() || !campaignContent.trim() || selectedContacts.length === 0 ) { toast.error( 'Campaign name, message, and contacts required' ); return; }
    setCampaignSending( true );
    try
    {
      let sent = 0, failed = 0;
      for ( const contactId of selectedContacts )
      {
        const contact = contacts.find( c => c.contactId === contactId );
        if ( !contact?.phone ) { failed++; continue; }
        try { const result = await api.sendSmsAws( { contactId, phoneNumber: contact.phone, content: campaignContent, messageType: 'PROMOTIONAL' } ); if ( result && result.messageId ) sent++; else failed++; } catch { failed++; }
        if ( sent % 10 === 0 ) await new Promise( r => setTimeout( r, 200 ) );
      }
      toast.success( `Campaign sent: ${sent} success, ${failed} failed` );
      setShowCampaignModal( false ); setCampaignName( '' ); setCampaignContent( '' ); setSelectedContacts( [] ); await loadAwsData();
    } catch ( err ) { toast.error( 'Campaign failed' ); } finally { setCampaignSending( false ); }
  };

  // Clears the current AWS SMS log.
  const handleClearLogs = async () => {
    if ( !( await confirm( 'Clear all AWS SMS logs?' ) ) ) return;
    setClearing( true );
    try
    {
      const res = await api.authFetch( `${API_BASE}/sms-aws/clear-logs`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } } );
      const result = await res.json();
      if ( result.success ) { toast.success( 'Cleared logs' ); await loadAwsData(); }
      else toast.error( result.error || 'Failed' );
    } catch ( err ) { toast.error( 'Failed to clear logs' ); } finally { setClearing( false ); }
  };

  // DLT Template functions
  const loadTemplates = useCallback( async () => {
    setTemplatesLoading( true );
    try
    {
      const res = await api.authFetch( `${API_BASE}/sms-aws/dlt-templates` );
      const data = await res.json();
      setDltTemplates( data.templates || [] );
    } catch ( err ) { console.error( 'Load templates error:', err ); } finally { setTemplatesLoading( false ); }
  }, [] );

  useEffect( () => scheduleRequest( () => { loadTemplates(); } ), [ loadTemplates ] );


  const handleCreateTemplate = async () => {
    if ( !tplId || !tplContent ) { toast.error( 'Template ID and content are required' ); return; }
    setTplSaving( true );
    try
    {
      const res = await api.authFetch( `${API_BASE}/sms-aws/dlt-templates`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify( { templateId: tplId, name: tplName, content: tplContent, messageType: tplMessageType } )
      } );
      const data = await res.json();
      if ( data.success ) { toast.success( 'Template saved' ); setShowTemplateModal( false ); setTplId( '' ); setTplName( '' ); setTplContent( '' ); await loadTemplates(); }
      else toast.error( data.error || 'Failed' );
    } catch ( err ) { toast.error( 'Failed to save template' ); } finally { setTplSaving( false ); }
  };

  const handleDeleteTemplate = async ( templateId: string ) => {
    if ( !( await confirm( `Delete template ${templateId}?` ) ) ) return;
    try
    {
      const res = await api.authFetch( `${API_BASE}/sms-aws/dlt-templates?templateId=${templateId}`, { method: 'DELETE' } );
      const data = await res.json();
      if ( data.success ) { toast.success( 'Template deleted' ); await loadTemplates(); }
      else toast.error( data.error || 'Failed' );
    } catch ( err ) { toast.error( 'Failed to delete template' ); }
  };

  const handleEditTemplate = ( tpl: DLTTemplate ) => {
    setEditingTemplate( tpl );
    setEditTplName( tpl.name );
    setEditTplContent( tpl.content );
    setEditTplMessageType( tpl.messageType );
    setShowEditTemplateModal( true );
  };

  const handleUpdateTemplate = async () => {
    if ( !editingTemplate ) return;
    setEditTplSaving( true );
    try
    {
      const res = await api.authFetch( `${API_BASE}/sms-aws/dlt-templates`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify( { templateId: editingTemplate.templateId, name: editTplName, content: editTplContent, messageType: editTplMessageType } )
      } );
      const data = await res.json();
      if ( data.success ) { toast.success( 'Template updated' ); setShowEditTemplateModal( false ); setEditingTemplate( null ); await loadTemplates(); }
      else toast.error( data.error || 'Failed' );
    } catch ( err ) { toast.error( 'Failed to update template' ); } finally { setEditTplSaving( false ); }
  };

  const handleSeedTemplates = async () => {
    setSeeding( true );
    try
    {
      const res = await api.authFetch( `${API_BASE}/sms-aws/dlt-templates?action=seed` );
      const data = await res.json();
      if ( data.success ) { toast.success( data.message || 'Templates seeded' ); await loadTemplates(); }
      else toast.error( data.error || 'Failed' );
    } catch ( err ) { toast.error( 'Failed to seed templates' ); } finally { setSeeding( false ); }
  };

  // AWS filtered
  const filteredMessages = messages.filter( msg => {
    if ( directionFilter === 'inbound' && msg.direction !== 'INBOUND' ) return false;
    if ( directionFilter === 'outbound' && msg.direction !== 'OUTBOUND' ) return false;
    if ( searchQuery ) { const q = searchQuery.toLowerCase(); return msg.contactName?.toLowerCase().includes( q ) || msg.phone?.includes( q ) || msg.content?.toLowerCase().includes( q ); }
    return true;
  } );
  const totalPages = Math.ceil( filteredMessages.length / ITEMS_PER_PAGE );
  const paginatedMessages = filteredMessages.slice( ( page - 1 ) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE );
  const inboundCount = messages.filter( m => m.direction === 'INBOUND' ).length;
  const outboundCount = messages.filter( m => m.direction === 'OUTBOUND' ).length;

  const anySmsModalOpen = showSendModal || showCampaignModal || showTemplateModal || ( showEditTemplateModal && !!editingTemplate ) || !!showContactPicker;

  const shellContent = (
    <>
      { !anySmsModalOpen && feedback }
      <PageShell title="SMS" subtitle="AWS End User Messaging \u00b7 send, campaigns, DLT registry" tabs={ TABS } defaultTab="aws">
        { ( activeTab ) => (
          <>
            {/* ===== AWS PINPOINT TAB ===== */ }
            { activeTab === 'aws' && (
              <div className="sms-tab-content">
                <div className="tab-header">
                  <div className="tab-header-left"><span className="provider-badge">AWS End User Messaging</span><span className="region-badge">us-east-1 \u00b7 ap-south-1</span></div>
                  <div className="tab-header-actions">
                    <Button variant="primary" onClick={ () => setShowSendModal( true ) }>Send SMS</Button>
                    <Button variant="secondary" onClick={ () => handleClearLogs() } disabled={ clearing } loading={ clearing }>Clear</Button>
                    <Button variant="secondary" icon="refresh" onClick={ loadAwsData } disabled={ loading } loading={ loading }>Refresh</Button>
                  </div>
                </div>
                <div className="controls-row">
                  <div className="filter-tabs">
                    <Button data-wcs="components-workspace-channels-sms" variant={ directionFilter === 'all' ? 'primary' : 'secondary' } glyph={ false } className={ directionFilter === 'all' ? 'active' : '' } onClick={ () => setDirectionFilter( 'all' ) }>All ({ messages.length })</Button>
                    <Button data-wcs="components-workspace-channels-sms" variant={ directionFilter === 'inbound' ? 'primary' : 'secondary' } glyph={ false } className={ directionFilter === 'inbound' ? 'active' : '' } onClick={ () => setDirectionFilter( 'inbound' ) }>? In ({ inboundCount })</Button>
                    <Button data-wcs="components-workspace-channels-sms" variant={ directionFilter === 'outbound' ? 'primary' : 'secondary' } glyph={ false } className={ directionFilter === 'outbound' ? 'active' : '' } onClick={ () => setDirectionFilter( 'outbound' ) }>? Out ({ outboundCount })</Button>
                  </div>
                  <WorkspaceSearchField label="Search messages" value={ searchQuery } onChange={ setSearchQuery } className="sms-search" />
                  <Pagination currentPage={ page } totalPages={ totalPages } onPageChange={ setPage } />
                </div>
                <div className="table-area">{ loading ? <div className="loading-state">Loading...</div> : loadError ? <div style={ { padding: 32, textAlign: 'center' } }><p style={ { color: '#374151', fontSize: 'var(--text-sm)', marginBottom: 8 } }>Failed to load SMS data</p><Button size="sm" variant="secondary" onClick={ () => loadAwsData() }>Retry</Button></div> : (
                  <Table<any> ariaLabel="SMS messages" keyField="messageId" data={ paginatedMessages } emptyMessage="No messages" columns={ [
                    { key: 'time', header: 'Time', cellClassName: 'time-cell', render: msg => new Date( msg.timestamp ).toLocaleString() },
                    { key: 'direction', header: 'Dir', render: msg => <span className={ msg.direction === 'INBOUND' ? 'dir-in' : 'dir-out' }>{ msg.direction === 'INBOUND' ? '?' : '?' }</span> },
                    { key: 'contactName', header: 'Contact', render: msg => msg.contactName || '-' },
                    { key: 'phone', header: 'Phone', headerClassName: 'hide-mobile', cellClassName: 'phone-cell hide-mobile' },
                    { key: 'content', header: 'Message', cellClassName: 'content-cell', render: msg => <span title={ msg.content }>{ msg.content?.substring( 0, 40 ) }{ msg.content?.length > 40 ? '...' : '' }</span> },
                    { key: 'status', header: 'Status', render: msg => <span className={ `st-badge ${msg.status?.toLowerCase()}` }>{ msg.status }</span> },
                  ] } />
                ) }</div>
              </div>
            ) }
            {/* ===== CAMPAIGN TAB ===== */ }
            { activeTab === 'campaign' && (
              <div className="sms-tab-content">
                <div className="tab-header">
                  <div className="tab-header-left"><span className="provider-badge">SMS Campaigns</span></div>
                  <div className="tab-header-actions">
                    <Button variant="primary" onClick={ () => { setShowCampaignModal( true ); loadContacts(); } }>New Campaign</Button>
                  </div>
                </div>
                <div className="table-area">
                  <Table<any> ariaLabel="SMS campaigns" keyField="id" data={ campaigns } emptyMessage="No campaigns yet" columns={ [
                    { key: 'name', header: 'Campaign', cellClassName: 'name-cell' },
                    { key: 'recipients', header: 'Recipients' },
                    { key: 'sent', header: 'Sent', cellClassName: 'success-cell' },
                    { key: 'delivered', header: 'Delivered' },
                    { key: 'failed', header: 'Failed', cellClassName: 'failed-cell' },
                    { key: 'createdAt', header: 'Date', cellClassName: 'time-cell', render: c => new Date( c.createdAt ).toLocaleDateString() },
                  ] } />
                </div>
              </div>
            ) }

            {/* ===== DLT TEMPLATES TAB ===== */ }
            { activeTab === 'templates' && (
              <div className="sms-tab-content">
                <div className="tab-header">
                  <div className="tab-header-left"><span className="provider-badge">DLT Templates</span><span className="region-badge">TRAI \u00b7 India</span></div>
                  <div className="tab-header-actions">
                    <Button variant="primary" onClick={ () => setShowTemplateModal( true ) }>Add Template</Button>
                    <Button variant="secondary" onClick={ handleSeedTemplates } disabled={ seeding } loading={ seeding }>Seed Defaults</Button>
                    <Button variant="secondary" icon="refresh" onClick={ loadTemplates } disabled={ templatesLoading } loading={ templatesLoading }>Refresh</Button>
                  </div>
                </div>
                <div className="table-area">{ templatesLoading ? <div className="loading-state">Loading...</div> : (
                  <Table<any> ariaLabel="DLT templates" keyField="templateId" data={ dltTemplates } emptyMessage={ <>No DLT templates. Click &quot;Add Template&quot; to register one, or &quot;Seed Defaults&quot; to add WA-Alert + ivr-default.</> } columns={ [
                    { key: 'templateId', header: 'Template ID', cellClassName: 'phone-cell' },
                    { key: 'name', header: 'Name', cellClassName: 'name-cell' },
                    { key: 'content', header: 'Content', cellClassName: 'content-cell', render: tpl => <span title={ tpl.content }>{ tpl.content?.substring( 0, 60 ) }{ tpl.content?.length > 60 ? '...' : '' }</span> },
                    { key: 'messageType', header: 'Type', render: tpl => <span className="st-badge">{ tpl.messageType }</span> },
                    { key: 'senderId', header: 'Sender' },
                    { key: 'actions', header: 'Actions', render: tpl => <><Button data-wcs="components-workspace-channels-sms" size="sm" variant="secondary" className="pick-btn" onClick={ () => handleEditTemplate( tpl ) }>Edit</Button> <Button data-wcs="components-workspace-channels-sms" size="sm" variant="secondary" className="pick-btn" onClick={ () => handleDeleteTemplate( tpl.templateId ) }>Delete</Button></> },
                  ] } />
                ) }</div>
                <div style={ { padding: '12px', background: 'var(--bg-secondary)', borderTop: '1px solid #f3f4f6', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' } }>
                  { dltTemplates.length } template(s) registered · PE ID: <code>1701179454998928358</code> · Sender: <code>WCDIGI</code> · Templates are managed in the DLT Templates tab
                </div>
              </div>
            ) }

            {/* ===== MODALS ===== */ }
            <Modal isOpen={ !!( showSendModal ) } onClose={ () => setShowSendModal( false ) } title="Send SMS (AWS)" size="sm" footer={ <><Button variant="secondary" onClick={ () => setShowSendModal( false ) }>Cancel</Button><Button variant="primary" onClick={ handleSendSms } loading={ sending } disabled={ !sendPhone || !sendContent }>Send</Button></> }>
              { feedback }
              <div className="form-group"><div className="input-row"><label data-public-integrated-field="" style={ { flex: 1 } }><span>Phone *</span><input type="tel" value={ sendPhone } onChange={ e => setSendPhone( e.target.value ) } placeholder="+1234567890" data-public-ui="" data-public-neutral-placeholder="" /></label><Button data-wcs="components-workspace-channels-sms" size="sm" variant="secondary" className="pick-btn" onClick={ () => setShowContactPicker( 'single' ) }>Contacts</Button></div></div>
              <label className="form-group" data-public-integrated-field=""><span>Message *</span><textarea value={ sendContent } onChange={ e => setSendContent( e.target.value ) } placeholder="Enter message..." rows={ 3 } data-public-ui="" data-public-neutral-placeholder="" /></label>
              { /* The `.form-group` caption is an UNASSOCIATED <label> - no `for`, no wrapped
                   control - so it was never a name source and the native control had no
                   accessible name at all. It stays where it is, keeping `.form-group label`'s
                   own type and spacing, and the control takes `ariaLabel`. */ }
              <div className="form-group"><label>Type</label><Select ariaLabel="Message type" value={ sendMessageType } onChange={ v => setSendMessageType( v ) } options={ SEND_TYPE_OPTIONS } /></div>
              { isIndianDestination( sendPhone ) ? (
                <div className="form-group">
                  <label>DLT Template * <span style={ { fontSize: 'var(--text-xs)', color: '#9ca3af' } }>required for +91 · TRAI DLT</span></label>
                  <Select ariaLabel="DLT template" value={ sendDltTemplateKey }
                    onChange={ v => setSendDltTemplateKey( v ) } options={ DLT_KEY_OPTIONS } />
                  <div style={ { marginTop: '6px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' } }>
                    Routes via <code>ap-south-1</code> · Sender <code>WCDIGI</code> · Entity <code>1701179454998928358</code> · Template <code>{ DLT_TEMPLATE_OPTIONS.find( t => t.key === sendDltTemplateKey )?.id }</code>
                    <br />Message body must match the approved DLT template content exactly.
                  </div>
                </div>
              ) : sendPhone ? (
                <div style={ { marginBottom: '12px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' } }>
                  Non-India destination · routes via <code>us-east-1</code> · no DLT fields applied
                </div>
              ) : null }
            </Modal>

            <Modal isOpen={ !!( showCampaignModal ) } onClose={ () => setShowCampaignModal( false ) } title="Create SMS Campaign" size="md" footer={ <><Button variant="secondary" onClick={ () => setShowCampaignModal( false ) }>Cancel</Button><Button variant="primary" onClick={ handleSendCampaign } loading={ campaignSending } disabled={ !campaignName || !campaignContent || selectedContacts.length === 0 }>Send to { selectedContacts.length }</Button></> }>
              { feedback }
              <label className="form-group" data-public-integrated-field=""><span>Name *</span><input type="text" value={ campaignName } onChange={ e => setCampaignName( e.target.value ) } placeholder="My Campaign" data-public-ui="" data-public-neutral-placeholder="" /></label>
              <label className="form-group" data-public-integrated-field=""><span>Message *</span><textarea value={ campaignContent } onChange={ e => setCampaignContent( e.target.value ) } placeholder="Enter message..." rows={ 3 } data-public-ui="" data-public-neutral-placeholder="" /></label>
              <div className="form-group"><label>Recipients ({ selectedContacts.length })</label><Button data-wcs="components-workspace-channels-sms" size="sm" variant="secondary" className="pick-btn full-w" onClick={ () => setShowContactPicker( 'campaign' ) }>Select Contacts</Button>
                { selectedContacts.length > 0 && ( <div className="tags">{ selectedContacts.map( id => { const c = contacts.find( x => x.contactId === id ); return c ? <span key={ id } className="tag">{ c.name } <Button data-wcs="components-workspace-channels-sms" variant="bare" onClick={ () => setSelectedContacts( prev => prev.filter( x => x !== id ) ) }>�</Button></span> : null; } ) }</div> ) }
              </div>
            </Modal>

            <Modal isOpen={ !!( showTemplateModal ) } onClose={ () => setShowTemplateModal( false ) } title="Add DLT Template" size="sm" footer={ <><Button variant="secondary" onClick={ () => setShowTemplateModal( false ) }>Cancel</Button><Button variant="primary" onClick={ handleCreateTemplate } loading={ tplSaving } disabled={ !tplId || !tplContent }>Save</Button></> }>
              { feedback }
              <label className="form-group" data-public-integrated-field=""><span>Template ID (DLT) *</span><input type="text" value={ tplId } onChange={ e => setTplId( e.target.value ) } placeholder="DLT Template ID from portal" data-public-ui="" data-public-neutral-placeholder="" /></label>
              <label className="form-group" data-public-integrated-field=""><span>Name</span><input type="text" value={ tplName } onChange={ e => setTplName( e.target.value ) } placeholder="e.g. Customer-Service IVR" data-public-ui="" data-public-neutral-placeholder="" /></label>
              <label className="form-group" data-public-integrated-field=""><span>Content *</span><textarea value={ tplContent } onChange={ e => setTplContent( e.target.value ) } placeholder="Template text with {#var#} placeholders" rows={ 4 } data-public-ui="" data-public-neutral-placeholder="" /></label>
              <div className="form-group"><label>Message Type</label><Select ariaLabel="DLT message type" value={ tplMessageType } onChange={ v => setTplMessageType( v ) } options={ TPL_MESSAGE_TYPE_OPTIONS } /></div>
            </Modal>

            {/* Edit DLT Template Modal */ }
            <Modal isOpen={ !!( showEditTemplateModal && editingTemplate ) } onClose={ () => setShowEditTemplateModal( false ) } title="Edit DLT Template" size="sm" footer={ <><Button variant="secondary" onClick={ () => setShowEditTemplateModal( false ) }>Cancel</Button><Button variant="primary" onClick={ handleUpdateTemplate } loading={ editTplSaving } disabled={ !editTplContent }>Update</Button></> }>
              { feedback }
              <label className="form-group" data-public-integrated-field=""><span>Template ID</span><input type="text" value={ editingTemplate?.templateId ?? '' } disabled data-public-ui="" /></label>
              <label className="form-group" data-public-integrated-field=""><span>Name</span><input type="text" value={ editTplName } onChange={ e => setEditTplName( e.target.value ) } data-public-ui="" /></label>
              <label className="form-group" data-public-integrated-field=""><span>Content *</span><textarea value={ editTplContent } onChange={ e => setEditTplContent( e.target.value ) } rows={ 4 } data-public-ui="" /></label>
              <div className="form-group"><label>Message Type</label><Select ariaLabel="DLT message type" value={ editTplMessageType } onChange={ v => setEditTplMessageType( v ) } options={ TPL_MESSAGE_TYPE_OPTIONS } /></div>
            </Modal>

            <Modal isOpen={ !!( showContactPicker ) } onClose={ () => setShowContactPicker( null ) } title={ `Select Contact${ showContactPicker === 'campaign' ? 's' : '' }` } size="sm" footer={ <><Button variant="secondary" onClick={ () => setShowContactPicker( null ) }>{ showContactPicker === 'campaign' ? 'Done' : 'Cancel' }</Button></> }>
              <WorkspaceSearchField label="Search contacts" value={ contactSearch } onChange={ setContactSearch } className="contact-search" />
              <div className="contact-list">{ loadingContacts ? <div className="loading-state">Loading...</div> : filteredContacts.length === 0 ? <div className="loading-state">No contacts</div> : (
                filteredContacts.slice( 0, 50 ).map( contact => ( <div key={ contact.contactId } className={ `contact-row ${selectedContacts.includes( contact.contactId ) ? 'selected' : ''}` } onClick={ () => selectContact( contact ) }><div className="contact-avatar">{ contact.name.charAt( 0 ).toUpperCase() }</div><div className="contact-details"><div className="c-name">{ contact.name }</div><div className="c-phone">{ contact.phone }</div></div>{ showContactPicker === 'campaign' && selectedContacts.includes( contact.contactId ) && <span className="check">?</span> }</div> ) )
              ) }</div>
            </Modal>
          </>
        ) }
      </PageShell>

      <style jsx>{ `
        .sms-tab-content { padding: 0; }
        .tab-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px; }
        .tab-header-left { display: flex; align-items: center; gap: 8px; }
        .tab-header-actions { display: flex; gap: 6px; flex-wrap: wrap; }
        .provider-badge { background: var(--lime); color: var(--text); padding: 3px 10px; border-radius: 6px; font-size: var(--text-xs); font-weight: 600; }
        .region-badge { background: #f3f4f6; color: var(--text-muted); padding: 3px 8px; border-radius: 4px; font-size: var(--text-xs); }
        .controls-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 10px; flex-wrap: wrap; }
        .filter-tabs { display: flex; gap: 4px; }
        .filter-tabs button { padding: 6px 12px; border: 1px solid var(--border); background: #fff; border-radius: 6px; cursor: pointer; font-size: var(--text-xs); min-height: 44px; } .filter-tabs :global(button[data-wcs="components-workspace-channels-sms"]){ padding: 6px 12px; border: 1px solid var(--border); background: #fff; border-radius: 6px; cursor: pointer; font-size: var(--text-xs); min-height: 44px; }
        .filter-tabs button.active { background: var(--lime); color: var(--accent); border-color: var(--accent); } .filter-tabs :global(button[data-wcs="components-workspace-channels-sms"].active){ background: var(--lime); color: var(--accent); border-color: var(--accent); }
        .sms-search { width: min(100%, 320px); }

        .table-area { background: #fff; border-radius: 12px; border: 1px solid var(--border); overflow: auto; }
        .loading-state { padding: 40px; text-align: center; color: var(--text-muted); }
        tr:hover { background: var(--bg-secondary); }
        .table-area :global(.time-cell) { font-size: var(--text-xs); color: var(--text-muted); }
        .table-area :global(.phone-cell) { font-family: monospace; color: var(--accent); font-size: var(--text-xs); }
        .table-area :global(.content-cell) { max-width: 200px; overflow: hidden; text-overflow: ellipsis; }
        .table-area :global(.name-cell) { font-weight: 500; color: var(--text); }
        .table-area :global(.success-cell) { color: var(--accent); font-weight: 500; }
        .table-area :global(.failed-cell) { color: var(--accent); font-weight: 500; }
        .dir-in { background: var(--lime); color: var(--text); padding: 2px 6px; border-radius: 4px; font-size: var(--text-xs); }
        .dir-out { background: var(--danger-light); color: var(--text); padding: 2px 6px; border-radius: 4px; font-size: var(--text-xs); }
        .st-badge { padding: 2px 6px; border-radius: 4px; font-size: var(--text-xs); background: #f1f5f9; color: var(--text-muted); }
        .st-badge.sent, .st-badge.delivered { background: var(--bg-secondary); color: var(--accent); }
        .st-badge.failed { background: var(--bg-secondary); color: var(--accent); }
        .empty-row { text-align: center; color: var(--text-muted); padding: 30px !important; }
        .form-group { margin-bottom: 14px; }
        .form-group label { display: block; font-size: var(--text-xs); font-weight: 500; margin-bottom: 5px; color: #374151; }
        .form-group input, .form-group textarea, .form-group select { width: 100%; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 8px; font-size: var(--text-sm); font-family: inherit; box-sizing: border-box; }
        .form-group input:focus, .form-group textarea:focus, .form-group select:focus { outline: none; border-color: var(--accent); }
        .input-row { display: flex; gap: 6px; }
        .input-row input { flex: 1; }
        .form-row { display: flex; gap: 10px; }
        .form-group.half { flex: 1; }
        .checkbox-label { display: flex !important; align-items: center; gap: 6px; cursor: pointer; }
        .checkbox-label input[type="checkbox"] { width: auto; margin: 0; }
        .pick-btn { padding: 8px 12px; background: var(--bg-secondary); border: 1px solid var(--accent); border-radius: 8px; color: #1a1a1a; font-size: var(--text-xs); cursor: pointer; } :global([data-wcs="components-workspace-channels-sms"].pick-btn){ padding: 8px 12px; background: var(--bg-secondary); border: 1px solid var(--accent); border-radius: 8px; color: #1a1a1a; font-size: var(--text-xs); cursor: pointer; }
        .pick-btn:hover { background: var(--bg-secondary); } :global([data-wcs="components-workspace-channels-sms"].pick-btn:hover){ background: var(--bg-secondary); }
        .pick-btn.full-w { width: 100%; } :global([data-wcs="components-workspace-channels-sms"].pick-btn.full-w){ width: 100%; }
        .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .tag { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; background: #f3f4f6; border-radius: 4px; font-size: var(--text-xs); }
        .tag button { background: none; border: none; cursor: pointer; font-size: var(--text-md); padding: 0; } .tag :global(button[data-wcs="components-workspace-channels-sms"]){ background: none; border: none; cursor: pointer; font-size: var(--text-md); padding: 0; }
        .contact-picker { max-width: 360px; }
        .contact-search { width:100%; margin-bottom:10px; }
        .contact-list { max-height: 280px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; }
        .contact-row { display: flex; align-items: center; gap: 10px; padding: 10px 12px; cursor: pointer; border-bottom: 1px solid #f3f4f6; min-height: 44px; }
        .contact-row:hover { background: var(--bg-secondary); }
        .contact-row.selected { background: var(--bg-secondary); }
        .contact-avatar { width: 36px; height: 36px; background: var(--lime); color: var(--text); border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 500; font-size: var(--text-sm); flex-shrink: 0; }
        .contact-details { flex: 1; }
        .c-name { font-size: var(--text-sm); font-weight: 500; color: var(--text); }
        .c-phone { font-size: var(--text-xs); color: var(--text-muted); font-family: monospace; }
        .check { color: var(--accent); font-weight: bold; }
        @media (max-width: 768px) {
          .tab-header { flex-direction: column; align-items: flex-start; }
          .controls-row { flex-direction: column; align-items: stretch; }
          .sms-search { width: min(100%, 320px); }
          .filter-tabs { flex-wrap: wrap; }
          .contact-picker { max-width: 100%; }
          .hide-mobile { display: none; }
          .table-area :global(.hide-mobile) { display: none; }
        }
        @media (max-width: 480px) {
          .tab-header-actions { width: 100%; }
          .tab-header-actions button { flex: 1; } .tab-header-actions :global(button[data-wcs="components-workspace-channels-sms"]){ flex: 1; }
          .filter-tabs { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; flex-wrap: nowrap; }
          .filter-tabs button { flex-shrink: 0; } .filter-tabs :global(button[data-wcs="components-workspace-channels-sms"]){ flex-shrink: 0; }
        }
      `}</style>
    </>
  );

  if ( embedded ) return shellContent;

  return (
    <Layout user={ user } onSignOut={ signOut }>
      <SEO title="SMS" description="SMS via AWS End User Messaging" />
      { shellContent }
    </Layout>
  );
};

export default SmsPage;
