import DataLoading from '../../../components/ui/DataLoading';
import EmptyState from '../../../components/ui/EmptyState';
/**
 * Scheduled — unified view of all upcoming scheduled sends (cross-channel via the
 * scheduled-messages Lambda). List, filter by status, and cancel pending sends.
 */
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Layout from '../../../components/Layout';
import PageHeader from '../../../components/PageHeader';
import SEO from '../../../components/SEO';
import Select, { type SelectOption } from '../../../components/ui/Select';
import WorkspaceDataRegion from '../../ui/WorkspaceDataRegion';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import { colors } from '../../../lib/design-tokens';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const STATUS_COLOR: Record<string, { fg: string; bg: string }> = {
    pending: { fg: 'var(--status-pending-fg)', bg: 'var(--status-pending-bg)' },
    dispatching: { fg: 'var(--status-pending-fg)', bg: 'var(--status-pending-bg)' },
    dispatch_unknown: { fg: '#1f2937', bg: '#f5f5f5' },
    sent: { fg: '#1d4ed8', bg: '#eff6ff' },
    failed: { fg: '#1f2937', bg: '#f5f5f5' },
    cancelled: { fg: 'var(--text-muted)', bg: 'var(--bg-secondary)' },
};

const STATUS_FILTER_OPTIONS: SelectOption[] = [
    { value: 'all', label: 'All status' },
    { value: 'pending', label: 'Pending' },
    { value: 'dispatching', label: 'Sending' },
    { value: 'dispatch_unknown', label: 'Needs delivery review' },
    { value: 'sent', label: 'Sent' },
    { value: 'failed', label: 'Failed' },
    { value: 'cancelled', label: 'Cancelled' },
];

