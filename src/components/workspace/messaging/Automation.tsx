import { scheduleRequest } from '../../../lib/scheduleRequest';
import DataLoading from '../../../components/ui/DataLoading';
import EmptyState from '../../../components/ui/EmptyState';
/**
 * Automation — cross-channel auto-reply rules.
 * Create rules: when an inbound message matches a trigger (keyword/any) on a channel,
 * auto-reply with text. Evaluated by inbound handlers via lambda_utils/automation.py.
 */
import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../../../components/Layout';
import PageHeader from '../../../components/PageHeader';
import Spinner from '../../../components/ui/Spinner';
import SEO from '../../../components/SEO';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import { colors } from '../../../lib/design-tokens';
import Select, { type SelectOption } from '../../../components/ui/Select';
import Button from '../../ui/Button';
import Switch from '../../ui/Switch';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const BLANK: Partial<api.AutomationRule> = { name: '', enabled: true, channel: 'any', triggerType: 'keyword', triggerValue: '', actionType: 'reply', actionValue: '', priority: 100 };

/* The two draft choosers' rows, hoisted. Same order, same values, same visible text. */
const CHANNEL_OPTIONS: SelectOption[] = [
    { value: 'any', label: 'Any channel' },
    { value: 'whatsapp', label: 'WhatsApp' },
    { value: 'sms', label: 'SMS' },
    { value: 'rcs', label: 'RCS' },
    { value: 'email', label: 'Email' },
];
const TRIGGER_TYPE_OPTIONS: SelectOption[] = [
    { value: 'keyword', label: 'When message contains…' },
    { value: 'any', label: 'On any message' },
];

