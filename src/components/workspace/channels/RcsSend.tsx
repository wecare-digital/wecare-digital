/**
 * RCS Send Page - Send RCS messages (text or template)
 */
import React, { useState, useEffect, useMemo } from 'react';
import Button from '../../../components/ui/Button';
import Select, { type SelectOption } from '../../../components/ui/Select';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import MaybeLayout from '../../../components/MaybeLayout';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

/* LAYOUT ONLY - what the inline `width: '100%'` carried; the box is the trigger's. */
const FULL_WIDTH: React.CSSProperties = { width: '100%' };

const RcsSendPageBody: React.FC<PageProps> = ( { embedded } ) => {
    const [ phone, setPhone ] = useState( '' );
    const [ messageType, setMessageType ] = useState<'text' | 'template'>( 'template' );
    const [ text, setText ] = useState( '' );
    const [ templateId, setTemplateId ] = useState( '' );
    const [ parameters, setParameters ] = useState( '' );
    const [ sending, setSending ] = useState( false );
    const [ result, setResult ] = useState<any>( null );
    const [ templates, setTemplates ] = useState<any[]>( [] );
    const [ templatesLoading, setTemplatesLoading ] = useState( true );
    const [ templatesError, setTemplatesError ] = useState( false );
    const { toast, feedback } = useInlineNotice();

    useEffect( () => {
        let active = true;
        api.listRcsTemplates()
            .then( t => { if ( active ) setTemplates( Array.isArray( t ) ? t : [] ); } )
            .catch( () => {
                if ( active ) { setTemplates( [] ); setTemplatesError( true ); }
            } )
            .finally( () => { if ( active ) setTemplatesLoading( false ); } );
        return () => { active = false; };
    }, [] );

    // Only allow confirmed live templates; test-template IDs are never send defaults.
    const templateOptions: SelectOption[] = useMemo(
        () => templates
            .filter( t => typeof t?.name === 'string' && t.name.trim() && !/^(test16|test17|wecare_test_create|wecare_v2_test)$/i.test( t.name ) )
            .map( t => ( {
                value: t.name,
                label: `${ t.name } — ${ t.textMessageContent?.substring( 0, 50 ) || '' }...`,
            } ) ),
        [ templates ]
    );

    const handleSend = async () => {
        if ( !phone ) { toast.error( 'Phone number required' ); return; }
        if ( messageType === 'text' && !text ) { toast.error( 'Message text required' ); return; }
        if ( messageType === 'template' && ( !templateId || !templateOptions.some( option => option.value === templateId ) ) ) {
            toast.error( 'Select a confirmed RCS template before sending' ); return;
        }
        setSending( true ); setResult( null );
        try
        {
            const payload: any = { phoneNumber: phone };
            if ( messageType === 'text' )
            {
                payload.text = text;
            } else
            {
                payload.templateId = templateId;
                payload.language = 'en';
                if ( parameters.trim() )
                {
                    try { payload.parameters = JSON.parse( parameters ); } catch { payload.parameters = {}; }
                } else { payload.parameters = {}; }
            }
            const data = await api.sendRcs( payload );
            setResult( data );
            if ( data?.success || data?.messageId )
            {
                toast.success( `RCS sent! ID: ${data.messageId}` );
            } else
            {
                toast.error( data?.error || 'Failed to send' );
            }
        } catch ( err: any ) { toast.error( err.message || 'Send failed' ); } finally { setSending( false ); }
    };

    return (
        <div style={ { padding: '16px', maxWidth: 600 } }>
            { feedback }
            <div style={ { background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: 12, marginBottom: 16, fontSize: 'var(--text-sm)' } }>
                <strong>RCS Channel</strong> — Project: c8114d03 | App: 01KQSB792X | Bot: WECARE.DIGITAL (Transactional)
            </div>

            <label style={ { marginBottom: 12 } } data-public-integrated-field="">
                <span style={ { display: 'block', fontWeight: 500, marginBottom: 4 } }>Phone Number *</span>
                <input type="tel" value={ phone } onChange={ e => setPhone( e.target.value ) } placeholder="+919903300044" style={ { width: '100%', padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 6 } } data-public-ui="" data-public-neutral-placeholder="" />
            </label>

            <div style={ { marginBottom: 12 } }>
                <label style={ { display: 'block', fontWeight: 500, marginBottom: 4 } }>Message Type</label>
                <div style={ { display: 'flex', gap: 8 } }>
                    <Button variant={ messageType === 'template' ? 'primary' : 'secondary' } size="sm" onClick={ () => setMessageType( 'template' ) }>Template</Button>
                    <Button variant={ messageType === 'text' ? 'primary' : 'secondary' } size="sm" onClick={ () => setMessageType( 'text' ) }>Text</Button>
                </div>
            </div>

            { messageType === 'template' ? (
                <>
                    <div style={ { marginBottom: 12 } }>
                        { /* The caption is an UNASSOCIATED <label> - no `for`, no wrapped control -
                             so it was never a name source and this control had no accessible name
                             at all. It stays, keeping its own type and spacing, and the control
                             takes `ariaLabel`. This chooses the template for an OUTBOUND RCS send,
                             which is why it is a write control and not a list filter. */ }
                        <label style={ { display: 'block', fontWeight: 500, marginBottom: 4 } }>Template</label>
                        <Select ariaLabel="Template" value={ templateId }
                            onChange={ v => setTemplateId( v ) }
                            options={ templateOptions } style={ FULL_WIDTH } />
                        { templatesLoading && <div role="status">Loading verified templates...</div> }
                        { !templatesLoading && ( templatesError || templateOptions.length === 0 ) && <div role="alert">No verified RCS templates available. Template sending is disabled.</div> }
                    </div>
                    <label style={ { marginBottom: 12 } } data-public-integrated-field="">
                        <span style={ { display: 'block', fontWeight: 500, marginBottom: 4 } }>Parameters (JSON, optional)</span>
                        <textarea data-public-code-field="" value={ parameters } onChange={ e => setParameters( e.target.value ) } placeholder='{"cust_name": "John"}' rows={ 2 } style={ { width: '100%', padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 6, fontFamily: 'monospace', fontSize: 'var(--text-xs)' } } data-public-ui="" data-public-neutral-placeholder="" />
                    </label>
                </>
            ) : (
                <div style={ { marginBottom: 12 } }>
                    <label data-public-integrated-field=""><span style={ { display: 'block', fontWeight: 500, marginBottom: 4 } }>Message Text *</span>
                    <textarea value={ text } onChange={ e => setText( e.target.value ) } placeholder="Enter RCS message..." rows={ 4 } style={ { width: '100%', padding: '8px 12px', border: '1px solid #d1d5db', borderRadius: 6 } } data-public-ui="" data-public-neutral-placeholder="" /></label>
                    <div style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 4 } }>{ text.length }/2500 characters</div>
                </div>
            ) }

            <Button variant="primary" onClick={ handleSend } loading={ sending } disabled={ sending || !phone || ( messageType === 'template' && ( !templateId || !templateOptions.some( option => option.value === templateId ) ) ) }>Send RCS</Button>

            { result && (
                <div style={ { marginTop: 16, padding: 12, background: result.success || result.messageId || result.message_id ? '#f0fdf4' : '#f5f5f5', border: `1px solid ${result.success || result.messageId || result.message_id ? '#bbf7d0' : '#d1d5db'}`, borderRadius: 8, fontSize: 'var(--text-xs)', fontFamily: 'monospace', whiteSpace: 'pre-wrap' } }>
                    { JSON.stringify( result, null, 2 ) }
                </div>
            ) }
        </div>
    );
};
/** Shell-only view of the props: not all six pages declare these. */
type AnyShellProps = { user?: unknown; signOut?: () => void };


/**
 * Standalone shell. This page renders no chrome of its own - it was written as an
 * embedded tab body - so as a live route it had no sidebar, no breadcrumb and no
 * back link, and the sidebar was the only way out. MaybeLayout renders children
 * bare when `embedded`, so every hub that embeds it is unaffected.
 */
const RcsSendPage: React.FC<PageProps> = ( props ) => (
  <MaybeLayout embedded={ props.embedded } user={ ( props as AnyShellProps ).user }
    onSignOut={ ( props as AnyShellProps ).signOut }>
    <RcsSendPageBody { ...props } />
  </MaybeLayout>
);

export default RcsSendPage;
