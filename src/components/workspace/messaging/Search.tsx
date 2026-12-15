import DataLoading from '../../../components/ui/DataLoading';
import EmptyState from '../../../components/ui/EmptyState';
/**
 * Search — cross-channel search over messages + contacts (canonical MessagesTable).
 * Type a query to find matching messages (any channel) and contacts.
 */
import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import PageHeader from '../../../components/PageHeader';
import SEO from '../../../components/SEO';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import { PublicSearchAccessories, PublicSearchLabel } from '../../PublicSearchControls';
import { SearchResultCopy, SearchResultArrow, searchResultPaint } from '../../SearchResultPresentation';
import SearchMatchText from '../../SearchMatchText';
import { colors } from '../../../lib/design-tokens';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const SearchPage: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ messages, setMessages ] = useState<api.Message[]>( [] );
    const [ contacts, setContacts ] = useState<api.Contact[]>( [] );
    const [ q, setQ ] = useState( '' );
    const [ loading, setLoading ] = useState( true );

    useEffect( () => {
        Promise.all( [ api.listMessages( undefined, 'ALL', 2000 ), api.listContacts() ] )
            .then( ( [ m, c ] ) => { setMessages( m ); setContacts( c ); } )
            .catch( () => toast.error( 'Failed to load search index' ) )
            .finally( () => setLoading( false ) );
    }, [ toast ] );

    const query = q.trim().toLowerCase();
    const msgHits = useMemo( () => !query ? [] : messages.filter( m => ( m.content || '' ).toLowerCase().includes( query ) ).slice( 0, 50 ), [ messages, query ] );
    const contactHits = useMemo( () => !query ? [] : contacts.filter( c => ( c.name || '' ).toLowerCase().includes( query ) || ( c.phone || '' ).includes( query ) || ( c.email || '' ).toLowerCase().includes( query ) ).slice( 0, 30 ), [ contacts, query ] );

    const content = (
        <>
            { feedback }
            <div className="se-wrap">
                <PageHeader title="Search" subtitle="Find messages & contacts across every channel" icon="message" />
                <div className="se-search" data-public-search-field="standard"><PublicSearchLabel>Search messages and contacts</PublicSearchLabel><input className="se-input" type="search" aria-label="Search messages and contacts" autoFocus value={ q } onChange={ e => setQ( e.target.value ) } /><PublicSearchAccessories query={ q } onClear={ () => setQ( '' ) } inline /></div>
                { loading && <DataLoading label="Building index…" panel /> }
                { !loading && query && (
                    <section data-public-search-results="" aria-label="Matching contacts and messages">
                        <div className="se-section" data-public-search-result-status="">Contacts ({ contactHits.length })</div>
                        { contactHits.map( (c,index) => (
                            <Link key={ c.contactId } href={ `/workspace/customers?contact=${encodeURIComponent(c.contactId)}` } className="se-row" data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}>
                                <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={c.name || c.phone || 'Contact'} query={q}/></span><span data-public-search-result-detail="">{c.phone || c.email}</span></SearchResultCopy><SearchResultArrow />
                            </Link>
                        ) ) }
                        <div className="se-section" data-public-search-result-status="">Messages ({ msgHits.length })</div>
                        { msgHits.map( (m,index) => {
                            const ch = (m.channel || 'whatsapp').toLowerCase();
                            return <Link key={m.messageId} href="/workspace/engage/inbox" className="se-row" data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(contactHits.length+index)}>
                                <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={(m.content || 'Message').slice(0,100)} query={q}/></span><span data-public-search-result-detail="">{ch}{m.direction?' · '+m.direction.toLowerCase():''}</span></SearchResultCopy><SearchResultArrow />
                            </Link>;
                        }) }
                        {contactHits.length===0&&msgHits.length===0&&<EmptyState icon="search" compact title="No matches" />}
                    </section>
                ) }
            </div>
            <style jsx>{ `
                .se-wrap { padding: 20px; max-width: 800px; margin: 0 auto; }
                .se-search{margin:12px 0}
                .se-search > input.se-input { flex:1;min-width:0;width:0;margin:0!important;border:0!important;background:transparent!important;box-shadow:none!important }
                .se-input { width: 100%; box-sizing: border-box; min-height: 44px; padding: 12px 16px; border: 2px solid transparent; border-radius: var(--public-search-field-radius,10px); background: var(--public-search-field-surface,#f3f9e0); font-size: var(--text-base); margin: 12px 0; }
                .se-input:focus { background: var(--public-search-active-surface,#ebf5d2); border-color: var(--public-brand-lime,#d1f470); outline: 0; }
                .se-input:focus-visible { outline:0 none;box-shadow:inset 0 -2px 0 var(--public-brand-green); }
                @media(forced-colors:active){.se-input:focus-visible{outline:2px solid Highlight;outline-offset:-2px;box-shadow:none}}
                .se-section { font-size: var(--text-xs); font-weight: 700; text-transform: uppercase; color: ${colors.textMuted}; margin: 18px 0 6px; }
                .se-row {color:var(--public-brand-green)}
            ` }</style>
        </>
    );

    if ( embedded ) return content;
    return (
        <Layout user={ user } onSignOut={ signOut }>
            <SEO title="Search | WECARE.DIGITAL" description="Cross-channel search" noindex={ true } />
            { content }
        </Layout>
    );
};

export default SearchPage;
