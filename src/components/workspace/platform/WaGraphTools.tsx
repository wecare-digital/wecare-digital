/**
 * WhatsApp Graph Admin Tools
 * One hub for the WhatsApp Business Platform admin modules that proxy the Meta Graph API:
 * Campaign Schedules, Commerce Settings, QR Codes, Conversational Automation,
 * Link Preview Validator, Assigned Users, and AI-Provider Pricing Policy.
 */
import NextImage from 'next/image';
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import Button from '../../../components/ui/Button';
import Spinner from '../../../components/ui/Spinner';
import Table from '../../../components/ui/Table';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useConfirm } from '../../../contexts/ConfirmContext';
import Select, { type SelectOption } from '../../../components/ui/Select';
import DateTimeField from '../../../components/ui/DateTimeField';
import * as api from '../../../api/client';
import { WHATSAPP_PHONES } from '../../../config/constants';
import Checkbox from '../../ui/Checkbox';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const PHONES = [
    { label: `WABA 1 · ${WHATSAPP_PHONES.primary.name}`, phoneId: WHATSAPP_PHONES.primary.metaPhoneId, wabaId: WHATSAPP_PHONES.primary.wabaId },
    { label: `WABA 2 · ${WHATSAPP_PHONES.secondary.name}`, phoneId: WHATSAPP_PHONES.secondary.metaPhoneId, wabaId: WHATSAPP_PHONES.secondary.wabaId },
];

const TABS = [
    'Schedules', 'Commerce', 'QR Codes', 'Conversational Automation',
    'Link Preview', 'Throughput', 'Direct Send', 'Marketing (MM Lite)', 'Assigned Users', 'AI Pricing Policy',
] as const;
type Tab = typeof TABS[ number ];

const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 12, padding: 20, background: 'var(--surface)', marginBottom: 16 };
const label: React.CSSProperties = { fontSize: 'var(--text-sm)', color: 'var(--text-muted)', display: 'block' };

/* Hoisted option rows. The account list is derived from PHONES so the two cannot drift, and
   its value is the INDEX as a string, which is what `phoneIdx` holds as a number. */
const PHONE_OPTIONS: SelectOption[] = PHONES.map( ( p, i ) => ( { value: String( i ), label: p.label } ) );
const DIRECT_SEND_CATEGORY_OPTIONS: SelectOption[] = [
    { value: 'utility', label: 'utility' },
    { value: 'authentication', label: 'authentication' },
];

/* LAYOUT ONLY - the 320px the account control carried as a flex child, and the `marginTop: 4`
   the `input` object gave the field controls. */
const ACCOUNT_SELECT_STYLE: React.CSSProperties = { flex: '0 0 320px' };
const FIELD_SELECT_STYLE: React.CSSProperties = { marginTop: 4 };

export default function WAGraphTools ( { signOut, user, embedded }: PageProps ) {
    const { toast, feedback } = useInlineNotice();
    const confirm = useConfirm();
    const [ tab, setTab ] = useState<Tab>( 'Schedules' );
    const [ phoneIdx, setPhoneIdx ] = useState( 0 );
    const phone = PHONES[ phoneIdx ];

    const body = (
            <div style={ { padding: 24, maxWidth: 1000 } }>
                <h1 style={ { fontSize: 'var(--h2)', fontWeight: 600, margin: 0 } }>WhatsApp Graph Admin Tools</h1>
                <p style={ { color: 'var(--text-secondary)', marginTop: 8 } }>
                    Manage Meta Graph API features for your WhatsApp Business accounts. All calls run server-side with secure token handling.
                </p>

                {/* Account selector */ }
                <div style={ { ...card, display: 'flex', gap: 16, alignItems: 'center' } }>
                    { /* The `label` caption is UNASSOCIATED - no `for`, no wrapped control - so it
                         was never a name source. It stays and the control takes `ariaLabel`.
                         `phoneIdx` is a NUMBER in state, so the option value is that index as a
                         string and `Number( v )` does the conversion the native handler already
                         did: `value` is always a string in this contract and the state shape is
                         unchanged. */ }
                    <label style={ label }>Account</label>
                    <Select ariaLabel="Account" value={ String( phoneIdx ) }
                        onChange={ v => setPhoneIdx( Number( v ) ) }
                        options={ PHONE_OPTIONS } style={ ACCOUNT_SELECT_STYLE } />
                    <span style={ { color: 'var(--text-muted)', fontSize: 'var(--text-sm)' } }>
                        phoneId { phone.phoneId } · wabaId { phone.wabaId }
                    </span>
                </div>

                {/* Tabs */ }
                <div style={ { display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 } }>
                    { TABS.map( t => (
                        <Button variant="secondary" glyph={ false } key={ t } onClick={ () => setTab( t ) } style={ {
                            padding: '6px 14px', borderRadius: 8, cursor: 'pointer',
                            border: `1px solid ${tab === t ? 'var(--accent)' : 'var(--border)'}`,
                            background: tab === t ? 'var(--accent-light, #eef2ff)' : 'var(--bg-secondary)',
                            fontWeight: tab === t ? 600 : 400, fontSize: 'var(--text-sm)',
                        } }>{ t }</Button>
                    ) ) }
                </div>

                { feedback }

                { tab === 'Schedules' && <SchedulesTab wabaId={ phone.wabaId } toast={ toast } /> }
                { tab === 'Commerce' && <CommerceTab phoneId={ phone.phoneId } toast={ toast } /> }
                { tab === 'QR Codes' && <QrTab phoneId={ phone.phoneId } toast={ toast } confirm={ confirm } /> }
                { tab === 'Conversational Automation' && <ConvAutomationTab phoneId={ phone.phoneId } toast={ toast } /> }
                { tab === 'Link Preview' && <LinkPreviewTab toast={ toast } /> }
                { tab === 'Throughput' && <ThroughputTab phoneId={ phone.phoneId } toast={ toast } /> }
                { tab === 'Direct Send' && <DirectSendTab phoneId={ phone.phoneId } wabaId={ phone.wabaId } toast={ toast } /> }
                { tab === 'Marketing (MM Lite)' && <MarketingTab phoneId={ phone.phoneId } wabaId={ phone.wabaId } toast={ toast } /> }
                { tab === 'Assigned Users' && <AssignedUsersTab wabaId={ phone.wabaId } toast={ toast } confirm={ confirm } /> }
                { tab === 'AI Pricing Policy' && <AiPolicyTab toast={ toast } confirm={ confirm } /> }
            </div>
    );

    if ( embedded ) return body;
    return (
        <Layout onSignOut={ signOut } user={ user }>
            <SEO title="WA Graph Tools" description="WhatsApp Business Platform admin tools" />
            { body }
        </Layout>
    );
}

