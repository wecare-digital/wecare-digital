import { wsFlightSubmissionPath } from '../../../lib/recordIdentity';
import WorkspaceSearchField from '../../ui/WorkspaceSearchField';
/**
 * InboxView — the fresh, mobile-first conversation inbox for /ws/inbox (FEAT-004).
 *
 * Built ground-up for /ws; it does NOT copy the 138KB legacy inbox
 * (src/pages/workspace/engage/inbox/index.tsx). From that file it borrows only the DATA MODEL,
 * not the layout (retention policy does not itself filter the inbox):
 *   - page recent channel activity and load the selected saved-contact thread separately,
 *   - group previews by contactId (falling back to senderPhone / receivingPhone),
 *   - resolve participant names without reloading the directory every poll,
 *   - surface partial channel failures without hiding successfully loaded conversations.
 *
 * LAYOUT is phone-first and a clean rebuild:
 *   - Mobile (<768px): master/detail that swaps full-screen — the conversation LIST, or an opened
 *     THREAD with a back button. Only one is on screen at a time.
 *   - Desktop (>=768px): list and thread side by side.
 *
 * Message bubbles read the normalized Message fields (direction, content, timestamp, channel,
 * isRevoked). Selecting a thread loads its team-inbox meta via api.getConversationMeta (read-only
 * here; status is shown as a small badge).
 *
 * SEND is included only for WhatsApp threads that have a saved contactId, and it uses the existing
 * api.sendWhatsAppMessage export — never a new endpoint and never a bare fetch. Any other channel,
 * or a phone-only thread with no saved contact, shows a clear read-only notice instead of a broken
 * composer. React 19: icon helpers typed React.JSX.Element.
 */
import React from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { exactWsContactRows, parseWsContactId, wsCustomerRecordPath } from '../../../lib/wsContactRoute';
import { formats, formatSelection, previewParts } from './messageFormat';
import type { Message, ConversationMeta } from '../../../api/client';
import * as api from '../../../api/client';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useConfirm } from '../../../contexts/ConfirmContext';
import { useInboxContactDirectory, useInboxMessageFeed } from '../../../hooks/useInboxData';
import { inboxConversationKey, mergeInboxMessages } from '../../../lib/inbox-feed';
import Button from '../../ui/Button';
import IconButton from '../../ui/IconButton';
import TemplateSender from '../../TemplateSender';
import { resolveWaMime, validateWaMediaSize, waMediaCategory, WA_ACCEPT_STRING } from '../../../lib/wa-media';
import { describeWaError } from '../../../lib/wa-errors';
import type { ApiFailure } from '../../../api/core';

interface Conversation {
  key: string;
  contactId: string;     // '' when the thread is phone-only (no saved contact)
  title: string;
  subtitle: string;
  channel: Message['channel'];   // the channel the customer last wrote on (else the latest row's)
  last: Message;
  count: number;
  inboundAt: number;             // newest inbound timestamp, ms (-Infinity when none)
}

const CHANNEL_LABEL: Record<Message['channel'], string> = {
  WHATSAPP: 'WhatsApp',
  SMS: 'SMS',
  EMAIL: 'Email',
  RCS: 'RCS',
  VOICE: 'Voice',
};

const BackGlyph = (): React.JSX.Element => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m15 6-6 6 6 6" />
  </svg>
);

const SendGlyph = (): React.JSX.Element => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12 20 4l-6 16-3-7-7-1Z" />
  </svg>
);

function initialsOf ( label: string ): string {
  const source = ( label || '?' ).trim();
  const parts = source.split( /\s+/ ).filter( Boolean );
  if ( parts.length >= 2 ) return ( parts[ 0 ][ 0 ] + parts[ 1 ][ 0 ] ).toUpperCase();
  return source.slice( 0, 2 ).toUpperCase();
}

function timeShort ( iso: string ): string {
  const d = new Date( iso );
  if ( Number.isNaN( d.getTime() ) ) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if ( sameDay ) return d.toLocaleTimeString( [], { hour: 'numeric', minute: '2-digit' } );
  const year = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString( [], year ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' } );
}

function timeFull ( iso: string ): string {
  const d = new Date( iso );
  if ( Number.isNaN( d.getTime() ) ) return '';
  return d.toLocaleString( [], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } );
}

function previewText ( m: Message ): string {
  if ( m.isRevoked ) return 'Message deleted';
  const body = ( m.content || '' ).trim();
  if ( body ) return body;
  if ( m.messageType && m.messageType !== 'text' ) return `[${ m.messageType }]`;
  return '…';
}

/**
 * Inbound WhatsApp media sits under the gated `secure/` prefix, so messages-read returns a
 * short-lived presigned URL. If the thread outlives it the tile 403s; re-fetch the single
 * message once for a fresh URL, then show a visible "unavailable" instead of a blank tile.
 */
type MediaKind = 'image' | 'video' | 'audio' | 'document';
function mediaKindOf ( m: Message ): MediaKind | null {
  if ( !m.mediaUrl ) return null;
  const t = ( m.messageType || '' ).toLowerCase();
  if ( t === 'image' || t === 'sticker' ) return 'image';
  if ( t === 'video' ) return 'video';
  if ( t === 'audio' || t === 'voice' ) return 'audio';
  if ( t === 'document' ) return 'document';
  return null;
}

const GatedMedia: React.FC<{ messageId: string; url: string; kind: MediaKind; filename?: string }> = ( { messageId, url, kind, filename } ) => {
  // Keyed by message id (not URL): messages-read re-signs the URL on every poll, and a URL key
  // would remount the tile (resetting a playing video/audio) every 30 seconds.
  const [ fresh, setFresh ] = React.useState<string | null>( null );
  const [ dead, setDead ] = React.useState( false );
  const lastRefresh = React.useRef( -Infinity );
  const src = fresh || url;
  const refresh = React.useCallback( async ( at: number ) => {
    if ( !messageId || at - lastRefresh.current < 60000 ) { setDead( true ); return; }
    lastRefresh.current = at;
    try {
      const m = await api.getMessage( messageId );
      if ( m?.mediaUrl ) { setFresh( m.mediaUrl ); setDead( false ); } else setDead( true );
    } catch { setDead( true ); }
  }, [ messageId ] );
  const onError = ( e: React.SyntheticEvent ) => { void refresh( e.timeStamp + performanceOrigin() ); };
  const box: React.CSSProperties = { display: 'block', maxWidth: '100%', maxHeight: 320, borderRadius: 8 };
  if ( dead ) return <span style={ { fontSize: 13, opacity: 0.8 } }>Media unavailable</span>;
  // eslint-disable-next-line @next/next/no-img-element -- short-lived presigned S3 URL; static export has no image optimizer
  if ( kind === 'image' ) return <a href={ src } target="_blank" rel="noopener noreferrer"><img src={ src } alt="Received image" style={ box } onError={ onError } /></a>;
  if ( kind === 'video' ) return <video src={ src } controls style={ box } onError={ onError } />;
  if ( kind === 'audio' ) return <audio src={ src } controls style={ { maxWidth: '100%' } } onError={ onError } />;
  return <a href={ src } target="_blank" rel="noopener noreferrer">{ filename || 'Open document' }</a>;
};
// Event timestamps are relative to the page's time origin; add it so throttles survive remounts.
const performanceOrigin = (): number => ( typeof performance !== 'undefined' ? performance.timeOrigin : 0 );

