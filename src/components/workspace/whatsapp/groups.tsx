/**
 * WhatsApp Groups Management — Full Feature
 * Cloud API Groups: create, manage, message, settings, privacy, image
 *
 * Limits: 512 participants/group, 10K groups/phone, invite-only
 * Messages: text, image, video, document, audio, templates (recipient_type=group)
 * Privacy: messaging_permission (all|admins), member_visibility (all|admins)
 * Ref: https://developers.facebook.com/docs/whatsapp/cloud-api
 */
import { useCallback } from 'react';
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React, { useState, useEffect } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useActionCopy } from '../../../hooks/useActionCopy';
import { useConfirm } from '../../../contexts/ConfirmContext';
import * as api from '../../../api/client';
import { MaskedWaId, useConfirmDanger } from '../../../components/wa';
import { WHATSAPP_PHONES } from '../../../config/constants';
import Select, { type SelectOption } from '../../../components/ui/Select';
import Button from '../../../components/ui/Button';
import { CopyAnnouncer } from '../../ui/ContextualFeedback';
import Tabs from '../../../components/ui/Tabs';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }
const MAX_P = 512;

const WABAS = [
  { id: WHATSAPP_PHONES.primary.wabaId, phoneId: WHATSAPP_PHONES.primary.id, metaId: WHATSAPP_PHONES.primary.metaPhoneId, name: WHATSAPP_PHONES.primary.name, display: WHATSAPP_PHONES.primary.display },
  { id: WHATSAPP_PHONES.secondary.wabaId, phoneId: WHATSAPP_PHONES.secondary.id, metaId: WHATSAPP_PHONES.secondary.metaPhoneId, name: WHATSAPP_PHONES.secondary.name, display: WHATSAPP_PHONES.secondary.display },
];

const card = { padding: 12, background: '#fff', borderRadius: 6, border: '1px solid var(--border)', marginBottom: 16 };

const NEW_APPROVAL_OPTIONS: SelectOption[] = [
  { value: 'auto_approve', label: 'Auto-approve joins' },
  { value: 'approval_required', label: 'Require approval' },
];
const MESSAGING_PERMISSION_OPTIONS: SelectOption[] = [
  { value: 'all', label: 'Everyone' },
  { value: 'admins', label: 'Admins only' },
];
const MEMBER_VISIBILITY_OPTIONS: SelectOption[] = [
  { value: 'all', label: 'All members visible' },
  { value: 'admins', label: 'Hidden (admins only)' },
];
const JOIN_APPROVAL_OPTIONS: SelectOption[] = [
  { value: 'auto_approve', label: 'Auto-approve' },
  { value: 'approval_required', label: 'Require approval' },
];
/** Layout only: the three settings rows are flex children beside a 140px caption. */
const SETTING_SELECT_STYLE: React.CSSProperties = { flex: '0 0 200px' };