// ── Schedules ──
function SchedulesTab ( { wabaId, toast }: { wabaId: string; toast: any } ) {
    const [ rows, setRows ] = useState<api.CampaignSchedule[]>( [] );
    const [ loading, setLoading ] = useState( false );
    const [ form, setForm ] = useState( { hsm_id: '', audience_id: '', waba_cs_id: '', name: '', description: '', delivery_time: '' } );
    const [ saving, setSaving ] = useState( false );

    const load = useCallback( async () => {
        setLoading( true );
        try { setRows( await api.listSchedules( wabaId ) ); }
        catch ( e: any ) { toast.error( e.message || 'Failed to load schedules' ); }
        finally { setLoading( false ); }
    }, [ wabaId, toast ] );
    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );

    const create = async () => {
        if ( !form.hsm_id || !form.audience_id || !form.waba_cs_id || !form.name || !form.description || !form.delivery_time )
        {
            toast.error( 'All fields are required' ); return;
        }
        setSaving( true );
        try
        {
            const res = await api.createSchedule( wabaId, { ...form, delivery_time: Math.floor( new Date( form.delivery_time ).getTime() / 1000 ) } );
            if ( res.success ) { toast.success( 'Schedule created' ); setForm( { hsm_id: '', audience_id: '', waba_cs_id: '', name: '', description: '', delivery_time: '' } ); load(); }
            else toast.error( res.error || 'Failed to create schedule' );
        } finally { setSaving( false ); }
    };

    return (
        <div style={ card }>
            <h3>Campaign Schedules</h3>
            { loading ? <Spinner /> : (
                <Table<any> ariaLabel="Schedules" keyField="id" data={ rows } emptyMessage="No schedules" columns={ [
                        { key: 'name', header: 'Name' },
                        { key: 'delivery_time', header: 'Delivery', render: ( r: any ) => r.delivery_time ? new Date( r.delivery_time * 1000 ).toLocaleString() : '—' },
                        { key: 'status', header: 'Status' },
                    ] } />
            ) }
            <h4>Create schedule</h4>
            <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 } }>
                { ( [ 'name', 'description', 'hsm_id', 'audience_id', 'waba_cs_id' ] as const ).map( k => (
                    <label key={ k } data-public-integrated-field=""><span>{ k }</span>
                        <input value={ ( form as any )[ k ] } onChange={ e => setForm( { ...form, [ k ]: e.target.value } ) } data-public-ui="" /></label>
                ) ) }
                { /* `delivery_time` is posted verbatim, and DateTimeField emits the same
                     `YYYY-MM-DDTHH:MM` the native control did, so the request body is
                     unchanged. The bare <label> beside it named nothing - no htmlFor, no
                     wrapping - so the field takes the words as its own label and gains an
                     accessible name. `input` was the local appearance style object; the
                     component draws itself from form-controls.css, so only the label's own
                     type style is carried across. */ }
                <DateTimeField label="delivery_time" style={ label } value={ form.delivery_time }
                    onChange={ v => setForm( { ...form, delivery_time: v } ) } />
            </div>
            <div style={ { marginTop: 12 } }><Button variant="primary" onClick={ create } loading={ saving }>Create Schedule</Button></div>
        </div>
    );
}