const PLACEHOLDER_BODY = /^\[(image|video|audio|voice|document|sticker)\]$/i;

const InboxView: React.FC = () => {
  const { toast, feedback } = useInlineNotice();
  const confirm = useConfirm();
  const router = useRouter();
  const linkedId = router.isReady ? parseWsContactId(router.query.contactId) : null;

  const [ query, setQuery ] = React.useState( '' );
  const [selection, setSelection] = React.useState<{ link: string | null; chosen: Conversation | null; dismissed: boolean }>({ link: linkedId, chosen: null, dismissed: false });
  // A new route identity immediately supersedes the old selection, including
  // the first render after hydration and back/forward navigation.
  const currentSelection = selection.link === linkedId ? selection : { link: linkedId, chosen: null, dismissed: false };
  if (selection.link !== linkedId) setSelection(currentSelection);
  const directContact = linkedId && !currentSelection.dismissed ? linkedId : null;
  const chosen = currentSelection.chosen;
  const selected = directContact || chosen?.key || null;
  const activeContactId = directContact || chosen?.contactId || '';
  const choose = (conversation: Conversation | null) => setSelection({ link: linkedId, chosen: conversation, dismissed: true });
  const [metaState, setMetaState] = React.useState<{ key: string; value: ConversationMeta | null } | null>(null);
  const meta = metaState?.key === selected ? metaState.value : null;

  const [draftState, setDraftState] = React.useState<{ key: string | null; text: string }>({ key: null, text: '' });
  const draft = draftState.key === selected ? draftState.text : '';
  if (draftState.key !== selected) setDraftState({ key: selected, text: '' });
  const editor = React.useRef<HTMLTextAreaElement>( null );
  const [ preview, setPreview ] = React.useState( false );
  const applyFormat = ( mark: string ) => {
    const field = editor.current;
    if ( !field ) return;
    const next = formatSelection( field.value, field.selectionStart, field.selectionEnd, mark );
    setDraftState({ key: selected, text: next.text });
    field.focus();
    requestAnimationFrame( () => {
      if ( field.value === next.text ) field.setSelectionRange( next.start, next.end );
    } );
  };
  const [ sending, setSending ] = React.useState( false );
  const [ deletingMessageId, setDeletingMessageId ] = React.useState<string | null>( null );

  const overview = useInboxMessageFeed();
  const history = useInboxMessageFeed( { contactId: activeContactId, active: !!activeContactId } );
  const { contacts, contactFailure, refreshContacts } = useInboxContactDirectory();
  const { messages, loading, failure } = overview;
  const names = React.useMemo( () => Object.fromEntries(
    contacts.map( c => [ c.contactId, c.name || c.email || c.phone || '' ] ),
  ), [ contacts ] );

  const load = async () => {
    await Promise.all( [ overview.refresh(), history.refresh(), refreshContacts() ] );
  };

  const conversations = React.useMemo<Conversation[]>( () => {
    const map = new Map<string, Conversation>();
    for ( const m of messages ) {
      const key = inboxConversationKey( m );
      const title = names[ m.contactId ] || m.senderName || m.senderPhone || m.receivingPhone || m.contactId || 'Unknown';
      const existing = map.get( key );
      if ( !existing ) {
        map.set( key, {
          key,
          contactId: m.contactId || '',
          title,
          subtitle: previewText( m ),
          channel: m.channel,
          last: m,
          count: 1,
          inboundAt: m.direction === 'INBOUND' ? Date.parse( m.timestamp ) || 0 : -Infinity,
        } );
      } else {
        existing.count += 1;
        if ( new Date( m.timestamp ).getTime() >= new Date( existing.last.timestamp ).getTime() ) {
          existing.last = m;
          existing.subtitle = previewText( m );
          // An outbound SMS/RCS alert must not relabel a customer's WhatsApp thread.
          if ( existing.inboundAt === -Infinity ) existing.channel = m.channel;
        }
        const at = Date.parse( m.timestamp ) || 0;
        if ( m.direction === 'INBOUND' && at >= existing.inboundAt ) {
          existing.inboundAt = at;
          existing.channel = m.channel;
        }
        if ( !existing.contactId && m.contactId ) existing.contactId = m.contactId;
        if ( ( !existing.title || existing.title === 'Unknown' ) && title ) existing.title = title;
      }
    }
    return Array.from( map.values() ).sort(
      ( a, b ) => new Date( b.last.timestamp ).getTime() - new Date( a.last.timestamp ).getTime()
    );
  }, [ messages, names ] );

  const filtered = React.useMemo( () => {
    const q = query.trim().toLowerCase();
    if ( !q ) return conversations;
    return conversations.filter( c =>
      c.title.toLowerCase().includes( q ) || c.subtitle.toLowerCase().includes( q ) );
  }, [ conversations, query ] );

  const directRows = directContact ? exactWsContactRows(history.messages, directContact) : [];
  const selectedConv: Conversation | null = (() => {
    if (!directContact) return conversations.find(c => c.key === selected) || chosen;
    // No fabricated message/channel or recipient. A direct link outside the
    // recent page can open only from the matching server-scoped history.
    const latest = directRows[0];
    if (!latest) return null;
    return {
      key: directContact, contactId: directContact,
      title: names[directContact] || (latest.direction === 'INBOUND' ? latest.senderName : '') || directContact,
      subtitle: previewText(latest), channel: (directRows.find(r => r.direction === 'INBOUND') || latest).channel, last: latest, count: directRows.length,
      inboundAt: -Infinity,
    };
  })();

  // Key metadata to its verified selection; a late response cannot annotate a
  // different thread or carry retention tags between contacts.
  const metaKey = selectedConv?.key || null;
  React.useEffect(() => {
    let relevant = true;
    if (metaKey) void api.getConversationMeta(metaKey).then(value => {
      if (relevant) setMetaState({ key: metaKey, value });
    }).catch(() => {});
    return () => { relevant = false; };
  }, [metaKey]);

  const customerHref = wsCustomerRecordPath(selectedConv?.contactId || directContact);

  const thread: Message[] = (() => {
    if ( !selected ) return [];
    return mergeInboxMessages(
      activeContactId && !history.legacy ? [] : activeContactId ? exactWsContactRows(messages, activeContactId) : messages.filter(m => inboxConversationKey(m) === selected),
      activeContactId ? exactWsContactRows(history.messages, activeContactId) : [],
    ).reverse();
  })();

  // Send is only wired for a WhatsApp thread with a saved contactId (the one clean existing
  // export, api.sendWhatsAppMessage). Everything else stays read-only.
  // Reply target is sensed from the thread itself: the sender's number and the WABA the customer
  // wrote to (awsPhoneNumberId on the latest message), so a reply leaves from the same number.
  // The recipient stays the thread's exact saved contactId; it is never inferred from a phone.
  const replyTarget = (() => {
    let phone = '';
    let bsuid = '';
    let waba = '';
    let lastInboundWamid = '';
    let lastInboundAt = 0;
    let hasWhatsApp = false;
    for ( let i = thread.length - 1; i >= 0; i-- ) {
      const m = thread[ i ];
      // Only WhatsApp rows decide the WhatsApp reply. An IVR SMS/RCS alert sent after the
      // customer's WhatsApp message must not turn the thread read-only.
      if ( m.channel !== 'WHATSAPP' ) continue;
      hasWhatsApp = true;
      if ( !lastInboundAt && m.direction === 'INBOUND' ) lastInboundAt = Date.parse( m.timestamp ) || 0;
      if ( !lastInboundWamid && m.direction === 'INBOUND' && m.whatsappMessageId ) lastInboundWamid = m.whatsappMessageId;
      if ( !phone ) phone = ( m.direction === 'INBOUND' ? m.senderPhone : m.receivingPhone ) || '';
      if ( !bsuid && m.senderBsuid ) bsuid = m.senderBsuid;
      if ( !waba && m.awsPhoneNumberId ) waba = m.awsPhoneNumberId;
      if ( phone && waba && lastInboundWamid && lastInboundAt ) break;
    }
    const contactId = selectedConv?.contactId || '';
    const contact = contactId ? contacts.find( c => c.contactId === contactId ) : undefined;
    return { contactId, phone, waba, bsuid: contact?.bsuid || bsuid || undefined, lastInboundWamid, lastInboundAt, hasWhatsApp };
  })();
  // Native WhatsApp quoted reply: the bubble the agent chose to answer, keyed to its thread.
  const [ replyState, setReplyState ] = React.useState<{ key: string | null; msg: Message | null }>( { key: null, msg: null } );
  const replyingTo = replyState.key === selected ? replyState.msg : null;
  const canSend = !!selectedConv && ( selectedConv.channel === 'WHATSAPP' || replyTarget.hasWhatsApp ) && !!replyTarget.contactId && (!directContact || (!history.loading && !history.failure && directRows.length > 0));

  // WhatsApp allows free-form replies only within 24h of the customer's last message; after
  // that only an approved template is delivered. The server enforces this; the UI says so first.
  // `nowMs` is a minute clock kept outside render (0 until the first tick = treat as open).
  const [ nowMs, setNowMs ] = React.useState( 0 );
  React.useEffect( () => {
    const tick = () => setNowMs( Date.now() );
    const first = setTimeout( tick, 0 );
    const every = setInterval( tick, 60000 );
    return () => { clearTimeout( first ); clearInterval( every ); };
  }, [] );
  const windowOpen = !!replyTarget.lastInboundAt && nowMs - replyTarget.lastInboundAt < 24 * 3600 * 1000;
  const canWhatsApp = !!selectedConv && ( selectedConv.channel === 'WHATSAPP' || replyTarget.hasWhatsApp );
  // Templates go to the saved contact, or (phone-only thread) to the thread's own number; the
  // template sender creates the contact server-side. Nothing is matched by phone in the browser.
  const canTemplate = canWhatsApp && !!replyTarget.waba && ( !!replyTarget.contactId || !!replyTarget.phone )
    && ( !directContact || ( !history.loading && !history.failure && directRows.length > 0 ) );
  const [ templateFor, setTemplateFor ] = React.useState<string | null>( null );
  const showTemplate = templateFor === selected && canTemplate;
  const [ filesState, setFilesState ] = React.useState<{ key: string | null; files: File[] }>( { key: null, files: [] } );
  const files = filesState.key === selected ? filesState.files : [];
  const fileInput = React.useRef<HTMLInputElement>( null );
  const [ sendError, setSendError ] = React.useState<{ key: string | null; text: string }>( { key: null, text: '' } );
  const sendErrorText = sendError.key === selected ? sendError.text : '';
  const [ reacting, setReacting ] = React.useState<string | null>( null );

  const explainFailure = ( failure: ApiFailure ): string => {
    if ( failure.outcomeUnknown ) return 'The send result is unknown (no clear answer from the server). Refresh the thread before sending again so the customer does not get it twice.';
    const details = ( failure.details || {} ) as Record<string, unknown>;
    const code = details.errorCode ?? details.metaCode ?? details.code;
    const wa = describeWaError( typeof code === 'number' || typeof code === 'string' ? code : null );
    const base = failure.message.replace( /^HTTP \d+:\s*/, '' ) || 'Message could not be sent.';
    if ( /24h|24-hour|service window/i.test( base ) ) return 'The 24-hour WhatsApp window is closed. Send an approved template instead.';
    return wa ? `${ wa.title }: ${ wa.action }` : base;
  };

  const pickFiles = ( e: React.ChangeEvent<HTMLInputElement> ) => {
    const chosen = Array.from( e.target.files || [] );
    e.target.value = '';
    const accepted: File[] = [];
    for ( const file of chosen ) {
      const check = validateWaMediaSize( { size: file.size, name: file.name, type: file.type }, resolveWaMime( file ) );
      if ( check.ok ) accepted.push( file ); else toast.error( `${ file.name }: ${ check.message }` );
    }
    if ( accepted.length ) setFilesState( { key: selected, files: [ ...files, ...accepted ] } );
  };

  const react = async ( m: Message ) => {
    if ( !m.whatsappMessageId || !replyTarget.contactId || reacting ) return;
    setReacting( m.whatsappMessageId );
    try {
      const r = await api.sendWhatsAppReaction( { contactId: replyTarget.contactId, phoneNumberId: m.awsPhoneNumberId || replyTarget.waba || undefined, whatsappMessageId: m.whatsappMessageId } );
      if ( r.ok ) toast.success( 'Reacted 👍' ); else toast.error( explainFailure( r.failure ) );
    } finally {
      setReacting( null );
    }
  };

  // Native WhatsApp typing indicator (also marks the customer's last message read) while the
  // agent composes. Sent on the thread's own WABA, at most once every 20s per thread.
  const lastTyping = React.useRef<{ key: string | null; at: number }>( { key: null, at: -Infinity } );
  const pingTyping = ( text: string, now: number ) => {
    const { waba, lastInboundWamid, contactId } = replyTarget;
    if ( !canSend || !windowOpen || !text.trim() || !waba || !lastInboundWamid || !contactId ) return;
    if ( lastTyping.current.key === selected && now - lastTyping.current.at < 20000 ) return;
    lastTyping.current = { key: selected, at: now };
    void api.sendTypingIndicator( waba, lastInboundWamid, contactId ).catch( () => {} );
  };
  // Stable idempotency key per logical message (thread + text, or thread + file) until it is
  // confirmed sent or cleanly refused. A retry after an unknown outcome reuses the key, so the
  // server returns the already-sent message instead of sending the customer a duplicate.
  const sendKeys = React.useRef( new Map<string, string>() );
  const keyFor = ( part: string ): string => {
    const id = `${ selected }|${ part }`;
    let k = sendKeys.current.get( id );
    if ( !k ) { k = `ws-inbox:${ crypto.randomUUID() }`; sendKeys.current.set( id, k ); }
    return k;
  };
  const settleKey = ( part: string ) => { sendKeys.current.delete( `${ selected }|${ part }` ); };
  const UNKNOWN = 'The send result is unknown. Refresh the thread before sending again; a resend of the same message will not duplicate it.';

  const send = async () => {
    const text = draft.trim();
    if ( !canSend || !selectedConv || ( !text && !files.length ) || sending ) return;
    setSendError( { key: selected, text: '' } );
    setSending( true );
    const base = {
      phoneNumberId: replyTarget.waba || undefined,
      recipientBsuid: replyTarget.bsuid,
    };
    let context = replyingTo?.whatsappMessageId || undefined;
    let sent = 0;
    let firstError = '';
    let stop = false;
    let textSent = false;
    const pending: File[] = [];
    const clearDraft = () => setDraftState( current => current.key === selected && current.text === draft ? { key: selected, text: '' } : current );
    // Only image/video/document carry a caption; with audio/sticker the text goes first on its own.
    const captionCapable = !!text && !!files.length && [ 'image', 'video', 'document' ].includes( waMediaCategory( resolveWaMime( files[ 0 ] ) ) );
    const textPart = `text|${ text }`;
    const outcome = ( r: Awaited<ReturnType<typeof api.sendWhatsAppMessageResult>>, part: string ): 'sent' | 'refused' | 'unknown' => {
      if ( r.ok && r.data?.messageId ) { settleKey( part ); return 'sent'; }
      if ( r.ok || r.failure.outcomeUnknown ) { if ( !firstError ) firstError = UNKNOWN; return 'unknown'; }
      // The server still holds an unconfirmed send for this key: keep the key, never re-key it.
      if ( r.failure.code === 'MESSAGE_SEND_IN_FLIGHT' || r.failure.message.includes( 'MESSAGE_SEND_IN_FLIGHT' ) ) {
        if ( !firstError ) firstError = 'This message is still being confirmed with WhatsApp. Refresh in a minute before sending again.';
        return 'unknown';
      }
      settleKey( part );
      if ( !firstError ) firstError = explainFailure( r.failure );
      return 'refused';
    };
    try {
      if ( text && !captionCapable ) {
        const r = await api.sendWhatsAppMessageResult( { contactId: selectedConv.contactId, content: text,
          ...base, contextMessageId: context, idempotencyKey: keyFor( textPart ) } );
        const o = outcome( r, textPart );
        if ( o === 'sent' ) { sent++; context = undefined; textSent = true; clearDraft(); } else stop = true;
      }
      let captionPlaced = false;
      for ( let i = 0; i < files.length; i++ ) {
        const file = files[ i ];
        if ( stop ) { pending.push( file ); continue; }
        const part = `file|${ file.name }|${ file.size }|${ file.lastModified }`;
        try {
          const type = resolveWaMime( file );
          const s3Key = await api.uploadMediaForSend( file, type, file.name );
          if ( !s3Key ) { pending.push( file ); if ( !firstError ) firstError = `Could not upload ${ file.name }.`; continue; }
          const giveCaption = captionCapable && !captionPlaced;
          const r = await api.sendWhatsAppMessageResult( { contactId: selectedConv.contactId, content: giveCaption ? text : '',
            ...base, mediaFile: s3Key, mediaType: type, mediaFileName: file.name, contextMessageId: context,
            idempotencyKey: keyFor( giveCaption ? `${ part }|${ textPart }` : part ) } );
          const o = outcome( r, giveCaption ? `${ part }|${ textPart }` : part );
          if ( o === 'sent' ) {
            sent++; context = undefined;
            if ( giveCaption ) { captionPlaced = true; textSent = true; clearDraft(); }
          } else {
            pending.push( file );
            if ( o === 'unknown' ) stop = true;   // keep the rest queued; never fire more after an unknown
          }
        } catch {
          pending.push( file );
          if ( !firstError ) firstError = UNKNOWN;
          stop = true;
        }
      }
      if ( !text || textSent ) clearDraft();
      setFilesState( { key: selected, files: pending } );
      if ( sent ) {
        setReplyState( { key: selected, msg: null } );
        toast.success( sent > 1 ? `${ sent } messages sent.` : 'Message sent.' );
        await load();
      }
      if ( firstError ) {
        setSendError( { key: selected, text: firstError } );
        toast.error( firstError );
      }
    } catch {
      setSendError( { key: selected, text: UNKNOWN } );
      toast.error( UNKNOWN );
    } finally {
      setSending( false );
    }
  };

  const deleteStoredMessage = async ( message: Message ) => {
    if ( !message.id || deletingMessageId ) return;
    const approved = await confirm( {
      title: 'Delete stored message?',
      message: 'Remove this local inbox message and matching WhatsApp source when eligible? Payment evidence and held conversations are protected. Meta/provider copies and backups may remain.',
      confirmText: 'Delete message',
      danger: true,
    } );
    if ( !approved ) return;
    setDeletingMessageId( message.id );
    try {
      const result = await api.deleteInboxMessage( message.id );
      if ( result.ok && result.data.rowDeleted ) {
        toast.success( 'Local message removed. Provider copies may remain.' );
        overview.removeMessage( message.id );
        history.removeMessage( message.id );
        await load();
      } else {
        toast.error( result.ok ? 'Delete was not confirmed.' : result.failure.message );
      }
    } catch {
      toast.error( 'Delete result could not be verified. Refresh before retrying.' );
    } finally {
      setDeletingMessageId( null );
    }
  };

  const showThreadPane = selected !== null;

  return (
    <section className={ `ib ${ showThreadPane ? 'ib-thread-open' : '' }` }>
      {/* ---- LIST PANE ---- */}
      <div className="ib-list-pane">
        <header className="ib-head">
          <div className="ib-titleblock">
            <p className="ib-eyebrow">Workspace / Inbox</p>
            <h1 className="ib-title">Inbox</h1>
          </div>
          <WorkspaceSearchField label="Search conversations" value={query} onChange={setQuery} style={{width:"100%"}} />
                  </header>

        { overview.unavailableChannels.length > 0 && (
          <p className="ib-note" role="status">Some channels could not be loaded: { overview.unavailableChannels.join( ', ' ) }.</p>
        ) }
        { overview.legacy && <p className="ib-note">Showing recent messages. Older history requires the updated inbox API.</p> }
        { overview.sampled && <p className="ib-note" role="status">Showing a limited sample while ordered Inbox indexes are unavailable. Some messages may be missing.</p> }
        { ( contactFailure || ( failure && messages.length > 0 ) ) && (
          <p className="ib-note" role="status">{ failure?.message || 'Some contact names could not be loaded.' } <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" glyph={ false } className="ib-ghost" onClick={ () => void load() }>Retry</Button></p>
        ) }
        { loading ? (
          <p className="ib-note">Loading conversations…</p>
        ) : failure && messages.length === 0 ? (
          <div className="ib-error" role="alert">
            <p>{ failure.message || 'The inbox could not be loaded.' }</p>
            <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" glyph={ false } className="ib-ghost" onClick={ () => void load() }>Retry</Button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="ib-note">{ query ? 'No conversations match your search.' : 'No conversations yet.' }</p>
        ) : (
          <ul className="ib-list" data-wc-no-translate="true">
            { filtered.map( c => (
              <li key={ c.key }>
                <Button data-wcs="components-ws-inbox-inboxview" variant="bare"
                  className={ `ib-row ${ c.key === selected ? 'active' : '' }` }
                  onClick={ () => choose( c ) }
                  aria-current={ c.key === selected ? 'true' : undefined }
                >
                  <span className="ib-avatar" aria-hidden="true">{ initialsOf( c.title ) }</span>
                  <span className="ib-rowmeta">
                    <span className="ib-rowtop">
                      <span className="ib-rowname">{ c.title }</span>
                      <span className="ib-rowtime">{ timeShort( c.last.timestamp ) }</span>
                    </span>
                    <span className="ib-rowbottom">
                      <span className="ib-rowpreview">{ c.subtitle }</span>
                      <span className="ib-rowchannel">{ CHANNEL_LABEL[ c.channel ] }</span>
                    </span>
                  </span>
                </Button>
              </li>
            ) ) }
          </ul>
        ) }
        { overview.historyNeedsReload && (
          <p className="ib-note" role="status">New activity may have left a gap in loaded conversations. <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" className="ib-ghost" disabled={ overview.refreshing } onClick={ overview.reloadHistory }>Reload from latest</Button></p>
        ) }
        { overview.hasOlder && (
          <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" className="ib-ghost" disabled={ overview.loadingOlder || overview.refreshing } onClick={ () => void overview.refresh( true ) }>
            { overview.loadingOlder ? 'Loading…' : 'Load more conversations' }
          </Button>
        ) }
      </div>

      {/* ---- THREAD PANE ---- */}
      <div className="ib-thread-pane">
        { !selectedConv ? (
          <div className="ib-empty">
            {directContact ? <>
              <Button variant="secondary" size="sm" onClick={() => choose(null)}>Back to conversations</Button>
              <p role={history.failure ? 'alert' : 'status'}>{history.loading ? 'Opening customer conversation…' : history.failure ? 'The customer conversation could not be verified.' : history.sampled || history.legacy ? 'No matching conversation in the available history sample.' : 'No messages are available for this customer.'}</p>
              {history.failure && <Button variant="secondary" size="sm" onClick={() => void history.refresh()}>Retry conversation</Button>}
              {customerHref && <Link href={customerHref}>Open customer record</Link>}
            </> : <p>{router.isReady && router.query.contactId !== undefined && !linkedId ? 'The customer conversation link is invalid.' : 'Select a conversation to read it.'}</p>}
          </div>
        ) : (
          <>
            <header className="ib-thead">
              <IconButton data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" className="ib-back" onClick={ () => choose( null ) } ariaLabel="Back to conversations">
                <BackGlyph />
              </IconButton>
              <span className="ib-thead-avatar" aria-hidden="true">{ initialsOf( selectedConv.title ) }</span>
              <span className="ib-thead-meta">
                <span className="ib-thead-name">{ selectedConv.title }</span>
                {customerHref && <Link href={customerHref}>Open customer record</Link>}
                <span className="ib-thead-sub">
                  { CHANNEL_LABEL[ canWhatsApp ? 'WHATSAPP' : selectedConv.channel ] }
                  { canWhatsApp ? ( windowOpen ? ' · reply window open' : ' · template only (24h window closed)' ) : '' }
                  { meta?.status ? ` · ${ meta.status }` : '' }
                </span>
              </span>
            </header>

            <div className="ib-bubbles" data-wc-no-translate="true">
              { history.loading && <p className="ib-note">Loading conversation…</p> }
              { history.sampled && <p className="ib-note" role="status">Showing a limited sample of this thread. Older history is unavailable until ordered indexes are ready.</p> }
              { history.failure && <p className="ib-note" role="status">{ history.failure.message } <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" glyph={ false } className="ib-ghost" onClick={ () => void history.refresh() }>Retry</Button></p> }
              { history.historyNeedsReload && (
                <p className="ib-note" role="status">New messages may have left a gap in loaded history. <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" className="ib-ghost" disabled={ history.refreshing } onClick={ history.reloadHistory }>Reload from latest</Button></p>
              ) }
              { history.hasOlder && (
                <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" className="ib-ghost" disabled={ history.loadingOlder || history.refreshing } onClick={ () => void history.refresh( true ) }>
                  { history.loadingOlder ? 'Loading…' : 'Load older messages' }
                </Button>
              ) }
              { !selectedConv.contactId && <p className="ib-note">This conversation has no saved contact. Only loaded inbox messages are shown.</p> }
              { thread.map( m => {
                const outbound = m.direction === 'OUTBOUND';
                return (
                  <div key={ m.id || m.messageId } className={ `ib-bubblerow ${ outbound ? 'out' : 'in' }` }>
                    <div className={ `ib-bubble ${ outbound ? 'out' : 'in' } ${ m.isRevoked ? 'revoked' : '' }` }>
                      { m.isRevoked ? (
                        <span className="ib-revoked">Message deleted</span>
                      ) : m.flowCode === 'WD-F009-FLIGHT' ? (
                        <div className="ib-body" style={ { overflowWrap: 'anywhere' } }>
                          <strong>Flight search · { m.flowReference }</strong>
                          { m.flowAnswers?.map( row => <div key={ row.question }>{ row.question } · { row.answer }</div> ) }
                          { m.flowSubmissionId && <a href={ wsFlightSubmissionPath( m.flowSubmissionId ) }>View submission</a> }
                        </div>
                      ) : (
                        <>
                          { ( () => {
                            const kind = mediaKindOf( m );
                            return kind ? <GatedMedia key={ m.id || m.messageId } messageId={ m.id || m.messageId } url={ m.mediaUrl as string } kind={ kind } /> : null;
                          } )() }
                          { m.content && !( mediaKindOf( m ) && PLACEHOLDER_BODY.test( m.content.trim() ) ) ? (
                            <span className="ib-body">{ m.content }</span>
                          ) : mediaKindOf( m ) ? null : (
                            <span className="ib-body ib-body-muted">
                              { m.messageType && m.messageType !== 'text' ? `[${ m.messageType }]` : '…' }
                            </span>
                          ) }
                        </>
                      ) }
                      <span className="ib-time">
                        { timeFull( m.timestamp ) }
                        { m.channel !== selectedConv.channel ? ` · ${ CHANNEL_LABEL[ m.channel ] }` : '' }
                      </span>
                      { canSend && !m.isRevoked && !!m.whatsappMessageId && (
                        <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" glyph={ false } size="sm" className="ib-ghost"
                          onClick={ () => setReplyState( { key: selected, msg: m } ) }>
                          Reply
                        </Button>
                      ) }
                      { canSend && windowOpen && !outbound && !m.isRevoked && !!m.whatsappMessageId && (
                        <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" glyph={ false } size="sm" className="ib-ghost"
                          disabled={ !!reacting } aria-label="React with thumbs up"
                          onClick={ () => void react( m ) }>
                          { reacting === m.whatsappMessageId ? '…' : '👍' }
                        </Button>
                      ) }
                      { !!m.id && !( meta?.tags || [] ).includes( 'retention-hold' ) && (
                        <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" glyph={ false } size="sm" className="ib-ghost ib-delete" disabled={ !!deletingMessageId }
                          title="Delete stored local message; provider copies may remain"
                          onClick={ () => void deleteStoredMessage( m ) }>
                          { deletingMessageId === m.id ? 'Deleting…' : 'Delete message' }
                        </Button>
                      ) }
                    </div>
                  </div>
                );
              } ) }
            </div>

            { feedback }

            { canSend && replyingTo && (
              <p className="ib-note" role="status">
                Replying to: { ( replyingTo.content || `[${ replyingTo.messageType || 'message' }]` ).slice( 0, 80 ) }{ ' ' }
                <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" glyph={ false } className="ib-ghost" onClick={ () => setReplyState( { key: selected, msg: null } ) }>Cancel</Button>
              </p>
            ) }
            { sendErrorText && <p className="ib-error-line" role="alert">{ sendErrorText }</p> }
            { canSend && windowOpen ? (
              <form
                className="ib-composer" data-public-task-frame={ sending ? 'checking' : 'idle' } data-public-task-frame-inset="inside" data-public-task-frame-spacing="roomy"
                onSubmit={ e => { e.preventDefault(); void send(); } }
              >
                <div className="ib-tools" role="group" aria-label="WhatsApp formatting">
                  { formats.map( ( { name, mark, label, tag: Tag } ) => (
                    <Button key={ name } data-wcs="components-ws-inbox-inboxview" variant="ghost" glyph={ false } type="button"
                      className="ib-tool" aria-label={ name } title={ name } disabled={ sending }
                      onClick={ () => applyFormat( mark ) }><Tag>{ label }</Tag></Button>
                  ) ) }
                  <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" glyph={ false } type="button"
                    className="ib-tool" aria-pressed={ preview } onClick={ () => setPreview( !preview ) }>Preview</Button>
                  <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" glyph={ false } type="button"
                    className="ib-tool" disabled={ sending } onClick={ () => fileInput.current?.click() }>Attach</Button>
                  <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" glyph={ false } type="button"
                    className="ib-tool" disabled={ sending } onClick={ () => setTemplateFor( selected ) }>Template</Button>
                  <input data-ui-raw="" ref={ fileInput } type="file" multiple hidden
                    accept={ `image/*,video/*,audio/*,${ WA_ACCEPT_STRING }` } onChange={ pickFiles } aria-label="Attach files" />
                </div>
                { files.length > 0 && (
                  <ul className="ib-files" aria-label="Attached files">
                    { files.map( ( f, i ) => (
                      <li key={ `${ f.name }-${ i }` }>
                        <span>{ f.name }</span>
                        <Button data-wcs="components-ws-inbox-inboxview" variant="ghost" size="sm" glyph={ false } type="button" className="ib-ghost"
                          disabled={ sending } onClick={ () => setFilesState( { key: selected, files: files.filter( ( _, j ) => j !== i ) } ) }>Remove</Button>
                      </li>
                    ) ) }
                  </ul>
                ) }
                <textarea
                  data-ui-raw=""
                  ref={ editor }
                  rows={ 3 }
                  className="ib-composer-input"
                  placeholder="Write a WhatsApp message"
                  value={ draft }
                  onChange={ e => { setDraftState({ key: selected, text: e.target.value }); pingTyping( e.target.value, e.timeStamp ); } }
                  disabled={ sending }
                  aria-label="Message"
                />
                { preview && <div className="ib-preview" data-wc-no-translate="true">
                  <strong>Message preview</strong>
                  <div>{ draft.trim() ? previewParts( draft.trim() ).map( ( { tag: Tag, text }, i ) =>
                    <Tag key={ i }>{ text }</Tag> ) : 'Start typing to preview your message.' }</div>
                </div> }
                <IconButton data-wcs="components-ws-inbox-inboxview" type="submit" className="ib-composer-send" disabled={ sending || ( !draft.trim() && !files.length ) } ariaLabel="Send">
                  <SendGlyph />
                </IconButton>
              </form>
            ) : canTemplate ? (
              <div className="ib-readonly">
                <p>{ !replyTarget.contactId
                  ? 'This number is not a saved customer yet. Send an approved template; it creates the customer record.'
                  : 'The 24-hour WhatsApp window is closed. Only an approved template can reach this customer until they write again.' }</p>
                <Button data-wcs="components-ws-inbox-inboxview" variant="primary" size="sm" glyph={ false } onClick={ () => setTemplateFor( selected ) }>Send template</Button>
              </div>
            ) : (
              <p className="ib-readonly">
                { canWhatsApp
                  ? 'Replies are unavailable until the customer conversation is verified.'
                  : `Replies for ${ CHANNEL_LABEL[ selectedConv.channel ] } are read-only here.` }
              </p>
            ) }
            { showTemplate && (
              <TemplateSender
                contactId={ replyTarget.contactId || undefined }
                contactName={ selectedConv.title }
                phoneNumberId={ replyTarget.waba }
                recipientBsuid={ replyTarget.bsuid }
                recipientPhone={ !replyTarget.contactId ? ( replyTarget.phone || undefined ) : undefined }
                customerPhone={ replyTarget.phone || undefined }
                onClose={ () => setTemplateFor( null ) }
                onSent={ () => { setTemplateFor( null ); toast.success( 'Template sent.' ); void load(); } }
                onError={ msg => toast.error( msg ) }
              />
            ) }
          </>
        ) }
      </div>

      <style jsx>{`
        .ib{
          color-scheme:light;
          --danger:#a64e43; --danger-bg:#fff5f1;
          --text:#347252; --text-muted:#526e60; --accent:#347252;
          --surface:#fff; --bg-hover:#edf9ef; --bg-secondary:#f6fbf7;
          --border:#cce5d4; --lime:#dcf7ca; --lime-tint:#eefbe8;
          color:var(--text); background:var(--surface);
          width:100%;
          min-width:0;
          display:grid;
          grid-template-columns:1fr;
          gap:0;
        }

        /* ---- shared small controls ---- */
        .ib-ghost{
          min-height:var(--tap-min,44px); padding:8px 14px; box-sizing:border-box;
          border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-lg,12px);
          background:var(--surface,#fff); color:var(--text);
          font:inherit; font-weight:600; font-size:14px; cursor:pointer;
        } :global([data-wcs="components-ws-inbox-inboxview"].ib-ghost){
          min-height:var(--tap-min,44px); padding:8px 14px; box-sizing:border-box;
          border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-lg,12px);
          background:var(--surface,#fff); color:var(--text);
          font:inherit; font-weight:600; font-size:14px; cursor:pointer;
        }
        .ib-ghost:hover{ background:var(--bg-hover,#f5f5f5); } :global([data-wcs="components-ws-inbox-inboxview"].ib-ghost:hover){ background:var(--bg-hover,#f5f5f5); }
        .ib-ghost:focus-visible{ outline:2px solid var(--accent); outline-offset:2px; } :global([data-wcs="components-ws-inbox-inboxview"].ib-ghost:focus-visible){ outline:2px solid var(--accent); outline-offset:2px; }

        .ib-note{ margin:0; font-size:14px; color:var(--text-muted); }
        .ib-error{
          display:grid; gap:10px; justify-items:start; padding:12px;
          border:1px solid var(--danger); border-radius:var(--radius-lg,12px);
          background:var(--danger-bg,#f5f5f5);
        }
        .ib-error p{ margin:0; font-size:14px; color:var(--danger); }

        /* ---- LIST pane ---- */
        .ib-list-pane{ min-width:0; display:grid; gap:14px; align-content:start; }
        .ib-head{ display:grid; gap:12px; }
        .ib-titleblock{ display:grid; gap:4px; }
        .ib-eyebrow{ margin:0; font-size:11px; color:var(--text-muted); }
        .ib-title{ margin:0; font-size:24px; font-weight:700; letter-spacing:-0.5px; color:var(--text); }
        .ib-search{
          display:flex; align-items:center; gap:8px;
          min-height:var(--tap-min,44px); padding:0 14px; box-sizing:border-box;
          border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-full,9999px);
          background:var(--surface,#fff);
        }
        .ib-search-icon{ display:inline-flex; color:var(--text-muted); flex:0 0 auto; }
        .ib-search-input{
          flex:1 1 auto; min-width:0; border:0; outline:none; background:transparent;
          font:inherit; font-size:16px; color:var(--text);
        }

        .ib-list{ list-style:none; margin:0; padding:0; display:grid; gap:8px; }
        .ib-row{
          width:100%; min-width:0; display:flex; align-items:center; gap:12px;
          padding:10px 12px; min-height:var(--tap-min,44px); box-sizing:border-box;
          border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-xl,14px);
          background:var(--surface,#fff); text-align:left; cursor:pointer; font:inherit;
        } :global([data-wcs="components-ws-inbox-inboxview"].ib-row){
          width:100%; min-width:0; display:flex; align-items:center; gap:12px;
          padding:10px 12px; min-height:var(--tap-min,44px); box-sizing:border-box;
          border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-xl,14px);
          background:var(--surface,#fff); text-align:left; cursor:pointer; font:inherit;
        }
        .ib-row:hover{ background:var(--bg-hover,#f5f5f5); } :global([data-wcs="components-ws-inbox-inboxview"].ib-row:hover){ background:var(--bg-hover,#f5f5f5); }
        .ib-row.active{ border-color:var(--accent); background:var(--lime-tint,rgba(209,244,112,0.22)); } :global([data-wcs="components-ws-inbox-inboxview"].ib-row.active){ border-color:var(--accent); background:var(--lime-tint,rgba(209,244,112,0.22)); }
        .ib-row:focus-visible{ outline:2px solid var(--accent); outline-offset:-2px; } :global([data-wcs="components-ws-inbox-inboxview"].ib-row:focus-visible){ outline:2px solid var(--accent); outline-offset:-2px; }
        .ib-avatar{
          flex:0 0 auto; width:40px; height:40px; border-radius:var(--radius-full,9999px);
          display:inline-flex; align-items:center; justify-content:center;
          background:var(--lime,#d1f470); color:var(--accent);
          font-weight:700; font-size:13px;
        }
        .ib-rowmeta{ min-width:0; flex:1 1 auto; display:grid; gap:3px; }
        .ib-rowtop{ display:flex; align-items:baseline; gap:8px; min-width:0; }
        .ib-rowname{
          flex:1 1 auto; min-width:0; font-weight:700; font-size:15px; color:var(--text);
          overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
        }
        .ib-rowtime{ flex:0 0 auto; font-size:12px; color:var(--text-muted); }
        .ib-rowbottom{ display:flex; align-items:center; gap:8px; min-width:0; }
        .ib-rowpreview{
          flex:1 1 auto; min-width:0; font-size:13px; color:var(--text-muted);
          overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
        }
        .ib-rowchannel{
          flex:0 0 auto; font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.4px;
          padding:2px 7px; border-radius:var(--radius-full,9999px);
          background:var(--bg-hover,#f5f5f5); color:var(--text-muted);
        }

        /* ---- THREAD pane ---- */
        .ib-thread-pane{ min-width:0; display:none; }
        .ib-empty{
          min-height:220px; display:flex; align-items:center; justify-content:center;
          color:var(--text-muted); font-size:14px; text-align:center;
        }
        .ib-thead{
          display:flex; align-items:center; gap:10px; min-width:0;
          padding:10px 0; margin-bottom:10px;
          border-bottom:1px solid var(--border,#e5e7eb);
        }
        .ib-back{
          flex:0 0 auto; width:var(--tap-min,44px); height:var(--tap-min,44px);
          display:inline-flex; align-items:center; justify-content:center;
          border:0; background:transparent; color:var(--text); cursor:pointer;
          border-radius:var(--radius-lg,12px);
        } :global([data-wcs="components-ws-inbox-inboxview"].ib-back){
          flex:0 0 auto; width:var(--tap-min,44px); height:var(--tap-min,44px);
          display:inline-flex; align-items:center; justify-content:center;
          border:0; background:transparent; color:var(--text); cursor:pointer;
          border-radius:var(--radius-lg,12px);
        }
        .ib-back:hover{ background:var(--bg-hover,#f5f5f5); } :global([data-wcs="components-ws-inbox-inboxview"].ib-back:hover){ background:var(--bg-hover,#f5f5f5); }
        .ib-back:focus-visible{ outline:2px solid var(--accent); outline-offset:-2px; } :global([data-wcs="components-ws-inbox-inboxview"].ib-back:focus-visible){ outline:2px solid var(--accent); outline-offset:-2px; }
        .ib-thead-avatar{
          flex:0 0 auto; width:38px; height:38px; border-radius:var(--radius-full,9999px);
          display:inline-flex; align-items:center; justify-content:center;
          background:var(--lime,#d1f470); color:var(--accent);
          font-weight:700; font-size:13px;
        }
        .ib-thead-meta{ min-width:0; display:grid; gap:1px; }
        .ib-thead-name{
          font-weight:700; font-size:16px; color:var(--text);
          overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
        }
        .ib-files{ list-style:none; margin:0; padding:0; display:grid; gap:6px; }
        .ib-files li{ display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:13px; overflow-wrap:anywhere; }
        .ib-error-line{ margin:0 0 8px; padding:8px 12px; border-radius:var(--radius-lg,12px); background:var(--danger-bg); color:var(--danger); font-size:14px; }
        .ib-thead-sub{ font-size:12px; color:var(--text-muted); text-transform:capitalize; }

        .ib-bubbles{ display:grid; gap:8px; padding:4px 0 12px; min-width:0; }
        .ib-bubblerow{ display:flex; min-width:0; }
        .ib-bubblerow.in{ justify-content:flex-start; }
        .ib-bubblerow.out{ justify-content:flex-end; }
        .ib-bubble{
          max-width:min(80%,520px); min-width:0;
          display:grid; gap:4px;
          padding:9px 12px; border-radius:var(--radius-xl,14px);
          font-size:15px; line-height:1.4;
        }
        .ib-bubble.in{
          background:var(--surface,#fff); color:var(--text);
          border:1px solid var(--border,#e5e7eb);
          border-end-start-radius:var(--radius-sm,6px);
        }
        .ib-bubble.out{
          background:var(--public-action-secondary-fill); color:var(--text);
          border:1px solid var(--border);
          border-end-end-radius:var(--radius-sm,6px);
        }
        .ib-bubble.revoked{ border-style:dashed; }
        .ib-body{ overflow-wrap:anywhere; white-space:pre-wrap; }
        .ib-body-muted{ color:var(--text-muted,#6b7280); font-style:italic; }
         .ib-bubble.out .ib-body-muted{ color:var(--text-muted); }
        .ib-revoked{ font-style:italic; color:var(--text-muted); }
        .ib-time{ font-size:12px; color:var(--text-muted); }

        .ib-readonly{
          margin:0; padding:12px; font-size:13px; color:var(--text-muted);
          border:1px dashed var(--border,#e5e7eb); border-radius:var(--radius-lg,12px);
          background:var(--bg-secondary,#f9fafb);
        }

        .ib-composer{
          display:grid; grid-template-columns:minmax(0,1fr) auto; gap:8px; min-width:0;
          align-items:center; padding-top:4px; background:var(--surface);
        }
        .ib :global(.ib-ghost.ib-delete){ color:var(--danger); background:var(--danger-bg); }
        .ib-tools{ display:flex; flex-wrap:wrap; gap:4px; grid-column:1/-1; }
        .ib-tools :global(.ib-tool){
          min-height:40px; min-width:40px; padding:6px 9px; cursor:pointer;
          font:inherit; font-size:14px; color:var(--text); background:#f2faf3;
          border:1px solid var(--border); border-radius:10px;
        }
        .ib-tools :global(.ib-tool:hover), .ib-tools :global(.ib-tool[aria-pressed=true]){ background:var(--lime); }
        .ib-tools :global(.ib-tool:focus-visible), .ib-composer-input:focus-visible{ outline:2px solid var(--accent); outline-offset:2px; }
        .ib-preview{
          grid-column:1/-1; grid-row:3; padding:12px; border-radius:12px;
          background:#e3f8e7; color:var(--text); white-space:pre-wrap; overflow-wrap:anywhere;
        }
        .ib-preview :global(strong){ font-weight:700; }
        .ib-preview :global(code), .ib-tools :global(code){ background:transparent; color:inherit; }
        .ib-composer-input{
          resize:vertical; width:100%;
          flex:1 1 auto; min-width:0;
          min-height:var(--tap-min,44px); padding:10px 14px; box-sizing:border-box;
          border:1px solid var(--border,#e5e7eb); border-radius:14px;
          background:var(--surface,#fff); color:var(--text);
          font:inherit; font-size:16px;
        }

        .ib-composer-send{
          flex:0 0 auto; width:var(--tap-min,44px); height:var(--tap-min,44px);
          display:inline-flex; align-items:center; justify-content:center;
          border:0; border-radius:var(--radius-full,9999px);
          background:var(--lime); color:var(--text); cursor:pointer;
        } :global([data-wcs="components-ws-inbox-inboxview"].ib-composer-send){
          flex:0 0 auto; width:var(--tap-min,44px); height:var(--tap-min,44px);
          display:inline-flex; align-items:center; justify-content:center;
          border:0; border-radius:var(--radius-full,9999px);
          background:var(--lime); color:var(--text); cursor:pointer;
        }
        .ib-composer-send:disabled{ background:var(--bg-hover); color:var(--text-muted); cursor:not-allowed; } :global([data-wcs="components-ws-inbox-inboxview"].ib-composer-send:disabled){ background:var(--bg-hover); color:var(--text-muted); cursor:not-allowed; }
        .ib-composer-send:focus-visible{ outline:2px solid var(--accent,#1a1a1a); outline-offset:2px; } :global([data-wcs="components-ws-inbox-inboxview"].ib-composer-send:focus-visible){ outline:2px solid var(--accent,#1a1a1a); outline-offset:2px; }

        /* ======================================================================
         * MOBILE master/detail swap: show the list OR the thread, full-screen.
         * ====================================================================== */
        @media (max-width:767.98px){
          .ib.ib-thread-open .ib-list-pane{ display:none; }
          .ib.ib-thread-open .ib-thread-pane{ display:block; }
        }

        /* ======================================================================
         * DESKTOP (>=768px): list + thread side by side.
         * ====================================================================== */
        @media (min-width:768px){
          .ib{
            grid-template-columns:minmax(260px,340px) minmax(0,1fr);
            gap:20px;
            align-items:start;
          }
          .ib-title{ font-size:26px; }
          .ib-thread-pane{ display:block; }
          .ib-back{ display:none; } :global([data-wcs="components-ws-inbox-inboxview"].ib-back){ display:none; }
          .ib-thead{ padding-top:0; }
        }

        @media (prefers-reduced-motion:reduce){
          .ib-row,.ib-back,.ib-composer-send{ transition:none; } :global([data-wcs="components-ws-inbox-inboxview"].ib-row), :global([data-wcs="components-ws-inbox-inboxview"].ib-back), :global([data-wcs="components-ws-inbox-inboxview"].ib-composer-send){ transition:none; }
        }
      `}</style>
    </section>
  );
};

export default InboxView;
