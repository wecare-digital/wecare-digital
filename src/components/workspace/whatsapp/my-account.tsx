/**
 * My WhatsApp Account — CUSTOMER limited view (protected)
 *
 * Read-only self-view for an onboarded business customer. Shows ONLY their own
 * linked WhatsApp Business Account (scoped server-side by the caller's
 * custom:partner_waba_id Cognito attribute via GET /partners/me).
 *
 * Customers get no admin controls — no tenant list, no onboarding of others,
 * no disconnect. Those remain in the staff Connected Accounts panel.
 */
import React, { useEffect, useRef, useState } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { authFetch } from '../../../api/client';
import { openExternal } from '../../../lib/capacitor';
import { API_BASE } from '../../../config/constants';

import Button from '../../../components/ui/Button';
interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

type Message = {
    id?: string | null;
    direction?: string | null;
    content?: string | null;
    status?: string | null;
    timestamp?: number | null;
    senderPhone?: string | null;
    messageType?: string | null;
};

function isMessage( value: unknown ): value is Message {
    if ( !value || typeof value !== 'object' || Array.isArray( value ) ) return false;
    const row = value as Record<string, unknown>;
    if ( !row.id && !row.content && !row.messageType ) return false;
    return ( row.timestamp == null || Number.isFinite( row.timestamp ) )
        && [ 'id', 'direction', 'content', 'status', 'senderPhone', 'messageType' ].every(
            field => row[ field ] == null || typeof row[ field ] === 'string'
        );
}

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e5e5e5', borderRadius: 8, padding: 20, marginBottom: 16 };
const row: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f0f0f0', fontSize: 'var(--text-md)' };
const key: React.CSSProperties = { color: 'var(--public-muted)' };

