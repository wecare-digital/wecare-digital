/**
 * WhatsApp Send Test Console (Part 4 E + tools)
 * Exercises the live /wa-business/messages/send/* routes plus the
 * TTL rules/validate and template validation endpoints.
 */
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import { WHATSAPP_PHONES } from '../../../config/constants';
import Select, { type SelectOption } from '../../../components/ui/Select';
import Button from '../../../components/ui/Button';
import Tabs from '../../../components/ui/Tabs';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const PHONES = [
    { key: 'primary', ...WHATSAPP_PHONES.primary },
    { key: 'secondary', ...WHATSAPP_PHONES.secondary },
];

/** The index is the state, so the option value is the index as a string. */
const PHONE_OPTIONS: SelectOption[] = PHONES.map( ( p, i ) => ( {
    value: String( i ),
    label: `${ p.name } — ${ p.display }`,
} ) );
const MEDIA_TYPE_OPTIONS: SelectOption[] = [ 'image', 'video', 'document', 'audio', 'sticker' ]
    .map( t => ( { value: t, label: t } ) );
const TTL_CATEGORY_OPTIONS: SelectOption[] = [ 'AUTHENTICATION', 'UTILITY', 'MARKETING' ]
    .map( c => ( { value: c, label: c } ) );
const RESUME_TARGET_OPTIONS: SelectOption[] = [
    { value: 'handle', label: 'header handle (for template headers)' },
    { value: 'media', label: 'media id (for sending)' },
];

type SendTab = 'text' | 'template' | 'media' | 'tools' | 'mediamgmt' | 'flowadmin';

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e5e5e5', borderRadius: 8, padding: 16, marginBottom: 16 };
const input: React.CSSProperties = { width: '100%', padding: '8px 10px', border: '1px solid #d0d0d0', borderRadius: 6, marginTop: 4, marginBottom: 10, fontSize: 'var(--text-md)' };
const label: React.CSSProperties = { fontSize: 'var(--text-xs)', fontWeight: 600, color: '#444' };
/** Layout only: the two margins the shared `input` object carried. */
const selectLayout: React.CSSProperties = { marginTop: 4, marginBottom: 10 };