const GroupsPage: React.FC<PageProps> = ( { signOut, user, embedded = false } ) => {
  const { toast, feedback } = useInlineNotice();
  const copy = useActionCopy();
  const confirm = useConfirm();
  const confirmDanger = useConfirmDanger();
  const [ waba, setWaba ] = useState( WABAS[ 0 ] );
  const [ groups, setGroups ] = useState<any[]>( [] );
  const [ loading, setLoading ] = useState( false );
  const [ showCreate, setShowCreate ] = useState( false );
  const [ newSubject, setNewSubject ] = useState( '' );
  const [ newDesc, setNewDesc ] = useState( '' );
  const [ newApproval, setNewApproval ] = useState( 'auto_approve' );
  const [ creating, setCreating ] = useState( false );
  const [ sel, setSel ] = useState<any>( null );
  const [ detail, setDetail ] = useState<any>( null );
  const [ msgText, setMsgText ] = useState( '' );
  const [ msgType, setMsgType ] = useState<'text' | 'image' | 'document'>( 'text' );
  const [ mediaUrl, setMediaUrl ] = useState( '' );
  const [ caption, setCaption ] = useState( '' );
  const [ sending, setSending ] = useState( false );
  const [ inviteLink, setInviteLink ] = useState( '' );
  const [ joinReqs, setJoinReqs ] = useState<any[]>( [] );
  const [ showSettings, setShowSettings ] = useState( false );
  const [ imageUrl, setImageUrl ] = useState( '' );

  const load = useCallback( async ( w: typeof WABAS[ 0 ] ) => { setLoading( true ); try { setGroups( await api.listGroups( w.id, w.metaId ) ); } catch { toast.error( 'Failed to load groups' ); } setLoading( false ); }, [toast] );
  useEffect( () => scheduleRequest( () => { load( waba ); } ), [load, waba] );

  const handleCreate = async () => {
    if ( !newSubject.trim() ) return;
    setCreating( true );
    try
    {
      const r = await api.createGroup( waba.metaId, newSubject.trim(), newDesc.trim() || undefined, undefined, newApproval );
      if ( r ) { toast.success( 'Group created — share invite link to add members' ); setShowCreate( false ); setNewSubject( '' ); setNewDesc( '' ); load( waba ); }
      else toast.error( 'Create failed' );
    } catch { toast.error( 'Create failed' ); }
    setCreating( false );
  };

  const viewDetail = async ( g: any ) => {
    setSel( g ); setInviteLink( '' ); setJoinReqs( [] ); setShowSettings( false );
    const d = await api.getGroup( g.id );
    setDetail( d );
  };

  const handleSend = async () => {
    if ( !sel ) return;
    setSending( true );
    try
    {
      if ( msgType === 'text' )
      {
        if ( !msgText.trim() ) { setSending( false ); return; }
        const r = await api.sendGroupMessage( waba.metaId, sel.id, msgText.trim() );
        if ( r?.success ) { toast.success( 'Sent' ); setMsgText( '' ); } else toast.error( 'Send failed' );
      } else
      {
        if ( !mediaUrl.trim() ) { toast.error( 'Media URL required' ); setSending( false ); return; }
        const r = await api.sendGroupMessage( waba.metaId, sel.id, '', { type: msgType, mediaUrl: mediaUrl.trim(), caption: caption.trim() || undefined } );
        if ( r?.success ) { toast.success( `${msgType} sent` ); setMediaUrl( '' ); setCaption( '' ); } else toast.error( 'Send failed' );
      }
    } catch { toast.error( 'Send failed' ); }
    setSending( false );
  };

  const handleUpdateSettings = async ( key: string, value: string ) => {
    if ( !sel ) return;
    const ok = await api.updateGroupSettings( sel.id, { [ key ]: value } as any );
    if ( ok ) { toast.success( `${key} updated` ); viewDetail( sel ); } else toast.error( 'Update failed' );
  };

  const handleSetImage = async () => {
    if ( !sel || !imageUrl.trim() ) return;
    const ok = await api.setGroupImage( sel.id, imageUrl.trim() );
    if ( ok ) { toast.success( 'Group image updated' ); setImageUrl( '' ); } else toast.error( 'Image upload failed' );
  };

  const pCount = detail?.total_participant_count || 0;
  const remaining = MAX_P - pCount;

  const content = (
    <>
        { feedback }
      <SEO title="WhatsApp Groups" description="Manage WhatsApp Groups" noindex />
      <div className="inner-page-container" style={ { background: '#fff' } }>
        <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 } }>
          <h2 style={ { margin: 0, fontSize: 20 } }>WhatsApp Groups</h2>
          <Button variant="primary" size="sm" onClick={ () => setShowCreate( true ) }>+ Create Group</Button>
        </div>

        <div style={ { background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: 14, marginBottom: 20, fontSize: 'var(--text-sm)' } }>
          <strong>Groups API</strong> — Up to { MAX_P } members/group (invite-only). Supports text, image, video, document, audio, and template messages.
          Privacy: admin-only posting, hidden member list. <a href="https://developers.facebook.com/docs/whatsapp/cloud-api" target="_blank" rel="noopener noreferrer" style={ { color: 'var(--accent)' } }>Docs ↗</a>
        </div>

        <div style={ { marginBottom: 20 } }>
          <Tabs
            items={ WABAS.map( w => ( { id: w.id, label: `${ w.name } (${ w.display })` } ) ) }
            activeTab={ waba.id }
            onChange={ id => { const w = WABAS.find( x => x.id === id ); if ( w ) { setWaba( w ); setSel( null ); setDetail( null ); } } }
          />
        </div>

        { showCreate && (
          <div style={ { ...card, background: 'var(--bg-secondary)', padding: 20, marginBottom: 20 } }>
            <h3 style={ { margin: '0 0 12px', fontSize: 'var(--text-base)' } }>Create New Group</h3>
            <p style={ { fontSize: 'var(--text-xs)', color: '#666', margin: '0 0 12px' } }>Invite-only. Share the invite link after creation.</p>
            <div style={ { display: 'grid', gap: 10, marginBottom: 12 } }>
              <label data-public-integrated-field=""><span>Group name</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" value={ newSubject } onChange={ e => setNewSubject( e.target.value ) } placeholder="Group name" /></label>
              <label data-public-integrated-field=""><span>Description (optional)</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" value={ newDesc } onChange={ e => setNewDesc( e.target.value ) } placeholder="Description (optional)" /></label>
              <Select ariaLabel="Join approval" value={ newApproval } onChange={ v => setNewApproval( v ) }
                options={ NEW_APPROVAL_OPTIONS } />
            </div>
            <div style={ { display: 'flex', gap: 8 } }>
              <Button variant="primary" size="sm" onClick={ handleCreate } disabled={ creating }>{ creating ? 'Creating...' : 'Create' }</Button>
              <Button variant="secondary" size="sm" onClick={ () => setShowCreate( false ) }>Cancel</Button>
            </div>
          </div>
        ) }

        { loading ? <p>Loading...</p> : groups.length === 0 ? (
          <div style={ { textAlign: 'center', padding: 40, color: '#666' } }><p>No groups found</p></div>
        ) : (
          <div style={ { display: 'grid', gap: 12 } }>
            { groups.map( g => (
              <div key={ g.id } style={ { ...card, marginBottom: 0 } }>
                <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }>
                  <div>
                    <span style={ { fontWeight: 600, fontSize: 'var(--text-md)' } }>{ g.subject || 'Unnamed' }</span>
                    { g.total_participant_count != null && <span style={ { marginLeft: 8, fontSize: 'var(--text-xs)', color: '#666' } }>{ g.total_participant_count }/{ MAX_P }</span> }
                  </div>
                  <div style={ { display: 'flex', gap: 6 } }>
                    <Button variant="secondary" size="sm" onClick={ () => viewDetail( g ) }>Details</Button>
                    <Button variant="danger" size="sm" onClick={ async () => { if ( await confirmDanger( 'delete', `Delete group "${g.subject || g.id}"? This cannot be undone.` ) ) { const ok = await api.deleteGroup( g.id ); if ( ok ) { toast.success( 'Deleted' ); setSel( null ); load( waba ); } } } }
                     >Delete</Button>
                  </div>
                </div>
                <div style={ { fontSize: 'var(--text-xs)', color: '#999', marginTop: 4 } }>{ g.id }</div>
              </div>
            ) ) }
          </div>
        ) }

        {/* Detail Panel */ }
        { sel && (
          <div style={ { marginTop: 20, background: 'var(--bg-secondary)', padding: 20, borderRadius: 8, border: '1px solid var(--border)' } }>
            <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 } }>
              <h3 style={ { margin: 0, fontSize: 'var(--text-base)' } }>{ detail?.subject || sel.subject || 'Group' }</h3>
              <div style={ { display: 'flex', gap: 6 } }>
                <Button variant="secondary" size="sm" onClick={ () => setShowSettings( !showSettings ) }>⚙ Settings</Button>
                <Button variant="secondary" size="sm" onClick={ () => { setSel( null ); setDetail( null ); setInviteLink( '' ); } }>Close</Button>
              </div>
            </div>

            { detail && (
              <div style={ { fontSize: 'var(--text-sm)', marginBottom: 16, display: 'grid', gap: 4 } }>
                <div><span style={ { color: '#666' } }>Description:</span> { detail.description || 'None' }</div>
                <div><span style={ { color: '#666' } }>Join mode:</span> { detail.join_approval_mode || 'auto_approve' }</div>
                <div><span style={ { color: '#666' } }>Messaging:</span> { detail.messaging_permission === 'admins' ? '🔒 Admin-only' : '💬 Everyone can post' }</div>
                <div><span style={ { color: '#666' } }>Member visibility:</span> { detail.member_visibility === 'admins' ? '🔒 Hidden (admins only)' : '👥 Visible to all' }</div>
                <div><span style={ { color: '#666' } }>Participants:</span> <strong>{ pCount }/{ MAX_P }</strong> <span style={ { color: '#16a34a' } }>({ remaining } slots)</span></div>
                { detail.suspended && <div style={ { color: '#374151' } }>⚠ Suspended</div> }
              </div>
            ) }

            {/* Settings Panel */ }
            { showSettings && (
              <div style={ card }>
                <h4 style={ { fontSize: 'var(--text-md)', margin: '0 0 12px' } }>Group Settings & Privacy</h4>
                <div style={ { display: 'grid', gap: 10 } }>
                  <div style={ { display: 'flex', alignItems: 'center', gap: 8 } }>
                    <span style={ { fontSize: 'var(--text-sm)', minWidth: 140 } }>Who can post:</span>
                    <Select ariaLabel="Who can post" value={ detail?.messaging_permission || 'all' }
                      onChange={ v => handleUpdateSettings( 'messaging_permission', v ) }
                      options={ MESSAGING_PERMISSION_OPTIONS } style={ SETTING_SELECT_STYLE } />
                  </div>
                  <div style={ { display: 'flex', alignItems: 'center', gap: 8 } }>
                    <span style={ { fontSize: 'var(--text-sm)', minWidth: 140 } }>Member visibility:</span>
                    <Select ariaLabel="Member visibility" value={ detail?.member_visibility || 'all' }
                      onChange={ v => handleUpdateSettings( 'member_visibility', v ) }
                      options={ MEMBER_VISIBILITY_OPTIONS } style={ SETTING_SELECT_STYLE } />
                  </div>
                  <div style={ { display: 'flex', alignItems: 'center', gap: 8 } }>
                    <span style={ { fontSize: 'var(--text-sm)', minWidth: 140 } }>Join approval:</span>
                    <Select ariaLabel="Join approval" value={ detail?.join_approval_mode || 'auto_approve' }
                      onChange={ v => handleUpdateSettings( 'join_approval_mode', v ) }
                      options={ JOIN_APPROVAL_OPTIONS } style={ SETTING_SELECT_STYLE } />
                  </div>
                  <div style={ { borderTop: '1px solid var(--border)', paddingTop: 10 } }>
                    <span style={ { fontSize: 'var(--text-sm)', color: '#666' } }>Group Image (URL to square PNG/JPG):</span>
                    <div style={ { display: 'flex', gap: 8, marginTop: 4 } }>
                      <label data-public-integrated-field=""><span>Group image URL</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" value={ imageUrl } onChange={ e => setImageUrl( e.target.value ) } placeholder="https://example.com/image.png" /></label>
                      <Button variant="primary" size="sm" onClick={ handleSetImage }>Set Image</Button>
                    </div>
                  </div>
                </div>
              </div>
            ) }

            {/* Invite Link */ }
            <div style={ card }>
              <h4 style={ { fontSize: 'var(--text-md)', margin: '0 0 8px' } }>Invite Link</h4>
              { inviteLink ? (
                <div style={ { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } }>
                  <code style={ { fontSize: 'var(--text-xs)', background: '#f3f4f6', padding: '4px 8px', borderRadius: 4, wordBreak: 'break-all' } }>{ inviteLink }</code>
                  <Button variant="secondary" size="sm" type="button" status={ copy.isCopied( inviteLink ) ? 'done' : copy.isFailed( inviteLink ) ? 'failed' : 'idle' } onClick={ () => { void copy( inviteLink ); } }>Copy</Button>
                  <CopyAnnouncer copied={ copy.isCopied( inviteLink ) } failed={ copy.isFailed( inviteLink ) } />
                  <Button variant="secondary" size="sm" onClick={ async () => { if ( await confirm( 'Reset link?' ) ) { const l = await api.resetGroupInviteLink( sel.id ); if ( l ) { setInviteLink( l ); toast.success( 'Reset' ); } } } }
                   >Reset</Button>
                </div>
              ) : (
                <Button variant="primary" size="sm" onClick={ async () => { const l = await api.getGroupInviteLink( sel.id ); if ( l ) { setInviteLink( l ); toast.success( 'Fetched' ); } } }>Get Invite Link</Button>
              ) }
            </div>

            {/* Join Requests — shown for approval_required groups, also always show with a load button */ }
            <div style={ card }>
              <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 } }>
                <h4 style={ { fontSize: 'var(--text-md)', margin: 0 } }>Join Requests</h4>
                <div style={ { display: 'flex', gap: 6 } }>
                  { joinReqs.length > 0 && (
                    <Button variant="primary" size="sm" onClick={ async () => {
                      const ids = joinReqs.map( ( r: any ) => r.join_request_id );
                      await api.approveGroupJoinRequests( sel.id, ids );
                      toast.success( `Approved ${ids.length} request(s)` );
                      setJoinReqs( await api.getGroupJoinRequests( sel.id ) );
                      viewDetail( sel );
                    } }>Approve All ({ joinReqs.length })</Button>
                  ) }
                  <Button variant="secondary" size="sm" onClick={ async () => { setJoinReqs( await api.getGroupJoinRequests( sel.id ) ); } }>Refresh</Button>
                </div>
              </div>
              { joinReqs.length === 0 ? <p style={ { fontSize: 'var(--text-xs)', color: '#666', margin: 0 } }>No pending requests</p> : (
                <div style={ { display: 'grid', gap: 6 } }>
                  { joinReqs.map( ( r: any ) => (
                    <div key={ r.join_request_id } style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: 4 } }>
                      <span style={ { fontSize: 'var(--text-sm)' } }><MaskedWaId value={ r.wa_id } allowReveal /></span>
                      <div style={ { display: 'flex', gap: 4 } }>
                        <Button variant="primary" size="sm" onClick={ async () => { await api.approveGroupJoinRequests( sel.id, [ r.join_request_id ] ); toast.success( 'Approved' ); setJoinReqs( await api.getGroupJoinRequests( sel.id ) ); viewDetail( sel ); } }>Approve</Button>
                        <Button variant="secondary" size="sm" onClick={ async () => { await api.rejectGroupJoinRequests( sel.id, [ r.join_request_id ] ); toast.success( 'Rejected' ); setJoinReqs( await api.getGroupJoinRequests( sel.id ) ); } }>Reject</Button>
                      </div>
                    </div>
                  ) ) }
                </div>
              ) }
            </div>

            {/* Participants */ }
            { detail?.participants && (
              <div style={ { marginBottom: 16 } }>
                <h4 style={ { fontSize: 'var(--text-md)', marginBottom: 8 } }>Participants ({ pCount })</h4>
                <div style={ { display: 'flex', flexWrap: 'wrap', gap: 6 } }>
                  { ( detail.participants.data || detail.participants || [] ).map( ( p: any, i: number ) => (
                    <span key={ i } style={ { padding: '4px 10px', background: 'var(--border)', borderRadius: 16, fontSize: 'var(--text-xs)', display: 'flex', alignItems: 'center', gap: 4 } }>
                      <MaskedWaId value={ p.wa_id || p } allowReveal />
                      <Button variant="ghost" size="sm" iconOnly icon="close" ariaLabel="Remove" onClick={ async () => { if ( await confirm( `Remove ${p.wa_id || p}?` ) ) { await api.manageGroupParticipants( sel.id, [ p.wa_id || p ], 'remove' ); toast.success( 'Removed' ); viewDetail( sel ); } } }
                       />
                    </span>
                  ) ) }
                </div>
              </div>
            ) }

            {/* Send Message — supports text, image, document */ }
            <div style={ card }>
              <h4 style={ { fontSize: 'var(--text-md)', margin: '0 0 8px' } }>Send Group Message</h4>
              <div style={ { marginBottom: 8 } }>
                <Tabs
                  variant="sub"
                  items={ [ { id: 'text', label: '💬 Text' }, { id: 'image', label: '🖼 Image' }, { id: 'document', label: '📄 Document' } ] }
                  activeTab={ msgType }
                  onChange={ id => setMsgType( id as 'text' | 'image' | 'document' ) }
                />
              </div>
              { msgType === 'text' ? (
                <div style={ { display: 'flex', gap: 8 } }>
                  <label data-public-integrated-field="" style={ { flex: 1 } }><span>Message text</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" value={ msgText } onChange={ e => setMsgText( e.target.value ) } placeholder="Type a message..."
                    onKeyDown={ e => e.key === 'Enter' && handleSend() } /></label>
                  <Button variant="primary" size="sm" onClick={ handleSend } disabled={ sending }>{ sending ? '...' : 'Send' }</Button>
                </div>
              ) : (
                <div style={ { display: 'grid', gap: 8 } }>
                  <label data-public-integrated-field=""><span>Media URL</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" value={ mediaUrl } onChange={ e => setMediaUrl( e.target.value ) } placeholder={ `${msgType === 'image' ? 'Image' : 'Document'} URL (https://...)` } /></label>
                  <label data-public-integrated-field=""><span>Caption (optional)</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" value={ caption } onChange={ e => setCaption( e.target.value ) } placeholder="Caption (optional)" /></label>
                  <Button variant="primary" size="sm" onClick={ handleSend } disabled={ sending }>{ sending ? 'Sending...' : `Send ${msgType}` }</Button>
                </div>
              ) }
            </div>
          </div>
        ) }
      </div>
    </>
  );

  if ( embedded ) return content;
  return <Layout user={ user } onSignOut={ signOut }>{ content }</Layout>;
};

export default GroupsPage;