const AutomationPage: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ rules, setRules ] = useState<api.AutomationRule[]>( [] );
    const [ loading, setLoading ] = useState( true );
    const [ draft, setDraft ] = useState<Partial<api.AutomationRule>>( BLANK );
    const [ saving, setSaving ] = useState( false );

    const load = useCallback( async () => {
        try { setRules( await api.listAutomationRules() ); }
        catch { toast.error( 'Failed to load rules' ); }
        finally { setLoading( false ); }
    }, [ toast ] );
    useEffect( () => scheduleRequest( () => { load(); } ), [ load ] );

    const create = useCallback( async () => {
        if ( !draft.name?.trim() || !draft.actionValue?.trim() ) { toast.error( 'Name and reply text are required' ); return; }
        if ( draft.triggerType === 'keyword' && !draft.triggerValue?.trim() ) { toast.error( 'Keyword required' ); return; }
        setSaving( true );
        try
        {
            const r = await api.createAutomationRule( draft );
            if ( r ) { toast.success( 'Rule created' ); setDraft( BLANK ); load(); } else toast.error( 'Create failed' );
        } catch { toast.error( 'Create failed' ); }
        finally { setSaving( false ); }
    }, [ draft, toast, load ] );

    const toggle = useCallback( async ( r: api.AutomationRule ) => {
        const updated = await api.updateAutomationRule( r.id, { enabled: !r.enabled } );
        if ( updated ) setRules( prev => prev.map( x => x.id === r.id ? { ...x, enabled: !x.enabled } : x ) );
    }, [] );

    const remove = useCallback( async ( id: string ) => {
        if ( await api.deleteAutomationRule( id ) ) { setRules( prev => prev.filter( x => x.id !== id ) ); toast.success( 'Deleted' ); }
        else toast.error( 'Delete failed' );
    }, [ toast ] );

    const content = (
        <>
            { feedback }
            <div className="au-wrap">
                <PageHeader title="Automation" subtitle="Cross-channel auto-reply rules — keyword triggers, instant replies" icon="settings" />

                <div className="au-new">
                    <div className="au-new-title">New rule</div>
                    <div className="au-grid">
                        <label data-public-integrated-field=""><span>Rule name</span>
                            <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Rule name" value={ draft.name } onChange={ e => setDraft( d => ( { ...d, name: e.target.value } ) ) } />
                        </label>
                        { /* The grid owns layout; shared labelled fields own their skin. */ }
                        <Select label="Channel" value={ draft.channel ?? 'any' }
                            onChange={ v => setDraft( d => ( { ...d, channel: v as any } ) ) }
                            options={ CHANNEL_OPTIONS } />
                        <Select label="Trigger" value={ draft.triggerType ?? 'keyword' }
                            onChange={ v => setDraft( d => ( { ...d, triggerType: v as any } ) ) }
                            options={ TRIGGER_TYPE_OPTIONS } />
                        { draft.triggerType === 'keyword' && (
                            <label data-public-integrated-field=""><span>Keyword</span>
                                <input data-public-ui="" data-public-neutral-placeholder="" placeholder="keyword (e.g. hours)" value={ draft.triggerValue } onChange={ e => setDraft( d => ( { ...d, triggerValue: e.target.value } ) ) } />
                            </label>
                        ) }
                    </div>
                    <label data-public-integrated-field="" style={{ marginBottom: 10 }}><span>Auto-reply text</span>
                        <textarea data-public-ui="" data-public-neutral-placeholder="" placeholder="Auto-reply text…" value={ draft.actionValue } onChange={ e => setDraft( d => ( { ...d, actionValue: e.target.value } ) ) } rows={ 3 } />
                    </label>
                    <Button data-wcs="components-workspace-messaging-automation" variant="primary" className="au-create" disabled={ saving } onClick={ create }>{ saving ? 'Saving…' : '+ Create rule' }</Button>
                </div>

                <div className="au-list">
                    { loading ? <DataLoading panel /> :
                        rules.length === 0 ? <EmptyState title="No rules yet" compact /> :
                            rules.map( r => (
                                <div key={ r.id } className={ `au-rule ${r.enabled ? '' : 'off'}` }>
                                    <div className="au-rule-main">
                                        <div className="au-rule-name">{ r.name }</div>
                                        <div className="au-rule-cond">
                                            <span className="au-tag">{ r.channel }</span>
                                            { r.triggerType === 'keyword' ? `contains "${r.triggerValue}"` : 'any message' } → { ( r.actionValue || '' ).slice( 0, 60 ) }
                                        </div>
                                    </div>
                                    <div className="au-rule-actions">
                                        <Switch appearance="workspace" checked={ r.enabled } onChange={ () => toggle( r ) }>{ r.enabled ? 'On' : 'Off' }</Switch>
                                        <Button data-wcs="components-workspace-messaging-automation" variant="danger" size="sm" className="au-del" onClick={ () => remove( r.id ) }>Delete</Button>
                                    </div>
                                </div>
                            ) ) }
                </div>
            </div>
            <style jsx>{ `
                .au-wrap { padding: 20px; max-width: 900px; margin: 0 auto; }
                .au-new { border: 1px solid ${colors.border}; border-radius: 12px; padding: 16px; background: #fff; margin: 14px 0; }
                .au-new-title { font-size: var(--text-sm); font-weight: 700; color: ${colors.text}; margin-bottom: 10px; }
                .au-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin-bottom: 10px; }
                .au-create { background: var(--lime); color: var(--text); border: none; padding: 9px 18px; border-radius: 10px; font-size: var(--text-sm); font-weight: 600; cursor: pointer; } :global([data-wcs="components-workspace-messaging-automation"].au-create){ background: var(--lime); color: var(--text); border: none; padding: 9px 18px; border-radius: 10px; font-size: var(--text-sm); font-weight: 600; cursor: pointer; }
                .au-create:disabled { opacity: 0.5; cursor: not-allowed; } :global([data-wcs="components-workspace-messaging-automation"].au-create:disabled){ opacity: 0.5; cursor: not-allowed; }
                .au-list { display: flex; flex-direction: column; gap: 8px; }
                .au-rule { display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid ${colors.border}; border-radius: 11px; padding: 12px 14px; background: #fff; }
                .au-rule.off { opacity: 0.55; }
                .au-rule-name { font-size: var(--text-md); font-weight: 600; color: ${colors.text}; }
                .au-rule-cond { font-size: var(--text-xs); color: ${colors.textSecondary}; margin-top: 3px; }
                .au-tag { font-size: var(--text-xs); font-weight: 700; padding: 2px 7px; border-radius: 9999px; background: ${colors.bgSecondary}; color: ${colors.textSecondary}; margin-right: 6px; text-transform: capitalize; }
                .au-rule-actions { display: flex; gap: 8px; flex-shrink: 0; }
                .au-del { padding: 5px 12px; border: 1px solid ${colors.danger}; color: ${colors.danger}; background: #fff; border-radius: 9px; font-size: var(--text-xs); cursor: pointer; } :global([data-wcs="components-workspace-messaging-automation"].au-del){ padding: 5px 12px; border: 1px solid ${colors.danger}; color: ${colors.danger}; background: #fff; border-radius: 9px; font-size: var(--text-xs); cursor: pointer; }
            ` }</style>
        </>
    );

    if ( embedded ) return content;
    return (
        <Layout user={ user } onSignOut={ signOut }>
            <SEO title="Automation | WECARE.DIGITAL" description="Cross-channel auto-reply rules" noindex={ true } />
            { content }
        </Layout>
    );
};

export default AutomationPage;
