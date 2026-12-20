/**
 * CORS Manager (admin)
 * View and control the allowed origins (CORS) on the HTTP APIs without code changes.
 * Backed by waba-management (?action=cors-status / action=cors-apply).
 */
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React, { useState, useEffect, useCallback } from 'react';
import FieldFeedbackFrame from '../../ui/FieldFeedback';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import Button from '../../../components/ui/Button';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useActionStatus } from '../../../hooks/useActionStatus';
import * as api from '../../../api/client';
import Checkbox from '../../ui/Checkbox';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const CorsSettingsPage: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ loading, setLoading ] = useState( true );
    const [ saving, setSaving ] = useState( false );
    const applyStatus = useActionStatus();
    const [ status, setStatus ] = useState<api.CorsStatus | null>( null );
    const [ selected, setSelected ] = useState<string[]>( [] );
    const [ customInput, setCustomInput ] = useState( '' );
    const [ originError, setOriginError ] = useState( '' );

    const load = useCallback( async () => {
        setLoading( true );
        try
        {
            const s = await api.getCorsStatus();
            if ( s )
            {
                setStatus( s );
                const first = s.apis?.[ 0 ];
                const isAll = !!first?.allowAll;
                // Seed selection from the current allowlist (minus '*'), unioned with recommended.
                // A live '*' is replaced by the recommended list on the next save: the server no
                // longer accepts a wildcard.
                const current = ( first?.allowOrigins || [] ).filter( o => o !== '*' );
                const seed = Array.from( new Set( [ ...s.coreOrigins, ...current, ...( isAll ? s.recommendedOrigins : [] ) ] ) );
                setSelected( seed );
            }
        } catch ( err: any )
        {
            toast.error( 'Could not load CORS status. Reload to retry.' );
        } finally
        {
            setLoading( false );
        }
    }, [ toast ] );

    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );

    const toggleOrigin = ( o: string ) => {
        if ( status?.coreOrigins.includes( o ) ) return; // core is locked-in
        setSelected( prev => prev.includes( o ) ? prev.filter( x => x !== o ) : [ ...prev, o ] );
    };

    const addCustom = () => {
        const v = customInput.trim();
        if ( !v ) return;
        if ( !/^([a-z]+:\/\/|https?:\/\/)/i.test( v ) ) { setOriginError( 'Start with a scheme, e.g. https:// or capacitor://.' ); return; }
        if ( !selected.includes( v ) ) setSelected( prev => [ ...prev, v ] );
        setCustomInput( '' ); setOriginError( '' );
    };

    const apply = async () => {
        setSaving( true );
        try
        {
            // Success is reported on the Apply button itself; failures stay as readable notifications.
            await applyStatus.execute( async () => {
                const res = await api.applyCors( { origins: selected } );
                if ( !res?.success ) throw new Error( 'partial' );
            } );
            await load();
        } catch ( err: any )
        {
            if ( err?.message === 'partial' )
            {
                toast.error( 'Failed to apply CORS (partial or error) — check status below' );
                await load();
            } else
            {
                toast.error( 'Apply could not be confirmed. Reload to check status before retrying.' );
            }
        } finally
        {
            setSaving( false );
        }
    };
    // Union of recommended + any custom/current already selected, for the checklist.
    const allOrigins = Array.from( new Set( [ ...( status?.recommendedOrigins || [] ), ...selected ] ) );

    const body = (
        <div style={ { padding: 24, maxWidth: 860 } }>
            { feedback }
                <h2 style={ { margin: '0 0 6px', color: 'var(--accent)' } }>CORS Manager</h2>
                <p style={ { color: 'var(--text-muted)', fontSize: 'var(--text-md)', marginTop: 0 } }>
                    Control which website/app origins may call the APIs. Core origins (dashboard + native app) are always
                    kept so you can never lock yourself out. Every origin is listed exactly; allowing all origins (*) is not offered.
                </p>

                { loading ? (
                    <div style={ { padding: 40, textAlign: 'center', color: 'var(--text-muted)' } }>Loading…</div>
                ) : (
                    <>
                        {/* Current live status */ }
                        <div style={ { background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 10, padding: 14, marginBottom: 18 } }>
                            <div style={ { fontWeight: 600, fontSize: 'var(--text-sm)', marginBottom: 8, color: 'var(--accent)' } }>Live API status</div>
                            { status?.apis?.map( a => (
                                <div key={ a.apiId } style={ { fontSize: 'var(--text-xs)', color: '#374151', marginBottom: 4 } }>
                                    <strong>{ a.name || a.apiId }</strong>{ ' ' }
                                    { a.error ? <span style={ { color: '#1f2937' } }>error: { a.error }</span>
                                        : a.allowAll ? <span style={ { color: 'var(--warning)' } }>● allows ALL origins (*)</span>
                                            : <span style={ { color: '#166534' } }>● { ( a.allowOrigins || [] ).length } origins allowed</span> }
                                </div>
                            ) ) }
                        </div>

                        {/* Origin checklist */ }
                        <div>
                            <div style={ { fontWeight: 600, fontSize: 'var(--text-sm)', marginBottom: 8, color: 'var(--accent)' } }>Allowed origins</div>
                            { allOrigins.map( o => {
                                const core = status?.coreOrigins.includes( o );
                                const on = selected.includes( o );
                                return (
                                    <label key={ o } style={ { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', cursor: core ? 'default' : 'pointer' } }>
                                        <Checkbox checked={ on } disabled={ core } onChange={ () => toggleOrigin( o ) } />
                                        <span style={ { fontSize: 'var(--text-sm)', fontFamily: 'monospace', color: '#374151' } }>{ o }</span>
                                        { core && <span style={ { fontSize: 'var(--text-xs)', background: 'var(--public-action-secondary-fill)', color: 'var(--text)', padding: '1px 6px', borderRadius: 8 } }>core</span> }
                                    </label>
                                );
                            } ) }

                            <div style={ { display: 'flex', gap: 8, marginTop: 12 } }>
                                <div style={ { flex: 1, minWidth: 0 } }><FieldFeedbackFrame state={ originError ? 'invalid' : undefined } message={ originError || undefined } id="cors-origin-error">
                                    <div data-public-integrated-field=""><label htmlFor="cors-origin">Custom origin</label><input
                                        id="cors-origin" type="text" value={ customInput } aria-invalid={ !!originError || undefined } aria-describedby={ originError ? 'cors-origin-error' : undefined }
                                        onChange={ e => { setCustomInput( e.target.value ); setOriginError( '' ); } }
                                        onKeyDown={ e => { if ( e.key === 'Enter' ) addCustom(); } }
                                        data-public-ui=""
                                    /></div>
                                </FieldFeedbackFrame></div>
                                <Button variant="secondary" size="sm" onClick={ addCustom }>Add</Button>
                            </div>
                        </div>

                        <div style={ { marginTop: 20, display: 'flex', gap: 10, alignItems: 'center' } }>
                            <Button variant="primary" size="md" onClick={ apply } loading={ saving } status={ applyStatus.status }>Apply to APIs</Button>
                            <Button variant="ghost" size="md" onClick={ load } disabled={ saving }>Reload</Button>
                        </div>
                    </>
                ) }
            </div>
    );

    if ( embedded ) return body;
    return (
        <Layout user={ user } onSignOut={ signOut }>
            <SEO title="CORS Manager" description="Manage allowed origins for the WECARE.DIGITAL APIs" />
            { body }
        </Layout>
    );
};

export default CorsSettingsPage;