// ── Commerce ──
function CommerceTab ( { phoneId, toast }: { phoneId: string; toast: any } ) {
    const [ s, setS ] = useState<api.CommerceSettings>( {} );
    const [ loading, setLoading ] = useState( false );
    const [ saving, setSaving ] = useState( false );
    const load = useCallback( async () => {
        setLoading( true );
        try { setS( await api.getCommerceSettings( phoneId ) ); } catch ( e: any ) { toast.error( e.message ); } finally { setLoading( false ); }
    }, [ phoneId, toast ] );
    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );
    const save = async () => {
        setSaving( true );
        try
        {
            const res = await api.updateCommerceSettings( phoneId, { is_cart_enabled: !!s.is_cart_enabled, is_catalog_visible: !!s.is_catalog_visible } );
            res.success ? toast.success( 'Commerce settings saved' ) : toast.error( res.error || 'Failed' );
        } finally { setSaving( false ); }
    };
    return (
        <div style={ card }>
            <h3>Commerce Settings</h3>
            { loading ? <Spinner /> : (
                <>
                    <label style={ { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 } }>
                        <Checkbox checked={ !!s.is_cart_enabled } onChange={ e => setS( { ...s, is_cart_enabled: e.target.checked } ) } /> Cart enabled
                    </label>
                    <label style={ { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 } }>
                        <Checkbox checked={ !!s.is_catalog_visible } onChange={ e => setS( { ...s, is_catalog_visible: e.target.checked } ) } /> Catalog visible
                    </label>
                    <Button variant="primary" onClick={ save } loading={ saving }>Save</Button>
                </>
            ) }
        </div>
    );
}

// ── QR Codes ──
function QrTab ( { phoneId, toast, confirm }: { phoneId: string; toast: any; confirm: any } ) {
    const [ rows, setRows ] = useState<api.QrCode[]>( [] );
    const [ loading, setLoading ] = useState( false );
    const [ msg, setMsg ] = useState( '' );
    const [ saving, setSaving ] = useState( false );
    const load = useCallback( async () => {
        setLoading( true );
        try { setRows( await api.listQrCodes( phoneId ) ); } catch ( e: any ) { toast.error( e.message ); } finally { setLoading( false ); }
    }, [ phoneId, toast ] );
    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );
    const create = async () => {
        if ( !msg.trim() ) { toast.error( 'Prefilled message required' ); return; }
        setSaving( true );
        try { const r = await api.createQrCode( phoneId, msg.trim() ); r.success ? ( toast.success( 'QR created' ), setMsg( '' ), load() ) : toast.error( r.error || 'Failed' ); }
        finally { setSaving( false ); }
    };
    const del = async ( code: string ) => {
        if ( !( await confirm( { title: 'Delete QR code', message: 'This invalidates the deep link permanently.', danger: true, confirmText: 'Delete' } ) ) ) return;
        const r = await api.deleteQrCode( phoneId, code ); r.success ? ( toast.success( 'Deleted' ), load() ) : toast.error( r.error || 'Failed' );
    };
    return (
        <div style={ card }>
            <h3>Message QR Codes</h3>
            <div style={ { display: 'flex', gap: 8, marginBottom: 16 } }>
                <label data-public-integrated-field="" style={ { flex: 1 } }><span>Prefilled message</span><input data-public-ui="" data-public-neutral-placeholder="" placeholder="Prefilled message" value={ msg } onChange={ e => setMsg( e.target.value ) } /></label>
                <Button variant="primary" onClick={ create } loading={ saving }>Create</Button>
            </div>
            { loading ? <Spinner /> : rows.map( q => (
                <div key={ q.code } style={ { display: 'flex', alignItems: 'center', gap: 12, borderTop: '1px solid var(--border-light)', padding: '8px 0' } }>
                    { q.qr_image_url && <NextImage unoptimized src={ q.qr_image_url } alt="qr" width={ 48 } height={ 48 } /> }
                    <div style={ { flex: 1 } }>
                        <div style={ { fontFamily: 'var(--font-mono)' } }>{ q.code }</div>
                        <div style={ { fontSize: 'var(--text-sm)', color: 'var(--text-muted)' } }>{ q.prefilled_message }</div>
                    </div>
                    <Button variant="danger" size="sm" onClick={ () => del( q.code ) }>Delete</Button>
                </div>
            ) ) }
            { !loading && rows.length === 0 && <p style={ { color: 'var(--text-muted)' } }>No QR codes</p> }
        </div>
    );
}

