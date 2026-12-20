/**
 * Cost Controls (Part 5/6) — shows cost-control feature flags and their effective
 * state, with cost-risk guidance. Read-only view of /wa-business/cost-flags.
 */
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import Table from '../../../components/ui/Table';
import { FeatureFlagBadge, RiskBadge, CostWarningBanner, LastSyncIndicator, RawJsonDrawer } from '../../../components/wa';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const REQUIRED_SERVICES = [
    'Lambda (Python)', 'DynamoDB (PAY_PER_REQUEST)', 'Cognito', 'S3 (wecare-digital-get)',
    'SQS / DLQ', 'CloudWatch Logs (3-month retention)', 'Critical CloudWatch alarms',
];

const CostControls: React.FC<PageProps> = ( { signOut, user, embedded = false } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ data, setData ] = useState<api.CostFlagsResponse | null>( null );
    const [ loading, setLoading ] = useState( true );
    const [ syncedAt, setSyncedAt ] = useState<number>( 0 );

    const load = useCallback( async () => {
        setLoading( true );
        try
        {
            const res = await api.getCostFlags();
            setData( res );
            setSyncedAt( Math.floor( Date.now() / 1000 ) );
        } catch ( e: any )
        {
            toast.error( e?.message || 'Failed to load cost flags' );
        } finally { setLoading( false ); }
    }, [ toast ] );

    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );

    const flags = data?.flags || {};
    const meta = data?.meta || {};
    const enabledCount = Object.values( flags ).filter( value => value === true ).length;

    const content = (
        <div style={ { maxWidth: 860, margin: '0 auto', padding: 16 } }>
            { feedback }
            <SEO title="Cost Controls" description="WhatsApp platform AWS cost controls and feature flags." noindex />
            <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 } }>
                <h1 style={ { fontSize: 22, fontWeight: 700 } }>Cost Controls</h1>
                <LastSyncIndicator at={ syncedAt } onSync={ load } syncing={ loading } />
            </div>
            <p style={ { color: '#777', fontSize: 'var(--text-sm)', marginBottom: 16 } }>
                Optional paid AWS services are <strong>off by default</strong> and gated behind feature flags.
                Enable a flag only for a defined need; disable after. See docs/AWS_COST_CONTROL.md.
            </p>

            <CostWarningBanner resource="Optional AWS services" risk="medium">
                { enabledCount === 0
                    ? 'All optional paid services are OFF — lowest cost posture. Nothing extra needs enabling for current features.'
                    : `${enabledCount} optional paid service(s) currently ENABLED — verify they are still needed.` }
            </CostWarningBanner>

            <div style={ { background: '#fff', border: '1px solid #e5e5e5', borderRadius: 8, padding: 16, marginBottom: 16 } }>
                <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Always-on (required) services</h3>
                <div style={ { display: 'flex', flexWrap: 'wrap', gap: 8 } }>
                    { REQUIRED_SERVICES.map( s => (
                        <span key={ s } style={ { fontSize: 'var(--text-xs)', background: '#e6f4ea', color: '#1a7a3a', padding: '3px 10px', borderRadius: 999, fontWeight: 600 } }>✓ { s }</span>
                    ) ) }
                </div>
            </div>

            <div style={ { background: '#fff', border: '1px solid #e5e5e5', borderRadius: 8, padding: 16 } }>
                <h3 style={ { marginTop: 0, fontSize: 'var(--text-md)' } }>Optional paid services (feature-flagged)</h3>
                { loading && !data ? <div style={ { color: '#888' } }>Loading…</div> : (
                    <Table<any> ariaLabel="Cost control flags" keyField="name" data={ Object.keys( flags ).map( name => ( { name } ) ) } columns={ [
                        { key: 'name', header: 'Flag', render: ( { name }: any ) => <span style={ { fontFamily: 'monospace', fontSize: 'var(--text-xs)' } }>{ name }</span> },
                        { key: 'service', header: 'Service', render: ( { name }: any ) => meta[ name ]?.service || '—' },
                        { key: 'risk', header: 'Cost risk', render: ( { name }: any ) => <RiskBadge level={ meta[ name ]?.risk } /> },
                        { key: 'state', header: 'State', render: ( { name }: any ) => <FeatureFlagBadge name={ name.replace( 'ENABLE_', '' ) } enabled={ typeof flags[ name ] === 'boolean' ? flags[ name ] : undefined } /> },
                    ] } />
                ) }
                <p style={ { fontSize: 'var(--text-xs)', color: '#888', marginTop: 12 } }>
                    To enable a flag: set its env var (e.g. <code>ENABLE_CLOUDFRONT=true</code>) in the Amplify backend, or the
                    <code> cost_flags</code> SystemConfig record, then redeploy. There is no WAF flag: AWS WAF was removed from
                    this account on 2026-09-28 as a cost decision, so endpoints are protected by HMAC signature verification
                    and Lambda-side rate limiting only.
                </p>
                <RawJsonDrawer data={ data } label="Raw flags response" />
            </div>
        </div>
    );

    if ( embedded ) return content;
    return <Layout user={ user } onSignOut={ signOut }>{ content }</Layout>;
};

export default CostControls;