const MyAccountPage: React.FC<PageProps> = ( { signOut, user, embedded = false } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ tenant, setTenant ] = useState<any>( null );
    const [ isAdmin, setIsAdmin ] = useState( false );
    const [ profileError, setProfileError ] = useState( '' );
    const [ readOnly, setReadOnly ] = useState( true );
    const [ linked, setLinked ] = useState<boolean | null>( null );
    const [ wallet, setWallet ] = useState<any>( null );
    const [ ledger, setLedger ] = useState<any[]>( [] );
    const [ loading, setLoading ] = useState( true );
    const [ sendTo, setSendTo ] = useState( '' );
    const [ sendText, setSendText ] = useState( '' );
    const [ sending, setSending ] = useState( false );
    const [ addAmt, setAddAmt ] = useState( '' );
    const [ adding, setAdding ] = useState( false );
    const [ messages, setMessages ] = useState<Message[] | 'loading' | 'error'>( 'loading' );
    const [ analytics, setAnalytics ] = useState<any>( null );

    const refresh = useRef<() => void>( () => {} );
    const loadMessages = () => refresh.current();

    const addFunds = async () => {
        const amount = parseFloat( addAmt );
        if ( !amount || amount <= 0 ) { toast.error( 'Enter a valid amount' ); return; }
        setAdding( true );
        try
        {
            const res = await authFetch( `${API_BASE}/partners/billing/topup-order`, {
                method: 'POST', body: JSON.stringify( { amount } ),
            } );
            const data = await res.json();
            if ( !res.ok || data?.success === false ) throw new Error( data?.error || 'Could not create payment link' );
            // openExternal (src/lib/capacitor) opens the hosted payment link in the in-app
            // browser (@capacitor/browser) when running inside the native WebView shell, and
            // uses the standard web open otherwise. A bare _blank target has no browser tab to
            // open into inside a Capacitor WebView, so the Razorpay top-up link could silently
            // fail to open on the native app - this is the money flow, so it must not.
            if ( data.shortUrl ) { void openExternal( data.shortUrl ); setAddAmt( '' ); }
            else throw new Error( 'No payment link returned' );
        } catch ( e: any ) { toast.error( e?.message || 'Top-up failed' ); }
        finally { setAdding( false ); }
    };

    const sendMessage = async () => {
        if ( !sendTo.trim() || !sendText.trim() ) { toast.error( 'Enter recipient and message' ); return; }
        setSending( true );
        try
        {
            const res = await authFetch( `${API_BASE}/partners/send`, {
                method: 'POST', body: JSON.stringify( { to: sendTo.trim(), type: 'text', text: sendText.trim() } ),
            } );
            const data = await res.json();
            if ( !res.ok || data?.success === false ) throw new Error( data?.error || 'Send failed' );
            toast.success( `Sent — ${data.messageId || ''}` );
            setSendText( '' );
            setTimeout( loadMessages, 1500 );
        } catch ( e: any ) { toast.error( e?.message || 'Send failed' ); }
        finally { setSending( false ); }
    };

    useEffect( () => {
        const controller = new AbortController();
        const { signal } = controller;
        const read = ( path: string ) => authFetch( API_BASE + '/partners/' + path, { signal, cache: 'no-store' } );

        // A revoked session or a changed assignment invalidates the whole view.
        // Ignore late responses from this session, even after a new login.
        const invalidate = () => {
            if ( signal.aborted ) return;
            controller.abort();
            refresh.current = () => {};
            setTenant( null );
            setLinked( null );
            setReadOnly( true );
            setWallet( null );
            setLedger( [] );
            setAnalytics( null );
            setMessages( [] );
            setProfileError( 'Account access could not be verified. Sign in again or contact your administrator.' );
            setLoading( false );
        };

        ( async () => {
            try
            {
                const meRes = await read( 'me' );
                if ( signal.aborted ) return;
                if ( !meRes.ok ) {
                    setProfileError( meRes.status === 401 || meRes.status === 403
                        ? 'Account access could not be verified. Sign in again or contact your administrator.'
                        : 'Account details are unavailable. Reload to try again.' );
                    return;
                }
                const data = await meRes.json();
                if ( signal.aborted ) return;
                if ( data?.isAdmin !== true && data?.linked !== false && !data?.tenant?.wabaId ) {
                    setProfileError( 'Account details could not be verified. Reload to try again.' );
                    return;
                }
                setReadOnly( data.readOnly !== false );
                setTenant( data.tenant || null );
                setIsAdmin( data.isAdmin === true );
                const hasAccount = data.linked !== false && !!data.tenant?.wabaId;
                setLinked( hasAccount );
                if ( data.isAdmin || !hasAccount ) return;
                const accountId = data.tenant.wabaId;
                if ( typeof accountId !== 'string' || !accountId.trim() ) return invalidate();
                const scopedRead = async ( path: string ) => {
                    const response = await read( path );
                    if ( signal.aborted ) return;
                    if ( response.status === 401 || response.status === 403 ) return invalidate();
                    if ( !response.ok ) throw new Error( 'Account data unavailable' );
                    const result = await response.json();
                    if ( signal.aborted ) return;
                    if ( result?.wabaId !== accountId ) return invalidate();
                    return result;
                };
                const bill = await scopedRead( 'billing' );
                if ( signal.aborted ) return;
                setWallet( bill.wallet || null );
                setLedger( Array.isArray( bill.ledger ) ? bill.ledger : [] );

                let latestRequest = 0;
                refresh.current = async () => {
                    const request = ++latestRequest;
                    setMessages( 'loading' );
                    try {
                        const result = await scopedRead( 'messages' );
                        // Always let scopedRead invalidate revoked or mismatched sessions.
                        if ( signal.aborted || request !== latestRequest ) return;
                        setMessages( Array.isArray( result.messages ) && result.messages.every( isMessage )
                            ? result.messages : 'error' );
                    } catch {
                        if ( !signal.aborted && request === latestRequest ) setMessages( 'error' );
                    }
                };
                refresh.current();
                try {
                    const result = await scopedRead( 'billing/analytics?days=30' );
                    if ( !signal.aborted ) setAnalytics( result.analytics || null );
                } catch { /* optional analytics */ }
            } catch
            {
                if ( signal.aborted ) return;
                setProfileError( 'Account details are unavailable. Reload to try again.' );
                setLinked( null );
            } finally
            {
                if ( !signal.aborted ) setLoading( false );
            }
        } )();
        return () => { controller.abort(); refresh.current = () => {}; };
    }, [ toast ] );

    const p = tenant?.details?.phone || {};
    const w = tenant?.details?.waba || {};

    const content = (
        <div style={ { maxWidth: 720, margin: '0 auto', padding: 16 } }>
            { feedback }
            <SEO title="My WhatsApp Account" description="Your linked WhatsApp Business Account." noindex />
            <h1 style={ { fontSize: 22, fontWeight: 700, marginBottom: 4 } }>My WhatsApp Account</h1>
            <p style={ { color: 'var(--public-muted)', fontSize: 'var(--text-sm)', marginBottom: 16 } }>Your linked WhatsApp Business Account and its status.</p>

            { loading ? <div style={ { color: 'var(--public-muted)' } }>Loading…</div>
                : profileError ? <p role="alert">{ profileError }</p>
                : isAdmin ? (
                    <div style={ card }>
                        <p style={ { fontSize: 'var(--text-md)', margin: 0 } }>You’re signed in as an admin. Manage all connected accounts on the <strong>Connected Accounts</strong> page.</p>
                    </div>
                ) : !linked ? (
                    <div style={ card }>
                        <p style={ { fontSize: 'var(--text-md)', margin: 0 } }>No WhatsApp Business Account is linked to your login yet. Please contact WECARE.DIGITAL to complete onboarding.</p>
                    </div>
                ) : (
                    <div style={ card }>
                        <div style={ row }><span style={ key }>Business name</span><span>{ p.name || w.name || '—' }</span></div>
                        <div style={ row }><span style={ key }>Phone number</span><span>{ p.display || '—' }</span></div>
                        <div style={ row }><span style={ key }>Quality rating</span><span>{ p.quality || '—' }</span></div>
                        <div style={ row }><span style={ key }>WABA review status</span><span>{ w.reviewStatus || '—' }</span></div>
                        <div style={ row }><span style={ key }>Status</span><span>{ tenant?.status || '—' }</span></div>
                        <div style={ { ...row, borderBottom: 'none' } }><span style={ key }>Connected on</span><span>{ tenant?.connectedAt ? new Date( tenant.connectedAt ).toLocaleString() : '—' }</span></div>
                    </div>
                ) }

            { !loading && !isAdmin && linked && (
                <div style={ card }>
                    <h3 style={ { marginTop: 0, fontSize: 'var(--text-base)' } }>Wallet & Usage</h3>
                    <div style={ row }>
                        <span style={ key }>Prepaid balance</span>
                        <span style={ { fontWeight: 700 } }>{ wallet ? `${wallet.balance} ${wallet.currency}` : '—' }
                            { wallet?.status === 'SUSPENDED' && <span style={ { color: '#374151', marginLeft: 8, fontSize: 'var(--text-xs)' } }>SUSPENDED — top up to resume</span> }
                        </span>
                    </div>
                    <div style={ { marginTop: 10, fontSize: 'var(--text-sm)', color: '#555' } }>Recent activity</div>
                    { ledger.length === 0 ? <div style={ { fontSize: 'var(--text-sm)', color: 'var(--public-muted)', marginTop: 4 } }>No usage yet.</div>
                        : (
                            <div style={ { marginTop: 6 } }>
                                { ledger.slice( 0, 10 ).map( ( l, i ) => (
                                    <div key={ i } style={ { display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', padding: '4px 0', borderBottom: '1px solid #f5f5f5' } }>
                                        <span style={ { color: '#666' } }>{ l.ts ? new Date( l.ts ).toLocaleString() : '' } · { l.type }{ l.category ? ` (${l.category})` : '' }</span>
                                        <span style={ { color: l.type === 'topup' ? 'var(--accent)' : '#374151' } }>{ l.type === 'topup' ? '+' : '−' }{ l.amount } · bal { l.balanceAfter }</span>
                                    </div>
                                ) ) }
                            </div>
                        ) }
                    { !readOnly && <>
                    <div style={ { marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } }>
                        <label data-public-integrated-field=""><span>Amount (INR)</span><input data-public-ui="" data-public-neutral-placeholder="" value={ addAmt } onChange={ e => setAddAmt( e.target.value ) } type="number" placeholder="amount (INR)" /></label>
                        <Button variant="primary" size="sm" onClick={ addFunds } disabled={ adding }>
                            { adding ? 'Creating link…' : 'Add funds' }
                        </Button>
                    </div>
                    <p style={ { fontSize: 'var(--text-xs)', color: 'var(--public-muted)', marginTop: 8 } }>Your balance updates automatically after payment.</p>
                    </> }
                    { analytics && (
                        <div style={ { marginTop: 14, paddingTop: 12, borderTop: '1px solid #f0f0f0' } }>
                            <div style={ { fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 6 } }>Usage (last 30 days)</div>
                            <div style={ { fontSize: 'var(--text-sm)', color: '#444' } }>
                                { analytics.messageCount || 0 } messages · spent { analytics.totalSpend || 0 } { analytics.currency } · topped up { analytics.totalTopup || 0 } { analytics.currency }
                            </div>
                            { analytics.spendByCategory && Object.keys( analytics.spendByCategory ).length > 0 && (
                                <div style={ { fontSize: 'var(--text-xs)', color: '#666', marginTop: 4 } }>
                                    { Object.entries( analytics.spendByCategory ).map( ( [ c, v ]: any ) => `${c}: ${v}` ).join( ' · ' ) }
                                </div>
                            ) }
                        </div>
                    ) }
                </div>
            ) }

            { !loading && !isAdmin && linked && !readOnly && (
                <div style={ card }>
                    <h3 style={ { marginTop: 0, fontSize: 'var(--text-base)' } }>Send a message</h3>
                    <p style={ { fontSize: 'var(--text-xs)', color: 'var(--public-muted)', marginTop: 0 } }>Sends from your WhatsApp number. Charged to your prepaid wallet.</p>
                    <label data-public-integrated-field=""><span>Recipient (E.164)</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" value={ sendTo } onChange={ e => setSendTo( e.target.value ) } placeholder="Recipient (E.164, e.g. 919900000000)" /></label>
                    <label data-public-integrated-field=""><span>Message text</span><textarea data-public-ui="" data-public-neutral-placeholder="" value={ sendText } onChange={ e => setSendText( e.target.value ) } placeholder="Message text" /></label>
                    <Button variant="primary" size="md" onClick={ sendMessage } disabled={ sending }>
                        { sending ? 'Sending…' : 'Send message' }
                    </Button>
                </div>
            ) }

            { !loading && !isAdmin && linked && (
                <div style={ card }>
                    <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } }>
                        <h3 style={ { margin: 0, fontSize: 'var(--text-base)' } }>Recent messages</h3>
                        <Button variant="secondary" size="sm" disabled={ messages === 'loading' } onClick={ loadMessages }>Refresh</Button>
                    </div>
                    { messages === 'loading' ? <p role="status">Loading messages…</p>
                        : messages === 'error' ? <p role="alert">Messages are unavailable. Select Refresh to try again.</p>
                        : messages.length === 0 ? <p role="status">No messages yet.</p>
                        : (
                            <div style={ { marginTop: 8 } }>
                                { messages.map( ( m, i ) => (
                                    <div key={ m.id || i } style={ { padding: '8px 0', borderBottom: '1px solid #f5f5f5', fontSize: 'var(--text-sm)' } }>
                                        <div style={ { display: 'flex', justifyContent: 'space-between', color: '#666', fontSize: 'var(--text-xs)' } }>
                                            <span>{ m.direction === 'inbound' ? '⬇ received' : '⬆ sent' }{ m.senderPhone ? ` · ${m.senderPhone}` : '' }</span>
                                            <span>{ m.timestamp ? new Date( m.timestamp * 1000 ).toLocaleString() : '' } · { m.status }</span>
                                        </div>
                                        <div style={ { marginTop: 2, color: '#222' } }>{ ( m.content || m.messageType || '' ).slice( 0, 200 ) }</div>
                                    </div>
                                ) ) }
                            </div>
                        ) }
                </div>
            ) }
        </div>
    );

    if ( embedded ) return content;
    return <Layout user={ user } onSignOut={ signOut }>{ content }</Layout>;
};

export default MyAccountPage;