// ── Conversational Automation ──
function ConvAutomationTab ( { phoneId, toast }: { phoneId: string; toast: any } ) {
    const [ welcome, setWelcome ] = useState( true );
    const [ prompts, setPrompts ] = useState( '' );
    const [ commands, setCommands ] = useState<api.BotCommand[]>( [ { command_name: '', command_description: '' } ] );
    const [ saving, setSaving ] = useState( false );
    const [ loading, setLoading ] = useState( false );

    // Load the LIVE config from Meta so the editor reflects what's actually set.
    const load = useCallback( async () => {
        setLoading( true );
        try
        {
            const ca = await api.getConversationalAutomation( phoneId );
            setWelcome( ca.enable_welcome_message );
            setPrompts( ( ca.prompts || [] ).join( '\n' ) );
            setCommands( ca.commands.length ? ca.commands : [ { command_name: '', command_description: '' } ] );
        } catch ( e: any ) { toast.error( e.message || 'Failed to load current config' ); }
        finally { setLoading( false ); }
    }, [ phoneId, toast ] );
    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );

    const save = async () => {
        const promptList = prompts.split( '\n' ).map( p => p.trim() ).filter( Boolean ).slice( 0, 4 );
        const cmds = commands.filter( c => c.command_name && c.command_description );
        setSaving( true );
        try
        {
            const r = await api.configureConversationalAutomation( phoneId, { enable_welcome_message: welcome, prompts: promptList, commands: cmds } );
            r.success ? toast.success( 'Saved' ) : toast.error( r.error || 'Failed' );
        } finally { setSaving( false ); }
    };
    return (
        <div style={ card }>
            <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }>
                <h3 style={ { margin: 0 } }>Conversational Automation</h3>
                <Button variant="secondary" size="sm" onClick={ load } loading={ loading }>Reload live config</Button>
            </div>
            <p style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 4 } }>
                Commands appear when a user types <b>/</b> in the chat. Ice-breakers show only in a brand-new chat thread. Names are lower-cased and cannot contain emojis.
            </p>
            <label style={ { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, marginTop: 12 } }>
                <Checkbox checked={ welcome } onChange={ e => setWelcome( e.target.checked ) } /> Enable welcome message
            </label>
            <label data-public-integrated-field=""><span>Ice-breaker prompts (one per line, max 4)</span>
            <textarea rows={ 4 } value={ prompts } onChange={ e => setPrompts( e.target.value ) } data-public-ui="" /></label>
            <label style={ { ...label, marginTop: 12 } }>Commands (max 30, unique names)</label>
            { commands.map( ( c, i ) => (
                <div key={ i } style={ { display: 'flex', gap: 8, marginTop: 6 } }>
                    <label data-public-integrated-field="" style={ { flex: 1 } }><span>Command name</span><input data-public-ui="" data-public-neutral-placeholder="" placeholder="command_name" value={ c.command_name }
                        onChange={ e => setCommands( commands.map( ( x, j ) => j === i ? { ...x, command_name: e.target.value } : x ) ) } /></label>
                    <label data-public-integrated-field="" style={ { flex: 1 } }><span>Description</span><input data-public-ui="" data-public-neutral-placeholder="" placeholder="description" value={ c.command_description }
                        onChange={ e => setCommands( commands.map( ( x, j ) => j === i ? { ...x, command_description: e.target.value } : x ) ) } /></label>
                </div>
            ) ) }
            <div style={ { marginTop: 8, display: 'flex', gap: 8 } }>
                <Button variant="secondary" size="sm" onClick={ () => setCommands( [ ...commands, { command_name: '', command_description: '' } ] ) } disabled={ commands.length >= 30 }>+ Command</Button>
                <Button variant="primary" onClick={ save } loading={ saving }>Save</Button>
            </div>
        </div>
    );
}

// ── Link Preview ──
function LinkPreviewTab ( { toast }: { toast: any } ) {
    const [ url, setUrl ] = useState( '' );
    const [ result, setResult ] = useState<api.LinkPreviewResult | null>( null );
    const [ loading, setLoading ] = useState( false );
    const check = async () => {
        if ( !url.startsWith( 'http' ) ) { toast.error( 'Enter a valid http(s) URL' ); return; }
        setLoading( true );
        try { setResult( await api.checkLinkPreview( url ) ); } catch ( e: any ) { toast.error( e.message ); } finally { setLoading( false ); }
    };
    return (
        <div style={ card }>
            <h3>Link Preview Validator</h3>
            <div style={ { display: 'flex', gap: 8 } }>
                <label data-public-integrated-field="" style={ { flex: 1 } }><span>Page URL</span><input data-public-ui="" data-public-neutral-placeholder="" placeholder="https://example.com/page" value={ url } onChange={ e => setUrl( e.target.value ) } /></label>
                <Button variant="primary" onClick={ check } loading={ loading }>Check</Button>
            </div>
            { result && (
                <div style={ { marginTop: 16 } }>
                    <p style={ { fontWeight: 600, color: result.ok ? '#166534' : 'var(--warning)' } }>{ result.ok ? '✓ Looks good for WhatsApp previews' : '⚠ Issues found' }</p>
                    <Table<any> ariaLabel="Open Graph tags" keyField="k" data={ Object.entries( result.og || {} ).map( ( [ k, v ] ) => ( { k, v } ) ) } columns={ [
                        { key: 'k', header: 'Tag', render: ( r: any ) => <span style={ { color: 'var(--text-muted)' } }>{ r.k }</span> },
                        { key: 'v', header: 'Value', render: ( r: any ) => r.v || <em style={ { color: '#1f2937' } }>missing</em> },
                    ] } />
                    { result.warnings?.length > 0 && (
                        <ul style={ { marginTop: 8, color: 'var(--warning)' } }>{ result.warnings.map( ( w, i ) => <li key={ i }>{ w }</li> ) }</ul>
                    ) }
                    { result.note && <p style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 8 } }>{ result.note }</p> }
                </div>
            ) }
        </div>
    );
}