const SendTestConsole: React.FC<PageProps> = ( { signOut, user, embedded = false } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ phoneIdx, setPhoneIdx ] = useState( 0 );
    const [ to, setTo ] = useState( '' );
    const [ tab, setTab ] = useState<SendTab>( 'text' );
    const [ busy, setBusy ] = useState( false );

    const phone = PHONES[ phoneIdx ];

    // text
    const [ text, setText ] = useState( '' );
    // template
    const [ tplName, setTplName ] = useState( '' );
    const [ tplLang, setTplLang ] = useState( 'en' );
    // media
    const [ mediaType, setMediaType ] = useState<'image' | 'video' | 'document' | 'audio' | 'sticker'>( 'image' );
    const [ mediaUrl, setMediaUrl ] = useState( '' );
    const [ caption, setCaption ] = useState( '' );
    // tools
    const [ ttlRules, setTtlRules ] = useState<api.TtlRules | null>( null );
    const [ ttlCategory, setTtlCategory ] = useState( 'UTILITY' );
    const [ ttlSeconds, setTtlSeconds ] = useState( 43200 );
    const [ ttlResult, setTtlResult ] = useState<api.TtlValidationResult | null>( null );
    const [ validateJson, setValidateJson ] = useState( '' );
    const [ validateResult, setValidateResult ] = useState<api.TemplateValidationResult | null>( null );

    // media management
    const [ mmFile, setMmFile ] = useState<File | null>( null );
    const [ mmUploadedId, setMmUploadedId ] = useState( '' );
    const [ mmLookupId, setMmLookupId ] = useState( '' );
    const [ mmInfo, setMmInfo ] = useState<api.WaMediaInfo | null>( null );
    const [ mmResumeTarget, setMmResumeTarget ] = useState<'handle' | 'media'>( 'handle' );
    const [ mmProgress, setMmProgress ] = useState( '' );

    // flow admin
    const [ faFlowId, setFaFlowId ] = useState( '' );
    const [ faFlowJson, setFaFlowJson ] = useState( '' );
    const [ faAssetResult, setFaAssetResult ] = useState<any>( null );
    const [ faSourceWaba, setFaSourceWaba ] = useState( WHATSAPP_PHONES.secondary.wabaId );
    const [ faDestWaba, setFaDestWaba ] = useState( WHATSAPP_PHONES.primary.wabaId );
    const [ faMigrateResult, setFaMigrateResult ] = useState<any>( null );
    const [ faSyncWaba, setFaSyncWaba ] = useState( WHATSAPP_PHONES.primary.wabaId );
    const [ faSyncResult, setFaSyncResult ] = useState<any>( null );

    const loadTools = useCallback( async () => {
        try
        {
            const rules = await api.getTemplateTtlRules();
            setTtlRules( rules );
        } catch ( e: any )
        {
            toast.error( e?.message || 'Failed to load tools' );
        }
    }, [ toast ] );

    useEffect( () => scheduleRequest( () => { if ( tab === 'tools' ) loadTools(); } ), [ tab, loadTools ] );

    const requireTo = (): boolean => {
        if ( !to.trim() ) { toast.error( 'Recipient (to) is required, e.g. 919900000000' ); return false; }
        return true;
    };

    const report = ( r: { success?: boolean; messageId?: string; error?: string } ) => {
        if ( r?.success && r.messageId ) toast.success( `Sent — ${r.messageId}` );
        else if ( r?.success ) toast.success( 'Sent' );
        else toast.error( r?.error || 'Send failed' );
    };

    const doSend = async ( fn: () => Promise<any> ) => {
        setBusy( true );
        try { report( await fn() ); }
        catch ( e: any ) { toast.error( e?.message || 'Request failed' ); }
        finally { setBusy( false ); }
    };

    const sendText = () => requireTo() && doSend( () => api.sendTestText( to, text, { phoneId: phone.metaPhoneId } ) );
    const sendTpl = () => requireTo() && doSend( () => api.sendTestTemplate( to, tplName, { language: tplLang, phoneId: phone.metaPhoneId } ) );
    const sendMedia = () => requireTo() && doSend( () => api.sendTestMedia( to, mediaType, { mediaUrl, caption, phoneId: phone.metaPhoneId } ) );

    const runValidateTtl = async () => {
        try { setTtlResult( await api.validateTemplateTtl( ttlCategory, Number( ttlSeconds ) ) ); }
        catch ( e: any ) { toast.error( e?.message || 'Validation failed' ); }
    };

    const runValidateTemplate = async () => {
        let def: any;
        try { def = JSON.parse( validateJson ); }
        catch { toast.error( 'Invalid JSON' ); return; }
        try { setValidateResult( await api.validateTemplateDefinition( def ) ); }
        catch ( e: any ) { toast.error( e?.message || 'Validation failed' ); }
    };

    // ── media management helpers ──
    const fileToBase64 = ( file: File ): Promise<string> => new Promise( ( resolve, reject ) => {
        const r = new FileReader();
        r.onload = () => resolve( ( ( r.result as string ) || '' ).split( ',' )[ 1 ] || '' );
        r.onerror = reject;
        r.readAsDataURL( file );
    } );

    const uploadMedia = async () => {
        if ( !mmFile ) { toast.error( 'Pick a file first' ); return; }
        setBusy( true );
        try
        {
            const b64 = await fileToBase64( mmFile );
            const r = await api.uploadWaMedia( { phoneId: phone.metaPhoneId, fileData: b64, contentType: mmFile.type, filename: mmFile.name } );
            if ( r.mediaId ) { setMmUploadedId( r.mediaId ); setMmLookupId( r.mediaId ); toast.success( `Uploaded — ${r.mediaId}` ); }
            else toast.error( r.error || 'Upload failed' );
        } catch ( e: any ) { toast.error( e?.message || 'Upload failed' ); }
        finally { setBusy( false ); }
    };

    const lookupMedia = async () => {
        if ( !mmLookupId.trim() ) { toast.error( 'Media ID required' ); return; }
        try { setMmInfo( await api.getWaMedia( mmLookupId.trim(), { phoneId: phone.metaPhoneId } ) ); }
        catch ( e: any ) { toast.error( e?.message || 'Lookup failed' ); }
    };

    const removeMedia = async () => {
        if ( !mmLookupId.trim() ) { toast.error( 'Media ID required' ); return; }
        const ok = await api.deleteWaMedia( mmLookupId.trim(), phone.metaPhoneId );
        if ( ok ) { toast.success( 'Deleted' ); setMmInfo( null ); } else toast.error( 'Delete failed' );
    };

    const resumableUpload = async () => {
        if ( !mmFile ) { toast.error( 'Pick a file first' ); return; }
        setBusy( true );
        setMmProgress( 'Starting session…' );
        try
        {
            const s = await api.startResumableMediaSession( mmFile.name, mmFile.type, mmFile.size );
            if ( !s.sessionId ) { toast.error( s.error || 'Session failed' ); return; }
            const buf = new Uint8Array( await mmFile.arrayBuffer() );
            const CHUNK = 256 * 1024;
            for ( let off = 0; off < buf.length; off += CHUNK )
            {
                const slice = buf.subarray( off, Math.min( off + CHUNK, buf.length ) );
                let bin = '';
                for ( let i = 0; i < slice.length; i++ ) bin += String.fromCharCode( slice[ i ] );
                const res = await api.uploadResumableChunk( s.sessionId, btoa( bin ) );
                setMmProgress( `Uploaded ${res.received || 0}/${mmFile.size} bytes` );
                if ( res.error ) { toast.error( res.error ); return; }
            }
            const fin = await api.finishResumableMedia( s.sessionId, { target: mmResumeTarget, phoneId: phone.metaPhoneId } );
            if ( fin.headerHandle ) { setMmProgress( `Done — header handle: ${fin.headerHandle.slice( 0, 24 )}…` ); toast.success( 'Resumable upload complete (handle)' ); }
            else if ( fin.mediaId ) { setMmProgress( `Done — mediaId: ${fin.mediaId}` ); setMmUploadedId( fin.mediaId ); toast.success( 'Resumable upload complete (media)' ); }
            else { toast.error( fin.error || 'Finish failed' ); }
        } catch ( e: any ) { toast.error( e?.message || 'Resumable upload failed' ); }
        finally { setBusy( false ); }
    };

    // ── flow admin helpers ──
    const submitFlowAsset = async () => {
        if ( !faFlowId.trim() ) { toast.error( 'Flow ID required' ); return; }
        let parsed: any;
        try { parsed = JSON.parse( faFlowJson ); } catch { toast.error( 'Flow JSON is invalid' ); return; }
        setFaAssetResult( null );
        setBusy( true );
        try { setFaAssetResult( await api.uploadFlowAsset( faFlowId.trim(), parsed, { wabaId: phone.wabaId } ) ); }
        catch ( e: any ) { setFaAssetResult( { success: false, error: e?.message || 'Asset upload failed' } ); }
        finally { setBusy( false ); }
    };

    const runMigrate = async () => {
        setBusy( true );
        try { setFaMigrateResult( await api.migrateFlows( faSourceWaba, faDestWaba ) ); }
        catch ( e: any ) { toast.error( e?.message || 'Migrate failed' ); }
        finally { setBusy( false ); }
    };

    const runSync = async () => {
        setBusy( true );
        try
        {
            const r = await api.syncFlows( faSyncWaba );
            setFaSyncResult( r );
            if ( r.success ) toast.success( `Synced ${r.synced}/${r.total} flows` );
            else toast.error( ( r.error && ( r.error.message || JSON.stringify( r.error ) ) ) || 'Sync failed' );
        } catch ( e: any ) { toast.error( e?.message || 'Sync failed' ); }
        finally { setBusy( false ); }
    };

    const content = (
        <div style={ { maxWidth: 820, margin: '0 auto', padding: 16 } }>
            { feedback }
            <SEO title="WhatsApp Send Test Console" description="Send live WhatsApp test messages and validate templates/TTL." noindex />
            <h1 style={ { fontSize: 22, fontWeight: 700, marginBottom: 4 } }>Send Test Console</h1>
            <p style={ { color: '#777', fontSize: 'var(--text-sm)', marginBottom: 16 } }>Send live test messages and validate templates/TTL against the deployed WhatsApp Business API.</p>

            <div style={ card }>
                <div style={ { display: 'flex', gap: 16, flexWrap: 'wrap' } }>
                    <div style={ { flex: 1, minWidth: 220 } }>
                        <Select label="From (phone)" ariaLabel="From (phone)" value={ String( phoneIdx ) }
                            onChange={ v => setPhoneIdx( Number( v ) ) }
                            options={ PHONE_OPTIONS } style={ selectLayout } />
                    </div>
                    <div style={ { flex: 1, minWidth: 220 } }>
                        <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>To (E.164, no +)</span>
                        <input data-public-ui="" data-public-neutral-placeholder="" value={ to } onChange={ e => setTo( e.target.value ) } placeholder="919900000000" /></label>
                    </div>
                </div>
            </div>

            <div style={ { marginBottom: 16 } }>
                <Tabs
                    items={ ( [ 'text', 'template', 'media', 'tools', 'mediamgmt', 'flowadmin' ] as SendTab[] ).map( t => ( { id: t, label: t === 'mediamgmt' ? 'Media Mgmt' : t === 'flowadmin' ? 'Flow Admin' : t[ 0 ].toUpperCase() + t.slice( 1 ) } ) ) }
                    activeTab={ tab }
                    onChange={ id => setTab( id as SendTab ) }
                />
            </div>

            { tab === 'text' && (
                <div style={ card }>
                    <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Message text</span>
                    <textarea data-public-ui="" data-public-neutral-placeholder="" rows={ 4 } value={ text } onChange={ e => setText( e.target.value ) } placeholder="Hello from WECARE.DIGITAL" /></label>
                    <Button variant="primary" disabled={ busy } onClick={ sendText }>Send text</Button>
                </div>
            ) }

            { tab === 'template' && (
                <div style={ card }>
                    <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Template name</span>
                    <input data-public-ui="" data-public-neutral-placeholder="" value={ tplName } onChange={ e => setTplName( e.target.value ) } placeholder="order_confirmation" /></label>
                    <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Language code</span>
                    <input data-public-ui="" data-public-neutral-placeholder="" value={ tplLang } onChange={ e => setTplLang( e.target.value ) } placeholder="en" /></label>
                    <Button variant="primary" disabled={ busy } onClick={ sendTpl }>Send template</Button>
                </div>
            ) }

            { tab === 'media' && (
                <div style={ card }>
                    <Select label="Media type" ariaLabel="Media type" value={ mediaType }
                        onChange={ v => setMediaType( v as any ) }
                        options={ MEDIA_TYPE_OPTIONS } style={ selectLayout } />
                    <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Media URL (public)</span>
                    <input data-public-ui="" data-public-neutral-placeholder="" value={ mediaUrl } onChange={ e => setMediaUrl( e.target.value ) } placeholder="https://wecare.digital/get/o/stream/media/..." /></label>
                    <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Caption (image/video/document)</span>
                    <input data-public-ui="" value={ caption } onChange={ e => setCaption( e.target.value ) } /></label>
                    <Button variant="primary" disabled={ busy } onClick={ sendMedia }>Send media</Button>
                </div>
            ) }

            { tab === 'tools' && (
                <>
                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Template TTL</h3>
                        { ttlRules && (
                            <div style={ { fontSize: 'var(--text-xs)', color: '#666', marginBottom: 8 } }>
                                { Object.entries( ttlRules.categories ).map( ( [ c, r ] ) => <div key={ c }>{ r.description }</div> ) }
                            </div>
                        ) }
                        <div style={ { display: 'flex', gap: 12 } }>
                            <div style={ { flex: 1 } }>
                                <Select label="Category" ariaLabel="Category" value={ ttlCategory }
                                    onChange={ v => setTtlCategory( v ) }
                                    options={ TTL_CATEGORY_OPTIONS } style={ selectLayout } />
                            </div>
                            <div style={ { flex: 1 } }>
                                <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>TTL seconds (-1 = 30 days)</span>
                                <input data-public-ui="" type="number" value={ ttlSeconds } onChange={ e => setTtlSeconds( Number( e.target.value ) ) } /></label>
                            </div>
                        </div>
                        <Button variant="primary" onClick={ runValidateTtl }>Validate TTL</Button>
                        { ttlResult && (
                            <div style={ { marginTop: 10, fontSize: 'var(--text-sm)', color: ttlResult.ok ? 'var(--accent)' : '#374151' } }>
                                { ttlResult.ok ? `Valid — ${ttlResult.human}` : ttlResult.error }
                                { ttlResult.warnings?.map( ( w, i ) => <div key={ i } style={ { color: '#a60' } }>{ w }</div> ) }
                            </div>
                        ) }
                    </div>

                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Template validation</h3>

                        <textarea data-public-ui="" data-public-neutral-placeholder="" aria-label="Template JSON to validate" value={ validateJson } onChange={ e => setValidateJson( e.target.value ) } placeholder='{"name":"order_ok","language":"en","category":"UTILITY","components":[...]}' />
                        <Button variant="primary" onClick={ runValidateTemplate }>Validate template</Button>
                        { validateResult && (
                            <div style={ { marginTop: 10, fontSize: 'var(--text-sm)' } }>
                                <div style={ { color: validateResult.ok ? 'var(--accent)' : '#374151', fontWeight: 600 } }>{ validateResult.ok ? 'Valid' : 'Invalid' }</div>
                                { validateResult.errors?.map( ( e, i ) => <div key={ i } style={ { color: '#374151' } }>• { e }</div> ) }
                                { validateResult.warnings?.map( ( w, i ) => <div key={ i } style={ { color: '#a60' } }>⚠ { w }</div> ) }
                            </div>
                        ) }
                    </div>
                </>
            ) }

            { tab === 'mediamgmt' && (
                <>
                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Upload media (single request)</h3>
                        <input aria-label="Media file to upload" type="file" onChange={ e => setMmFile( e.target.files?.[ 0 ] || null ) } />
                        <Button variant="primary" disabled={ busy } onClick={ uploadMedia }>Upload</Button>
                        { mmUploadedId && <div style={ { marginTop: 8, fontSize: 'var(--text-xs)', color: 'var(--accent)' } }>Media ID: { mmUploadedId }</div> }
                    </div>

                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Resumable upload (chunked)</h3>
                        <p style={ { fontSize: 'var(--text-xs)', color: '#777', marginTop: 0 } }>Uses the same file picked above. Sends 256KB chunks then finishes.</p>
                        <Select label="Finish as" ariaLabel="Finish as" value={ mmResumeTarget }
                            onChange={ v => setMmResumeTarget( v as any ) }
                            options={ RESUME_TARGET_OPTIONS } style={ selectLayout } />
                        <Button variant="primary" disabled={ busy } onClick={ resumableUpload }>Start resumable upload</Button>
                        { mmProgress && <div style={ { marginTop: 8, fontSize: 'var(--text-xs)', color: '#444' } }>{ mmProgress }</div> }
                    </div>

                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Lookup / delete media</h3>
                        <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Media ID</span>
                        <input data-public-ui="" data-public-neutral-placeholder="" value={ mmLookupId } onChange={ e => setMmLookupId( e.target.value ) } placeholder="media id" /></label>
                        <div style={ { display: 'flex', gap: 8 } }>
                            <Button variant="primary" onClick={ lookupMedia }>Get info</Button>
                            <Button variant="danger" onClick={ removeMedia }>Delete</Button>
                        </div>
                        { mmInfo && (
                            <div style={ { marginTop: 10, fontSize: 'var(--text-xs)', color: '#444' } }>
                                <div>MIME: { mmInfo.mimeType } · { mmInfo.fileSize } bytes</div>
                                <div>URL (masked): { mmInfo.url }</div>
                                <div>Expires in: { mmInfo.urlExpiresInSeconds }s</div>
                                { mmInfo.downloadUrl && <div><a href={ mmInfo.downloadUrl } target="_blank" rel="noreferrer">Download (S3, 1h)</a></div> }
                            </div>
                        ) }
                    </div>
                </>
            ) }

            { tab === 'flowadmin' && (
                <>
                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Upload flow asset (FLOW_JSON)</h3>
                        <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Flow ID</span>
                        <input data-public-ui="" data-public-neutral-placeholder="" value={ faFlowId } onChange={ e => { setFaFlowId( e.target.value ); setFaAssetResult( null ); } } placeholder="Meta flow id" /></label>
                        <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Flow JSON</span>
                        <textarea data-public-ui="" data-public-neutral-placeholder="" value={ faFlowJson } onChange={ e => { setFaFlowJson( e.target.value ); setFaAssetResult( null ); } } placeholder='{"version":"7.0","screens":[...]}' /></label>
                        <Button variant="primary" disabled={ busy } onClick={ submitFlowAsset }>Upload asset</Button>
                        { faAssetResult && (
                            <div style={ { marginTop: 10, fontSize: 'var(--text-sm)' } }>
                                <div style={ { color: faAssetResult.success === true && faAssetResult.flowId === faFlowId.trim() && !faAssetResult.hasErrors ? 'var(--accent)' : '#374151', fontWeight: 600 } }>{ faAssetResult.hasErrors ? 'Validation errors' : faAssetResult.success === true && faAssetResult.flowId === faFlowId.trim() ? 'Uploaded' : 'Upload not confirmed' }</div>
                                { faAssetResult.error && <div role="alert">{ String( faAssetResult.error ) }</div> }
                                { ( faAssetResult.validationErrors || [] ).map( ( v: any, i: number ) => <div key={ i } style={ { color: '#374151' } }>• { typeof v === 'string' ? v : JSON.stringify( v ) }</div> ) }
                            </div>
                        ) }
                    </div>

                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Migrate flows between WABAs</h3>
                        <div style={ { display: 'flex', gap: 12 } }>
                            <div style={ { flex: 1 } }>
                                <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Source WABA ID</span>
                                <input data-public-ui="" value={ faSourceWaba } onChange={ e => setFaSourceWaba( e.target.value ) } /></label>
                            </div>
                            <div style={ { flex: 1 } }>
                                <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>Dest WABA ID</span>
                                <input data-public-ui="" value={ faDestWaba } onChange={ e => setFaDestWaba( e.target.value ) } /></label>
                            </div>
                        </div>
                        <Button variant="primary" disabled={ busy } onClick={ runMigrate }>Migrate</Button>
                        { faMigrateResult && (
                            <div style={ { marginTop: 10, fontSize: 'var(--text-sm)', color: '#444' } }>
                                Migrated: { ( faMigrateResult.migratedFlows || [] ).length } · Failed: { ( faMigrateResult.failedFlows || [] ).length }
                            </div>
                        ) }
                    </div>

                    <div style={ card }>
                        <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Sync flows into registry</h3>
                        <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span>WABA ID</span>
                        <input data-public-ui="" value={ faSyncWaba } onChange={ e => setFaSyncWaba( e.target.value ) } /></label>
                        <Button variant="primary" disabled={ busy } onClick={ runSync }>Sync from Meta</Button>
                        { faSyncResult && faSyncResult.success && (
                            <div style={ { marginTop: 10, fontSize: 'var(--text-sm)', color: 'var(--accent)' } }>Synced { faSyncResult.synced }/{ faSyncResult.total } flows</div>
                        ) }
                    </div>
                </>
            ) }
        </div>
    );

    if ( embedded ) return content;
    return <Layout user={ user } onSignOut={ signOut }>{ content }</Layout>;
};

export default SendTestConsole;
