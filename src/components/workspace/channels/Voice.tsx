import { scheduleRequest } from '../../../lib/scheduleRequest';
import { useInputsChanged } from '../../../lib/useInputsChanged';
import WorkspaceSearchField from '../../../components/ui/WorkspaceSearchField';
import EmptyState from '../../../components/ui/EmptyState';
/**
 * Voice workspace - current supported voice capabilities
 * Uses PageShell for section header + scrollable tab bar
 */
import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import PageShell, { ShellTab } from '../../../components/PageShell';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Table from '../../../components/ui/Table';
import Pagination from '../../../components/ui/Pagination';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useConfirm } from '../../../contexts/ConfirmContext';
import * as api from '../../../api/client';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }
interface Contact { contactId: string; name: string; phone: string; }
interface VoiceCall {
  callId: string; contactId: string; contactName?: string; phoneNumber: string;
  direction: string; status: string; duration: number; callType: string;
  message?: string; campaignId?: string; campaignName?: string; createdAt: string;
}
interface Campaign { id: string; name: string; recipients: number; connected: number; completed: number; failed: number; createdAt: string; }

const ITEMS_PER_PAGE = 25;
const TABS: ShellTab[] = [
  { id: 'aws', label: 'AWS' },
  { id: 'campaign', label: 'Campaign' },
];