// ── Throughput ──
function ThroughputTab ( { phoneId, toast }: { phoneId: string; toast: any } ) {
    const [ info, setInfo ] = useState<api.ThroughputInfo | null>( null );
    const [ loading, setLoading ] = useState( false );
    const load = useCallback( async () => {
        setLoading( true );
        try { setInfo( await api.getThroughput( phoneId ) ); }
        catch ( e: any ) { toast.error( e.message || 'Failed to load throughput' ); }
        finally { setLoading( false ); }
    }, [ phoneId, toast ] );
    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );

    const levelLabel: Record<string, string> = {
        STANDARD: 'Standard (80 msg/sec)',
        HIGH: 'High (1,000 msg/sec)',
        NOT_APPLICABLE: 'WhatsApp Business app number (fixed 20 msg/sec)',
    };
    const qualityColor: Record<string, string> = { GREEN: '#166534', YELLOW: 'var(--warning)', RED: '#1f2937' };

    return (
        <div style={ card }>
            <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }>
                <h3 style={ { margin: 0 } }>Throughput &amp; Quality</h3>
                <Button variant="secondary" size="sm" onClick={ load } loading={ loading }>Refresh</Button>
            </div>
            <p style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 4 } }>
                Throughput is Meta-managed and auto-upgrades to 1,000 msg/sec when eligible (unlimited messaging limit, 100K+ unique recipients / 24h, quality YELLOW or higher). It cannot be set manually.
            </p>
            { loading && !info ? <Spinner /> : info && (
                <Table<any> ariaLabel="Phone number throughput" keyField="label" data={ [
                        { label: 'Phone', value: <>{ info.displayPhoneNumber || phoneId } { info.verifiedName ? `· ${info.verifiedName}` : '' }</> },
                        { label: 'Throughput level', value: <span style={ { fontWeight: 600 } }>{ levelLabel[ info.throughputLevel ] || info.throughputLevel || 'Unknown' }</span> },
                        { label: 'Max messages/sec', value: info.messagesPerSecond ?? '—' },
                        { label: 'Quality rating', value: <span style={ { fontWeight: 600, color: qualityColor[ info.qualityRating ] || 'inherit' } }>{ info.qualityRating || '—' }</span> },
                        { label: 'Status', value: info.status || '—' },
                        ...( info.platformType ? [ { label: 'Platform', value: info.platformType } ] : [] ),
                    ] } columns={ [
                        { key: 'label', header: 'Field', render: ( r: any ) => <span style={ { color: 'var(--text-muted)' } }>{ r.label }</span> },
                        { key: 'value', header: 'Value' },
                    ] } />
            ) }
        </div>
    );
}