const fmt = ( iso: string ) => { const d = new Date( iso ); return isNaN( d.getTime() ) ? iso : d.toLocaleString( 'en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } ); };

const ScheduledPage: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ items, setItems ] = useState<api.ScheduledMessage[]>( [] );
    const [ loading, setLoading ] = useState( true );
    const [ loadError, setLoadError ] = useState( false );
    const [ statusFilter, setStatusFilter ] = useState( 'all' );
    const [ cancelling, setCancelling ] = useState<string | null>( null );

    const load = useCallback( async () => {
        setLoading( true );
        setLoadError( false );
        try { setItems( await api.listScheduledMessages( '' ) ); }
        catch { setLoadError( true ); toast.error( 'Failed to load scheduled messages' ); }
        finally { setLoading( false ); }
    }, [ toast ] );

    useEffect( () => { load(); }, [ load ] );

    const rows = useMemo( () => {
        const r = statusFilter === 'all' ? items : items.filter( i => ( i.status || '' ).toLowerCase() === statusFilter );
        return [ ...r ].sort( ( a, b ) => new Date( a.scheduledAt ).getTime() - new Date( b.scheduledAt ).getTime() );
    }, [ items, statusFilter ] );

    const cancel = useCallback( async ( id: string ) => {
        if ( cancelling ) return;
        setCancelling( id );
        try
        {
            const ok = await api.cancelScheduledMessage( id );
            if ( ok ) { toast.success( 'Cancelled' ); load(); } else toast.error( 'Cancel failed' );
        } catch { toast.error( 'Cancel failed' ); }
        finally { setCancelling( null ); }
    }, [ cancelling, toast, load ] );

    const content = (
        <>
            { feedback }
            <div className="sc-wrap">
                <PageHeader title="Scheduled" subtitle="Upcoming scheduled sends across channels" icon="message" />
                <div className="sc-toolbar">
                    { /* `.sc-filter` is not forwarded: it is a styled-jsx class, and styled-jsx
                         scopes by adding a hash to the elements IN THIS FILE's JSX - markup a
                         child component renders never receives it, so the class would be inert
                         on the wrapper and the box would be drawn twice if it were not. */ }
                    <Select ariaLabel="Status" value={ statusFilter }
                        onChange={ v => setStatusFilter( v ) }
                        options={ STATUS_FILTER_OPTIONS } style={ { width: 180 } } />
                    <button className="sc-refresh" data-wc-action="secondary" data-wc-action-size="sm" onClick={ load }>Refresh</button>
                </div>
                <div className="sc-table-wrap">
                    <WorkspaceDataRegion label="Scheduled messages">
                    <table className="sc-table">
                        <thead><tr><th scope="col">Scheduled for</th><th scope="col">Template</th><th scope="col">Contact</th><th scope="col">Status</th><th scope="col" aria-label="Actions"></th></tr></thead>
                        <tbody>
                            { loading ? <tr><td colSpan={ 5 } className="sc-empty"><DataLoading /></td></tr> :
                                rows.length === 0 ? <tr><td colSpan={ 5 } className="sc-empty"><EmptyState icon="message" title={ loadError ? 'Scheduled messages are unavailable' : 'No scheduled messages' } tone={ loadError ? 'error' : 'default' } compact /></td></tr> :
                                    rows.map( s => {
                                        const sc = STATUS_COLOR[ ( s.status || '' ).toLowerCase() ] || { fg: colors.textMuted, bg: colors.bgSecondary };
                                        const pending = ( s.status || '' ).toLowerCase() === 'pending';
                                        return (
                                            <tr key={ s.scheduledId }>
                                                <td className="sc-when">{ fmt( s.scheduledAt ) }</td>
                                                <td className="sc-tpl">{ s.templateName || '—' }</td>
                                                <td className="sc-contact">{ s.contactId || '—' }</td>
                                                <td><span className="sc-status" style={ { color: sc.fg, background: sc.bg } }>{ s.status === 'DISPATCH_UNKNOWN' ? 'Needs delivery review' : s.status === 'DISPATCHING' ? 'Sending' : s.status || '—' }</span>
                                                    { ( s.status === 'DISPATCH_UNKNOWN' || s.status === 'DISPATCHING' ) && <div>Verify delivery before scheduling again.</div> }</td>
                                                <td>{ pending ? <button className="sc-cancel" data-wc-action="quiet" data-wc-action-size="sm" disabled={ cancelling === s.scheduledId } onClick={ () => cancel( s.scheduledId ) }>{ cancelling === s.scheduledId ? '…' : 'Cancel' }</button> : '' }</td>
                                            </tr>
                                        );
                                    } ) }
                        </tbody>
                    </table>
                    </WorkspaceDataRegion>
                </div>
            </div>

            <style jsx>{ `
                .sc-wrap { padding: 20px; max-width: 1000px; margin: 0 auto; }
                .sc-toolbar { display: flex; flex-wrap: wrap; gap: 10px; margin: 12px 0; }
                .sc-filter { padding: 9px 12px; border: 1px solid ${colors.border}; border-radius: 10px; font-size: var(--text-sm); background: #fff; }
                .sc-refresh { padding: 9px 16px; border: 1px solid ${colors.border}; border-radius: 10px; background: #fff; font-size: var(--text-sm); cursor: pointer; }
                .sc-table-wrap { border: 1px solid ${colors.border}; border-radius: 16px; overflow: hidden; background: #fff; min-width: 0; max-width: 100%; }
                .sc-table { width: 100%; min-width: 560px; border-collapse: collapse; }
                .sc-table th { background: ${colors.bgSecondary}; padding: 10px 14px; text-align: left; font-size: var(--text-xs); font-weight: 700; color: ${colors.textMuted}; text-transform: uppercase; }
                .sc-table td { padding: 11px 14px; border-top: 1px solid ${colors.borderLight}; font-size: var(--text-sm); color: ${colors.text}; }
                .sc-when { white-space: nowrap; font-variant-numeric: tabular-nums; }
                .sc-tpl { font-weight: 600; overflow-wrap: anywhere; }
                .sc-contact { font-family: monospace; font-size: var(--text-xs); color: ${colors.textSecondary}; overflow-wrap: anywhere; }
                .sc-status { font-size: var(--text-xs); font-weight: 700; padding: 3px 9px; border-radius: 9999px; text-transform: capitalize; }
                .sc-cancel { padding: 5px 12px; border: 1px solid ${colors.danger}; color: ${colors.danger}; background: #fff; border-radius: 8px; font-size: var(--text-xs); cursor: pointer; }
                .sc-cancel:disabled { opacity: 0.5; cursor: not-allowed; }
                .sc-empty { text-align: center; padding: 40px; color: ${colors.textMuted}; }
            ` }</style>
        </>
    );

    if ( embedded ) return content;
    return (
        <Layout user={ user } onSignOut={ signOut }>
            <SEO title="Scheduled | WECARE.DIGITAL" description="Scheduled sends across channels" noindex={ true } />
            { content }
        </Layout>
    );
};

export default ScheduledPage;