const VoicePage: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
  const [ calls, setCalls ] = useState<VoiceCall[]>( [] );
  const [ campaigns, setCampaigns ] = useState<Campaign[]>( [] );
  const [ loading, setLoading ] = useState( true );
  const [ loadError, setLoadError ] = useState( false );
  const [ page, setPage ] = useState( 1 );
  const [ searchQuery, setSearchQuery ] = useState( '' );
  const [ directionFilter, setDirectionFilter ] = useState<'all' | 'inbound' | 'outbound'>( 'all' );
  const [ showCallModal, setShowCallModal ] = useState( false );
  const [ callPhone, setCallPhone ] = useState( '' );
  const [ callMessage, setCallMessage ] = useState( '' );
  const [ calling, setCalling ] = useState( false );
  const [ showCampaignModal, setShowCampaignModal ] = useState( false );
  const [ campaignName, setCampaignName ] = useState( '' );
  const [ campaignMessage, setCampaignMessage ] = useState( '' );
  const [ selectedContacts, setSelectedContacts ] = useState<string[]>( [] );
  const [ campaignSending, setCampaignSending ] = useState( false );
  const [ contacts, setContacts ] = useState<Contact[]>( [] );
  const [ showContactPicker, setShowContactPicker ] = useState<'single' | 'campaign' | null>( null );
  const [ contactSearch, setContactSearch ] = useState( '' );
  const [ loadingContacts, setLoadingContacts ] = useState( false );
  const [ clearing, setClearing ] = useState( false );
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

  const loadData = useCallback( async () => {
    setLoading( true );
    setLoadError( false );
    try
    {
      const [ callsData, contactsData ] = await Promise.all( [ api.listVoiceAwsCalls(), api.listContacts() ] );
      const contactMap = new Map<string, api.Contact>();
      contactsData.forEach( c => contactMap.set( c.contactId, c ) );
      let formattedCalls: VoiceCall[];
      if ( callsData.length > 0 )
      {
        formattedCalls = callsData.map( c => ( {
          callId: c.callId, contactId: c.contactId, contactName: contactMap.get( c.contactId )?.name,
          phoneNumber: c.phoneNumber || contactMap.get( c.contactId )?.phone || '', direction: c.direction || 'OUTBOUND',
          status: c.status || 'unknown', duration: c.duration || 0, callType: c.callType || 'tts',
          message: ( c as any ).messageText, campaignId: ( c as any ).campaignId, campaignName: ( c as any ).campaignName,
          createdAt: c.createdAt ? new Date( c.createdAt * 1000 ).toISOString() : new Date().toISOString()
        } ) );
      } else
      {
        const sharedCalls = await api.listVoiceCalls( undefined, 'aws' );
        formattedCalls = sharedCalls.map( c => ( {
          callId: c.callId, contactId: c.contactId, contactName: contactMap.get( c.contactId )?.name,
          phoneNumber: c.phoneNumber || contactMap.get( c.contactId )?.phone || '', direction: c.direction || 'OUTBOUND',
          status: c.status || 'unknown', duration: c.duration || 0, callType: c.callType || 'tts',
          message: '', campaignId: undefined, campaignName: undefined, createdAt: c.createdAt
        } ) );
      }
      formattedCalls.sort( ( a, b ) => new Date( b.createdAt ).getTime() - new Date( a.createdAt ).getTime() );
      setCalls( formattedCalls );
      const campaignMap = new Map<string, Campaign>();
      formattedCalls.filter( c => c.campaignId ).forEach( c => {
        const cid = c.campaignId!;
        if ( !campaignMap.has( cid ) ) campaignMap.set( cid, { id: cid, name: c.campaignName || cid, recipients: 0, connected: 0, completed: 0, failed: 0, createdAt: c.createdAt } );
        const camp = campaignMap.get( cid )!; camp.recipients++;
        if ( c.status === 'connected' || c.status === 'completed' ) camp.connected++;
        if ( c.status === 'completed' ) camp.completed++;
        if ( c.status === 'failed' ) camp.failed++;
      } );
      setCampaigns( Array.from( campaignMap.values() ).sort( ( a, b ) => new Date( b.createdAt ).getTime() - new Date( a.createdAt ).getTime() ) );
    } catch ( err ) { console.error( 'Load error:', err ); setLoadError( true ); toast.error( 'Failed to load data' ); } finally { setLoading( false ); }
  }, [ toast ] );

  useEffect( () => scheduleRequest( () => { loadData(); } ), [ loadData ] );
  if ( useInputsChanged( searchQuery, directionFilter ) ) { setPage( 1 ); }
  useEffect( () => scheduleRequest( () => { if ( showContactPicker ) loadContacts(); } ), [ showContactPicker, loadContacts ] );

  const filteredContacts = contacts.filter( c => c.name.toLowerCase().includes( contactSearch.toLowerCase() ) || c.phone.includes( contactSearch ) );
  const selectContact = ( contact: Contact ) => {
    if ( showContactPicker === 'single' ) { setCallPhone( contact.phone ); setShowContactPicker( null ); }
    else if ( showContactPicker === 'campaign' && !selectedContacts.includes( contact.contactId ) ) setSelectedContacts( prev => [ ...prev, contact.contactId ] );
    setContactSearch( '' );
  };
  const formatDuration = ( seconds: number ) => { if ( !seconds ) return '0:00'; const mins = Math.floor( seconds / 60 ); const secs = Math.round( seconds % 60 ); return `${mins}:${secs.toString().padStart( 2, '0' )}`; };

  const handleMakeCall = async () => {
    if ( !callPhone ) { toast.error( 'Phone number required' ); return; }
    setCalling( true );
    try
    {
      const result = await api.makeVoiceAwsCall( { phoneNumber: callPhone, messageText: callMessage || 'Hello, this is a call from WECARE Digital.', callType: 'tts' } );
      if ( result && ( result.callId || result.status ) ) { toast.success( 'Call initiated!' ); setShowCallModal( false ); setCallPhone( '' ); setCallMessage( '' ); await loadData(); }
      else toast.error( 'Failed to initiate call' );
    } catch ( err ) { toast.error( 'Failed to make call' ); } finally { setCalling( false ); }
  };

  const handleSendCampaign = async () => {
    if ( !campaignName.trim() || !campaignMessage.trim() || selectedContacts.length === 0 ) { toast.error( 'Campaign name, message, and contacts required' ); return; }
    setCampaignSending( true );
    try
    {
      let sent = 0, failed = 0;
      for ( const contactId of selectedContacts )
      {
        const contact = contacts.find( c => c.contactId === contactId );
        if ( !contact?.phone ) { failed++; continue; }
        try { const result = await api.makeVoiceAwsCall( { contactId, phoneNumber: contact.phone, messageText: campaignMessage, callType: 'tts' } ); if ( result && result.callId ) sent++; else failed++; } catch { failed++; }
        if ( sent % 5 === 0 ) await new Promise( r => setTimeout( r, 500 ) );
      }
      toast.success( `Campaign initiated: ${sent} calls, ${failed} failed` );
      setShowCampaignModal( false ); setCampaignName( '' ); setCampaignMessage( '' ); setSelectedContacts( [] ); await loadData();
    } catch ( err ) { toast.error( 'Campaign failed' ); } finally { setCampaignSending( false ); }
  };

  const handleClearLogs = async () => {
    if ( !( await confirm( 'Clear all voice logs?' ) ) ) return;
    setClearing( true );
    try
    {
      const response = await api.authFetch( `${process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api'}/voice-aws/clear-logs`, { method: 'DELETE' } );
      const result = await response.json();
      if ( result.success ) { toast.success( `Cleared logs` ); await loadData(); }
      else toast.error( result.error || 'Failed' );
    } catch ( err ) { toast.error( 'Failed to clear logs' ); } finally { setClearing( false ); }
  };

  const filteredCalls = calls.filter( call => {
    if ( directionFilter === 'inbound' && call.direction !== 'INBOUND' ) return false;
    if ( directionFilter === 'outbound' && call.direction !== 'OUTBOUND' ) return false;
    if ( searchQuery ) { const q = searchQuery.toLowerCase(); return call.contactName?.toLowerCase().includes( q ) || call.phoneNumber?.includes( q ) || call.status?.toLowerCase().includes( q ); }
    return true;
  } );
  const totalPages = Math.ceil( filteredCalls.length / ITEMS_PER_PAGE );
  const paginatedCalls = filteredCalls.slice( ( page - 1 ) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE );
  const inboundCount = calls.filter( c => c.direction === 'INBOUND' ).length;
  const outboundCount = calls.filter( c => c.direction === 'OUTBOUND' ).length;

  const shellContent = (
    <>
      { !( showCallModal || showCampaignModal ) && feedback }
      <PageShell title="Voice" subtitle="Business Calling — calls, campaigns and call records" tabs={ TABS } defaultTab="aws">
        { ( activeTab ) => (
          <>
            {/* ===== AWS PINPOINT TAB ===== */ }
            { activeTab === 'aws' && (
              <div className="voice-tab-content">
                <div className="tab-header">
                  <div className="tab-header-left"><span className="provider-badge">AWS</span><span className="region-badge">us-east-1</span></div>
                  <div className="tab-header-actions">
                    <Button variant="primary" onClick={ () => setShowCallModal( true ) }>Make Call</Button>
                    <Button variant="secondary" onClick={ handleClearLogs } disabled={ clearing } loading={ clearing }>Clear</Button>
                    <Button variant="secondary" icon="refresh" onClick={ loadData } disabled={ loading } loading={ loading }>Refresh</Button>
                  </div>
                </div>
                <div className="controls-row">
                  <div className="filter-tabs">
                    <Button data-wcs="components-workspace-channels-voice" variant={ directionFilter === 'all' ? 'primary' : 'secondary' } glyph={ false } className={ directionFilter === 'all' ? 'active' : '' } onClick={ () => setDirectionFilter( 'all' ) }>All ({ calls.length })</Button>
                    <Button data-wcs="components-workspace-channels-voice" variant={ directionFilter === 'inbound' ? 'primary' : 'secondary' } glyph={ false } className={ directionFilter === 'inbound' ? 'active' : '' } onClick={ () => setDirectionFilter( 'inbound' ) }>In ({ inboundCount })</Button>
                    <Button data-wcs="components-workspace-channels-voice" variant={ directionFilter === 'outbound' ? 'primary' : 'secondary' } glyph={ false } className={ directionFilter === 'outbound' ? 'active' : '' } onClick={ () => setDirectionFilter( 'outbound' ) }>Out ({ outboundCount })</Button>
                  </div>
                  <WorkspaceSearchField label="Search calls" value={ searchQuery } onChange={ setSearchQuery } className="v-search" />
                  <Pagination currentPage={ page } totalPages={ totalPages } onPageChange={ setPage } />
                </div>
                <div className="table-area">{ loading ? <div className="loading-state">Loading...</div> : (
                  <Table<any> ariaLabel="Call log" keyField="callId" data={ paginatedCalls } emptyMessage="No calls" columns={ [
                    { key: 'time', header: 'Time', cellClassName: 'time-cell', render: call => new Date( call.createdAt ).toLocaleString() },
                    { key: 'direction', header: 'Dir', render: call => <span className={ call.direction === 'INBOUND' ? 'dir-in' : 'dir-out' }>{ call.direction === 'INBOUND' ? '?' : '?' }</span> },
                    { key: 'contactName', header: 'Contact', render: call => call.contactName || '-' },
                    { key: 'phoneNumber', header: 'Phone', headerClassName: 'hide-mobile', cellClassName: 'phone-cell hide-mobile' },
                    { key: 'duration', header: 'Duration', render: call => formatDuration( call.duration ) },
                    { key: 'callType', header: 'Type', render: call => <span className="type-badge">{ call.callType }</span> },
                    { key: 'status', header: 'Status', render: call => <span className={ `st-badge ${call.status?.toLowerCase()}` }>{ call.status }</span> },
                  ] } />
                ) }</div>
              </div>
            ) }

            {/* ===== CAMPAIGN TAB ===== */ }
            { activeTab === 'campaign' && (
              <div className="voice-tab-content">
                <div className="tab-header">
                  <div className="tab-header-left"><span className="provider-badge">Voice Campaigns</span></div>
                  <div className="tab-header-actions">
                    <Button variant="primary" onClick={ () => { setShowCampaignModal( true ); loadContacts(); } }>New Campaign</Button>
                  </div>
                </div>
                <div className="table-area">
                  <Table<any> ariaLabel="Voice campaigns" keyField="id" data={ campaigns } emptyMessage="No campaigns yet" columns={ [
                    { key: 'name', header: 'Campaign', cellClassName: 'name-cell' },
                    { key: 'recipients', header: 'Recipients' },
                    { key: 'connected', header: 'Connected', cellClassName: 'success-cell' },
                    { key: 'completed', header: 'Completed' },
                    { key: 'failed', header: 'Failed', cellClassName: 'failed-cell' },
                    { key: 'createdAt', header: 'Date', cellClassName: 'time-cell', render: c => new Date( c.createdAt ).toLocaleDateString() },
                  ] } />
                </div>
              </div>
            ) }

            {/* ===== MODALS ===== */ }
            <Modal isOpen={ !!( showCallModal ) } onClose={ () => setShowCallModal( false ) } title="Make Voice Call (AWS)" size="sm" footer={ <><Button variant="secondary" onClick={ () => setShowCallModal( false ) }>Cancel</Button><Button variant="primary" onClick={ handleMakeCall } loading={ calling } disabled={ !callPhone }>Call</Button></> }>
              { feedback }
              <div className="form-group"><div className="input-row"><label data-public-integrated-field="" style={ { flex: 1 } }><span>Phone *</span><input type="tel" value={ callPhone } onChange={ e => setCallPhone( e.target.value ) } placeholder="+1234567890" data-public-ui="" data-public-neutral-placeholder="" /></label><Button data-wcs="components-workspace-channels-voice" size="sm" variant="secondary" className="pick-btn" onClick={ () => setShowContactPicker( 'single' ) }>Contacts</Button></div></div>
              <label className="form-group" data-public-integrated-field=""><span>Message (TTS)</span><textarea value={ callMessage } onChange={ e => setCallMessage( e.target.value ) } placeholder="Message to be spoken..." rows={ 3 } data-public-ui="" data-public-neutral-placeholder="" /></label>
            </Modal>

            <Modal isOpen={ !!( showCampaignModal ) } onClose={ () => setShowCampaignModal( false ) } title="Create Voice Campaign" size="md" footer={ <><Button variant="secondary" onClick={ () => setShowCampaignModal( false ) }>Cancel</Button><Button variant="primary" onClick={ handleSendCampaign } loading={ campaignSending } disabled={ !campaignName || !campaignMessage || selectedContacts.length === 0 }>Call { selectedContacts.length }</Button></> }>
              { feedback }
              <label className="form-group" data-public-integrated-field=""><span>Name *</span><input type="text" value={ campaignName } onChange={ e => setCampaignName( e.target.value ) } placeholder="My Campaign" data-public-ui="" data-public-neutral-placeholder="" /></label>
              <label className="form-group" data-public-integrated-field=""><span>Voice Message (TTS) *</span><textarea value={ campaignMessage } onChange={ e => setCampaignMessage( e.target.value ) } placeholder="Message to be spoken..." rows={ 3 } data-public-ui="" data-public-neutral-placeholder="" /></label>
              <div className="form-group"><label>Recipients ({ selectedContacts.length })</label><Button data-wcs="components-workspace-channels-voice" size="sm" variant="secondary" className="pick-btn full-w" onClick={ () => setShowContactPicker( 'campaign' ) }>Select Contacts</Button>
                { selectedContacts.length > 0 && ( <div className="tags">{ selectedContacts.map( id => { const c = contacts.find( x => x.contactId === id ); return c ? <span key={ id } className="tag">{ c.name } <Button data-wcs="components-workspace-channels-voice" variant="bare" onClick={ () => setSelectedContacts( prev => prev.filter( x => x !== id ) ) }>�</Button></span> : null; } ) }</div> ) }
              </div>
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
        .voice-tab-content { padding: 0; }
        .tab-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px; }
        .tab-header-left { display: flex; align-items: center; gap: 8px; }
        .tab-header-actions { display: flex; gap: 6px; flex-wrap: wrap; }
        .provider-badge { background: var(--lime); color: var(--text); padding: 3px 10px; border-radius: 6px; font-size: var(--text-xs); font-weight: 600; }
        .region-badge { background: #f3f4f6; color: var(--text-muted); padding: 3px 8px; border-radius: 4px; font-size: var(--text-xs); }
        .controls-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 10px; flex-wrap: wrap; }
        .filter-tabs { display: flex; gap: 4px; }
        .filter-tabs button { padding: 6px 12px; border: 1px solid var(--border); background: #fff; border-radius: 6px; cursor: pointer; font-size: var(--text-xs); min-height: 44px; } .filter-tabs :global(button[data-wcs="components-workspace-channels-voice"]){ padding: 6px 12px; border: 1px solid var(--border); background: #fff; border-radius: 6px; cursor: pointer; font-size: var(--text-xs); min-height: 44px; }
        .filter-tabs button.active { background: var(--lime); color: var(--accent); border-color: var(--accent); } .filter-tabs :global(button[data-wcs="components-workspace-channels-voice"].active){ background: var(--lime); color: var(--accent); border-color: var(--accent); }
        .v-search { width: min(100%, 320px); }

        .table-area { background: #fff; border-radius: 12px; border: 1px solid var(--border); overflow: auto; }
        .loading-state { padding: 40px; text-align: center; color: var(--text-muted); }
        tr:hover { background: var(--bg-secondary); }
        .table-area :global(.time-cell) { font-size: var(--text-xs); color: var(--text-muted); }
        .table-area :global(.phone-cell) { font-family: monospace; color: var(--accent); font-size: var(--text-xs); }
        .table-area :global(.name-cell) { font-weight: 500; color: var(--text); }
        .table-area :global(.success-cell) { color: var(--accent); font-weight: 500; }
        .table-area :global(.failed-cell) { color: var(--accent); font-weight: 500; }
        .dir-in { background: var(--lime); color: var(--text); padding: 2px 6px; border-radius: 4px; font-size: var(--text-xs); }
        .dir-out { background: var(--danger-light); color: var(--text); padding: 2px 6px; border-radius: 4px; font-size: var(--text-xs); }
        .type-badge { padding: 2px 6px; border-radius: 4px; font-size: var(--text-xs); background: #f3f4f6; color: #374151; }
        .st-badge { padding: 2px 6px; border-radius: 4px; font-size: var(--text-xs); background: #f1f5f9; color: var(--text-muted); }
        .st-badge.connected, .st-badge.completed { background: var(--bg-secondary); color: var(--accent); }
        .st-badge.initiated, .st-badge.sent { background: #eff6ff; color: #1d4ed8; }
        .st-badge.failed { background: var(--bg-secondary); color: var(--accent); }
        .empty-row { text-align: center; color: var(--text-muted); padding: 30px !important; }
        .form-group { margin-bottom: 14px; }
        .form-group label { display: block; font-size: var(--text-xs); font-weight: 500; margin-bottom: 5px; color: #374151; }
        .form-group input, .form-group textarea { width: 100%; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 8px; font-size: var(--text-sm); font-family: inherit; box-sizing: border-box; }
        .form-group input:focus, .form-group textarea:focus { outline: none; border-color: var(--accent); }
        .input-row { display: flex; gap: 6px; }
        .input-row input { flex: 1; }
        .pick-btn { padding: 8px 12px; background: var(--bg-secondary); border: 1px solid var(--accent); border-radius: 8px; color: #1a1a1a; font-size: var(--text-xs); cursor: pointer; } :global([data-wcs="components-workspace-channels-voice"].pick-btn){ padding: 8px 12px; background: var(--bg-secondary); border: 1px solid var(--accent); border-radius: 8px; color: #1a1a1a; font-size: var(--text-xs); cursor: pointer; }
        .pick-btn:hover { background: var(--bg-secondary); } :global([data-wcs="components-workspace-channels-voice"].pick-btn:hover){ background: var(--bg-secondary); }
        .pick-btn.full-w { width: 100%; } :global([data-wcs="components-workspace-channels-voice"].pick-btn.full-w){ width: 100%; }
        .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .tag { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; background: #f3f4f6; border-radius: 4px; font-size: var(--text-xs); }
        .tag button { background: none; border: none; cursor: pointer; font-size: var(--text-md); padding: 0; } .tag :global(button[data-wcs="components-workspace-channels-voice"]){ background: none; border: none; cursor: pointer; font-size: var(--text-md); padding: 0; }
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
          .v-search { width: min(100%, 320px); }
          .filter-tabs { flex-wrap: wrap; }
          .contact-picker { max-width: 100%; }
          .hide-mobile { display: none; }
          .table-area :global(.hide-mobile) { display: none; }
        }
        @media (max-width: 480px) {
          .tab-header-actions { width: 100%; }
          .tab-header-actions button { flex: 1; } .tab-header-actions :global(button[data-wcs="components-workspace-channels-voice"]){ flex: 1; }
          .filter-tabs { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; flex-wrap: nowrap; }
          .filter-tabs button { flex-shrink: 0; } .filter-tabs :global(button[data-wcs="components-workspace-channels-voice"]){ flex-shrink: 0; }
        }
      `}</style>
    </>
  );

  if ( embedded ) return shellContent;

  return (
    <Layout user={ user } onSignOut={ signOut }>
      <SEO title="Voice" description="Business Calling — calls, campaigns and call records" />
      { shellContent }
    </Layout>
  );
};

export default VoicePage;