// ── Direct Send (Beta) ──
function DirectSendTab ( { phoneId, wabaId, toast }: { phoneId: string; wabaId: string; toast: any } ) {
    const [ to, setTo ] = useState( '' );
    const [ category, setCategory ] = useState<'utility' | 'authentication'>( 'utility' );
    const [ text, setText ] = useState( '' );
    const [ templateName, setTemplateName ] = useState( '' );
    const [ ttl, setTtl ] = useState( '' );
    const [ sending, setSending ] = useState( false );
    const [ resultMsg, setResultMsg ] = useState<{ ok: boolean; text: string; hint?: string } | null>( null );

    // Onboarding: generated templates + MM Lite status.
    // The sample-upload panel was removed on 2026-10-06 — /{waba_id}/message_samples
    // is not a documented Meta endpoint. Meta performs Direct Send onboarding itself
    // and adds the fallback templates; there is no self-serve sample upload.
    const [ gen, setGen ] = useState<api.GeneratedTemplate[]>( [] );
    const [ genBusy, setGenBusy ] = useState( false );
    const [ mm, setMm ] = useState<{ onboardingStatus: string; time: string } | null>( null );

    const loadGen = useCallback( async () => {
        setGenBusy( true );
        try { setGen( ( await api.listGeneratedTemplates( wabaId ) ).templates ); }
        catch ( e: any ) { toast.error( e.message || 'Failed to load templates' ); }
        finally { setGenBusy( false ); }
    }, [ wabaId, toast ] );
    const loadMm = useCallback( async () => {
        try { setMm( await api.getMmOnboardingStatus( wabaId ) ); } catch { /* non-fatal */ }
    }, [ wabaId ] );
    useEffect( () => scheduleRequest( () => { loadMm(); } ), [ loadMm ] );

    const send = async () => {
        if ( !to ) { toast.error( 'Recipient phone required' ); return; }
        if ( !text ) { toast.error( 'Message body required' ); return; }
        setSending( true ); setResultMsg( null );
        try
        {
            const r = await api.directSend( phoneId, {
                to, category, text,
                templateName: templateName.trim() || undefined,
                ttlSeconds: ttl ? Number( ttl ) : undefined,
            } );
            if ( r.success ) { setResultMsg( { ok: true, text: 'Sent ✓' } ); toast.success( 'Direct Send accepted' ); }
            else
            {
                setResultMsg( { ok: false, text: r.error || 'Failed', hint: r.directSendHint } );
                // Three distinct outcomes, because the fix differs for each: not
                // onboarded is an eligibility request, restricted is an enforcement
                // problem, anything else is a request defect.
                if ( r.betaGated ) toast.error( 'Direct Send is not enabled for this WABA yet' );
                else if ( r.restricted ) toast.error( 'Direct Send access is restricted or capped by Meta enforcement' );
                else toast.error( r.error || 'Failed' );
            }
        } catch ( e: any ) { setResultMsg( { ok: false, text: e.message } ); toast.error( e.message ); }
        finally { setSending( false ); }
    };

    return (
        <div style={ card }>
            <h3 style={ { margin: 0 } }>Direct Send <span style={ { fontSize: 'var(--text-xs)', color: 'var(--warning)', background: 'var(--warning-bg)', padding: '2px 8px', borderRadius: 6, marginLeft: 8 } }>BETA</span></h3>
            <p style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 6 } }>
                Send a utility/authentication message without pre-creating a template — Meta auto-generates the template. Requires this WABA to be onboarded to Direct Send by Meta (check the eligibility banner in WhatsApp Manager). Until then a send returns Graph <b>code 100</b>, with <code>error_data.details</code> saying the category requires Direct Send and to use an approved template instead. Codes <b>139200 / 131064</b> mean something different: access was granted and has been <b>restricted or capped by enforcement</b>.
            </p>
            <label data-public-integrated-field=""><span>Recipient phone (digits or +E.164)</span>
            <input placeholder="918100640044" value={ to } onChange={ e => setTo( e.target.value ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            <label style={ { ...label, marginTop: 12 } }>Category</label>
            <Select ariaLabel="Category" value={ category }
                onChange={ v => setCategory( v as any ) }
                options={ DIRECT_SEND_CATEGORY_OPTIONS } style={ FIELD_SELECT_STYLE } />
            <label data-public-integrated-field="" style={ { marginTop: 12 } }><span>Message body (max 1024 chars)</span>
            <textarea rows={ 4 } maxLength={ 1024 } value={ text } onChange={ e => setText( e.target.value ) } data-public-ui="" /></label>
            <label data-public-integrated-field="" style={ { marginTop: 12 } }><span>Business template name (optional, utility only — lowercase a-z 0-9 _)</span>
            <input placeholder="order_shipment_update" value={ templateName } onChange={ e => setTemplateName( e.target.value ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            <label data-public-integrated-field="" style={ { marginTop: 12 } }><span>TTL seconds (optional — utility 30–43200, authentication 30–900)</span>
            <input type="number" placeholder="3600" value={ ttl } onChange={ e => setTtl( e.target.value ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            <div style={ { marginTop: 12 } }>
                <Button variant="primary" onClick={ send } loading={ sending }>Send</Button>
            </div>
            { resultMsg && (
                <div style={ { marginTop: 12, fontSize: 'var(--text-sm)' } }>
                    <p style={ { fontWeight: 600, color: resultMsg.ok ? '#166534' : '#1f2937' } }>{ resultMsg.text }</p>
                    { resultMsg.hint && <p style={ { color: 'var(--warning)', marginTop: 4 } }>{ resultMsg.hint }</p> }
                </div>
            ) }

            {/* Generated templates */ }
            <div style={ { marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border-light)' } }>
                <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }>
                    <h4 style={ { margin: 0 } }>Auto-generated templates</h4>
                    <Button variant="secondary" size="sm" onClick={ loadGen } loading={ genBusy }>Load</Button>
                </div>
                { gen.length > 0 ? (
                    <Table<any> ariaLabel="Generated templates" keyField="name" data={ gen } columns={ [
                        { key: 'name', header: 'Template', render: ( t: any ) => <span style={ { fontFamily: 'var(--font-mono)' } }>{ t.name }</span> },
                        { key: 'category', header: 'Category', render: ( t: any ) => <span style={ { color: 'var(--text-muted)' } }>{ t.category }</span> },
                        { key: 'status', header: 'Status', render: ( t: any ) => <span style={ { color: t.status === 'APPROVED' ? '#166534' : 'var(--warning)' } }>{ t.status }</span> },
                    ] } />
                ) : <p style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 8 } }>No auto-generated templates loaded. (These appear after Direct Send is active and messages are sent.)</p> }
            </div>

            {/* MM Lite onboarding status */ }
            { mm && (
                <div style={ { marginTop: 16, fontSize: 'var(--text-sm)', color: 'var(--text-muted)' } }>
                    Marketing Messages (MM Lite) onboarding: <b style={ { color: 'var(--text-primary)' } }>{ mm.onboardingStatus || 'unknown' }</b>{ mm.time ? ` · ${mm.time}` : '' }
                </div>
            ) }
        </div>
    );
}

// ── Marketing (MM Lite) ──
function MarketingTab ( { phoneId, wabaId, toast }: { phoneId: string; wabaId: string; toast: any } ) {
    const [ to, setTo ] = useState( '' );
    const [ templateName, setTemplateName ] = useState( '' );
    const [ language, setLanguage ] = useState( 'en' );
    const [ paramsText, setParamsText ] = useState( '' );
    const [ sharing, setSharing ] = useState( true );
    const [ productPolicy, setProductPolicy ] = useState<'CLOUD_API_FALLBACK' | 'STRICT'>( 'CLOUD_API_FALLBACK' );
    const [ sending, setSending ] = useState( false );
    const [ mm, setMm ] = useState<{ onboardingStatus: string; time: string } | null>( null );

    const loadMm = useCallback( async () => {
        try { setMm( await api.getMmOnboardingStatus( wabaId ) ); } catch { /* non-fatal */ }
    }, [ wabaId ] );
    useEffect( () => scheduleRequest( () => { loadMm(); } ), [ loadMm ] );

    const send = async () => {
        if ( !to ) { toast.error( 'Recipient phone required' ); return; }
        if ( !templateName ) { toast.error( 'Approved marketing template name required' ); return; }
        setSending( true );
        try
        {
            const params = paramsText.split( ',' ).map( p => p.trim() ).filter( Boolean );
            const r = await api.sendMarketingMessage( phoneId, { to, templateName, language, params, messageActivitySharing: sharing, productPolicy } );
            r.success ? toast.success( 'Marketing message sent' ) : toast.error( r.error || 'Failed' );
        } finally { setSending( false ); }
    };

    const onboarded = mm?.onboardingStatus === 'ONBOARDED';
    return (
        <div style={ card }>
            <h3 style={ { margin: 0 } }>Marketing Messages (MM Lite)</h3>
            <p style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 6 } }>
                Send optimized marketing template messages over Cloud API. Requires an APPROVED marketing template on this WABA.
                Onboarding status: <b style={ { color: onboarded ? '#166534' : 'var(--warning)' } }>{ mm?.onboardingStatus || '…' }</b>
            </p>
            <label data-public-integrated-field=""><span>Recipient phone (digits or +E.164)</span>
            <input placeholder="918100640044" value={ to } onChange={ e => setTo( e.target.value ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            <label data-public-integrated-field="" style={ { marginTop: 12 } }><span>Marketing template name (APPROVED)</span>
            <input placeholder="my_marketing_template" value={ templateName } onChange={ e => setTemplateName( e.target.value ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            <label data-public-integrated-field="" style={ { marginTop: 12 } }><span>Language code</span>
            <input placeholder="en or en_US" value={ language } onChange={ e => setLanguage( e.target.value ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            <label data-public-integrated-field="" style={ { marginTop: 12 } }><span>Body parameters (comma-separated, optional)</span>
            <input placeholder="John, 30%, WD-123" value={ paramsText } onChange={ e => setParamsText( e.target.value ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            <label style={ { ...label, marginTop: 12 } }>Fallback policy</label>
            <Select ariaLabel="Fallback policy" value={productPolicy} onChange={value=>setProductPolicy(value as 'CLOUD_API_FALLBACK' | 'STRICT')}
                options={[{value:'CLOUD_API_FALLBACK',label:'Cloud API fallback'},{value:'STRICT',label:'Strict — no Cloud API fallback'}]} />
            <label style={ { display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 } }>
                <Checkbox checked={ sharing } onChange={ e => setSharing( e.target.checked ) } /> Share message activity with Meta (optimizes delivery)
            </label>
            <div style={ { marginTop: 12 } }>
                <Button variant="primary" onClick={ send } loading={ sending } disabled={ !onboarded }>Send marketing message</Button>
            </div>
        </div>
    );
}

// ── Assigned Users ──
const PERMISSION_TASKS = [ 'MANAGE', 'DEVELOP', 'MANAGE_TEMPLATES', 'MANAGE_PHONE', 'VIEW_COST', 'MANAGE_EXTENSIONS', 'VIEW_PHONE_ASSETS', 'MANAGE_PHONE_ASSETS', 'VIEW_TEMPLATES', 'MESSAGING' ];
function AssignedUsersTab ( { wabaId, toast, confirm }: { wabaId: string; toast: any; confirm: any } ) {
    const [ business, setBusiness ] = useState( '' );
    const [ rows, setRows ] = useState<api.AssignedUser[]>( [] );
    const [ loading, setLoading ] = useState( false );
    const [ newUser, setNewUser ] = useState( '' );
    const [ tasks, setTasks ] = useState<string[]>( [ 'MESSAGING' ] );
    const load = async () => {
        if ( !business ) { toast.error( 'business ID required' ); return; }
        setLoading( true );
        try { const r = await api.listAssignedUsers( wabaId, business ); setRows( r.users ); } catch ( e: any ) { toast.error( e.message ); } finally { setLoading( false ); }
    };
    const add = async () => {
        if ( !newUser ) { toast.error( 'user ID required' ); return; }
        const r = await api.addAssignedUser( wabaId, newUser, tasks ); r.success ? ( toast.success( 'User added' ), setNewUser( '' ), load() ) : toast.error( r.error || 'Failed' );
    };
    const remove = async ( uid: string ) => {
        if ( !( await confirm( { title: 'Remove user', message: 'Revoke all access for this user?', danger: true, confirmText: 'Remove' } ) ) ) return;
        const r = await api.removeAssignedUser( wabaId, uid ); r.success ? ( toast.success( 'Removed' ), load() ) : toast.error( r.error || 'Failed' );
    };
    return (
        <div style={ card }>
            <h3>Assigned Users</h3>
            <div style={ { display: 'flex', gap: 8, marginBottom: 12 } }>
                <label data-public-integrated-field="" style={ { flex: 1 } }><span>Business ID</span><input data-public-ui="" data-public-neutral-placeholder="" placeholder="Business ID" value={ business } onChange={ e => setBusiness( e.target.value ) } /></label>
                <Button variant="secondary" onClick={ load } loading={ loading }>Load</Button>
            </div>
            { rows.map( u => (
                <div key={ u.id } style={ { display: 'flex', alignItems: 'center', gap: 12, borderTop: '1px solid var(--border-light)', padding: '8px 0' } }>
                    <div style={ { flex: 1 } }>{ u.name } <span style={ { color: 'var(--text-muted)' } }>· { u.id } · { u.user_type }</span></div>
                    <Button variant="danger" size="sm" onClick={ () => remove( u.id ) }>Remove</Button>
                </div>
            ) ) }
            <h4 style={ { marginTop: 16 } }>Add user</h4>
            <label data-public-integrated-field=""><span>Facebook user ID</span><input data-public-ui="" data-public-neutral-placeholder="" placeholder="Facebook user ID" value={ newUser } onChange={ e => setNewUser( e.target.value ) } /></label>
            <div style={ { display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' } }>
                { PERMISSION_TASKS.map( t => (
                    <Button variant="secondary" glyph={ false } key={ t } onClick={ () => setTasks( tasks.includes( t ) ? tasks.filter( x => x !== t ) : [ ...tasks, t ] ) } style={ {
                        padding: '2px 10px', borderRadius: 6, fontSize: 'var(--text-xs)', cursor: 'pointer',
                        border: `1px solid ${tasks.includes( t ) ? 'var(--accent)' : 'var(--border)'}`,
                        background: tasks.includes( t ) ? 'var(--accent-light, #eef2ff)' : 'var(--bg-secondary)',
                    } }>{ t }</Button>
                ) ) }
            </div>
            <Button variant="primary" onClick={ add }>Add User</Button>
        </div>
    );
}

// ── AI Pricing Policy ──
function AiPolicyTab ( { toast, confirm }: { toast: any; confirm: any } ) {
    const [ markets, setMarkets ] = useState<api.AiPolicyMarket[]>( [] );
    const [ meta, setMeta ] = useState( { activeCount: 0, analyticsPricingCategory: 'AI_BOT', webhookPricingCategory: 'general_purpose_ai' } );
    const [ loading, setLoading ] = useState( false );
    const [ form, setForm ] = useState<api.AiPolicyMarket>( { countryCode: '', country: '', effectiveDate: '', active: false, note: '' } );
    const load = useCallback( async () => {
        setLoading( true );
        try { const r = await api.listAiPolicyMarkets(); setMarkets( r.markets ); setMeta( { activeCount: r.activeCount, analyticsPricingCategory: r.analyticsPricingCategory, webhookPricingCategory: r.webhookPricingCategory } ); }
        catch ( e: any ) { toast.error( e.message ); } finally { setLoading( false ); }
    }, [ toast ] );
    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );
    const save = async () => {
        if ( !form.countryCode ) { toast.error( 'countryCode required' ); return; }
        const r = await api.upsertAiPolicyMarket( form ); r.success ? ( toast.success( 'Saved' ), setForm( { countryCode: '', country: '', effectiveDate: '', active: false, note: '' } ), load() ) : toast.error( r.error || 'Failed' );
    };
    const del = async ( cc: string ) => {
        if ( !( await confirm( { title: 'Delete market', message: `Remove ${cc}?`, danger: true, confirmText: 'Delete' } ) ) ) return;
        const r = await api.deleteAiPolicyMarket( cc ); r.success ? ( toast.success( 'Deleted' ), load() ) : toast.error( r.error || 'Failed' );
    };
    return (
        <div style={ card }>
            <h3>AI-Provider Pricing Policy</h3>
            <p style={ { fontSize: 'var(--text-sm)', color: 'var(--text-muted)' } }>
                Markets where non-template AI-Provider messages are billable. Analytics category <code>{ meta.analyticsPricingCategory }</code>,
                webhook category <code>{ meta.webhookPricingCategory }</code>. Active markets: <b>{ meta.activeCount }</b>. Rates are imported separately (CSV/PDF), not stored here.
            </p>
            { loading ? <Spinner /> : (
                <Table<any> ariaLabel="Markets" keyField="countryCode" data={ markets } columns={ [
                        { key: 'countryCode', header: 'Code', render: ( m: any ) => <span style={ { fontFamily: 'var(--font-mono)' } }>{ m.countryCode }</span> },
                        { key: 'country', header: 'Country' },
                        { key: 'effectiveDate', header: 'Effective' },
                        { key: 'active', header: 'Active', render: ( m: any ) => m.active ? '✅' : '—' },
                        { key: 'del', header: '', headerAriaLabel: 'Remove', render: ( m: any ) => <Button variant="ghost" size="sm" onClick={ () => del( m.countryCode ) }>✕</Button> },
                    ] } />
            ) }
            <h4>Add / update market</h4>
            <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 } }>
                <label data-public-integrated-field=""><span>countryCode</span><input placeholder="+55" value={ form.countryCode } onChange={ e => setForm( { ...form, countryCode: e.target.value } ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
                <label data-public-integrated-field=""><span>country</span><input value={ form.country } onChange={ e => setForm( { ...form, country: e.target.value } ) } data-public-ui="" /></label>
                <label data-public-integrated-field=""><span>effectiveDate</span><input placeholder="2026-03-11" value={ form.effectiveDate } onChange={ e => setForm( { ...form, effectiveDate: e.target.value } ) } data-public-ui="" data-public-neutral-placeholder="" /></label>
            </div>
            <label style={ { display: 'flex', gap: 8, alignItems: 'center', margin: '10px 0' } }>
                <Checkbox checked={ !!form.active } onChange={ e => setForm( { ...form, active: e.target.checked } ) } /> Active (billable)
            </label>
            <Button variant="primary" onClick={ save }>Save Market</Button>
        </div>
    );
}
