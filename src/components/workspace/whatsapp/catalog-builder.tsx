/**
 * Catalog & Flow Builder — add products and inspect retained customer
 * WhatsApp Flows. Historical Meta designs are not accessible here.
 * Styled with the app "subscribe" theme
 * (forest-green var(--accent) / lime var(--lime), mirrors forms/customerservice.tsx).
 */
import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import Button from '../../../components/ui/Button';
import Table from '../../../components/ui/Table';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import { useConfirm } from '../../../contexts/ConfirmContext';
import * as api from '../../../api/client';
import Select, { type SelectOption } from '../../../components/ui/Select';
import { publishedFlowById } from '../../../lib/canonicalFlows';
import { metaRetailerId } from '../../../lib/metaPixel';
import { META } from '../../../config/analytics';

interface MasterProduct {
    id: string; title: string; status: string; metaEnabled?: boolean; currency?: string;
    catalogImageKey?: string; canonicalPath?: string;
    variants: Array<{ sku?: string; id?: string; displaySku?: string; label?: string; priceMinor?: number }>;
}
const MASTER_API = (process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api').replace(/\/$/, '') + '/native-catalog/products';

/** The only public route for approved catalog artwork (see amplify/functions/ecommerce/catalog-media). */
const CATALOG_MEDIA_EXAMPLE = 'https://wecare.digital/api/catalog-media/<name>-4096.png';
const CATALOG_IMAGE_PREFIX = 'secure/d/public/catalog-deploy/catalog/products/';
function approvedArtworkUrl ( key?: string ): string {
    if ( typeof key !== 'string' || !key.startsWith( CATALOG_IMAGE_PREFIX ) ) return '';
    const name = key.slice( CATALOG_IMAGE_PREFIX.length );
    return /^[a-z0-9]+(?:-[a-z0-9]+)*-4096[.]png$/.test( name )
        ? 'https://wecare.digital/api/catalog-media/' + name : '';
}

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

// Only the WECARE.DIGITAL business-owned replacement catalogue has been verified.
// The second business is not implicitly attached to it, and is not a second store.
const ACCOUNTS = [
    { key: 'waba1', label: 'WABA 1 · WECARE.DIGITAL', wabaId: '2094615664435155', catalogId: META.catalogId },
    { key: 'waba2', label: 'WABA 2 · Manish Agarwal', wabaId: '2513394156072604', catalogId: '' },
];

/** The index is the state, so the value is the index as a string. */
const ACCOUNT_OPTIONS: SelectOption[] = ACCOUNTS.map( ( a, i ) => ( { value: String( i ), label: a.label } ) );
/* Layout only, and `inline-block` is not cosmetics: the native control was inline-level, and
   the "catalog … · waba …" caption sits BESIDE it. .ui-field is display:block, so without this
   the caption drops to its own line. */
const ACCOUNT_SELECT_STYLE: React.CSSProperties = {
    display: 'inline-block', width: 360, maxWidth: '100%', marginBottom: 0, verticalAlign: 'middle',
};

const S = {
    tab: ( active: boolean ): React.CSSProperties => ( {
        padding: '8px 16px', border: 'none', borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
        background: 'none', cursor: 'pointer', fontSize: 'var(--text-sm)', fontWeight: active ? 600 : 400, color: active ? 'var(--accent)' : 'var(--text-muted)',
    } ),
    card: { border: '1px solid var(--border)', borderRadius: 10, padding: 16, background: '#fff', marginBottom: 16 } as React.CSSProperties,
    label: { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'block', marginBottom: 4, fontWeight: 500 } as React.CSSProperties,
    input: { width: '100%', boxSizing: 'border-box', minWidth: 0, padding: '8px 12px', border: '1.5px solid var(--lime)', borderRadius: 8, fontSize: 'var(--text-sm)', marginBottom: 12 } as React.CSSProperties,
    grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 } as React.CSSProperties,
    pill: ( bg: string, c: string ): React.CSSProperties => ( { background: bg, color: c, padding: '2px 8px', borderRadius: 999, fontSize: 'var(--text-xs)', fontWeight: 600 } ),
};

export default function CatalogBuilderPage ( { signOut, user, embedded }: PageProps ) {
    const { toast, feedback } = useInlineNotice();
    const confirm = useConfirm();
    const [ tab, setTab ] = useState<'product' | 'flow'>( 'product' );
    const [ acctIdx, setAcctIdx ] = useState( 0 );
    const acct = ACCOUNTS[ acctIdx ];

    const body = (
            <div className="inner-page" style={ { padding: '20px 24px', maxWidth: 1100 } }>
                <div style={ { marginBottom: 16 } }>
                    <h2 style={ { margin: 0, fontSize: 20, color: 'var(--accent)' } }>Catalog &amp; Published Flows</h2>
                    <p style={ { margin: '4px 0 0', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' } }>
                        Add products to your WhatsApp catalog and inspect the retained published Flows.
                    </p>
                </div>

                <div style={ S.card }>
                    <label style={ S.label }>Account</label>
                    <Select ariaLabel="Account" value={ String( acctIdx ) }
                        onChange={ v => setAcctIdx( Number( v ) ) }
                        options={ ACCOUNT_OPTIONS } style={ ACCOUNT_SELECT_STYLE } />
                    <span style={ { marginLeft: 12, fontSize: 'var(--text-xs)', color: '#9ca3af' } }>
                        { acct.catalogId ? 'Owned catalogue ' + acct.catalogId : 'No verified catalogue configured' } · WABA { acct.wabaId }
                    </span>
                </div>

                <div style={ { borderBottom: '1px solid var(--border)', marginBottom: 16, display: 'flex', gap: 4 } }>
                    <Button variant="secondary" glyph={ false } style={ S.tab( tab === 'product' ) } onClick={ () => setTab( 'product' ) }>Add Product</Button>
                    <Button variant="secondary" glyph={ false } style={ S.tab( tab === 'flow' ) } onClick={ () => setTab( 'flow' ) }>Published Flows</Button>
                </div>

                { feedback }

                { tab === 'product' && (acct.catalogId ? <ProductTab key={ acct.key } acct={ acct } toast={ toast } confirm={ confirm } /> : <p>No verified catalogue is configured for this separate business. No changes can be made here.</p>) }
                { tab === 'flow' && <FlowTab acct={ acct } toast={ toast } /> }
            </div>
    );

    if ( embedded ) return body;
    return (
        <Layout user={ user } onSignOut={ signOut }>
            <SEO title="Catalog & Flow Builder" description="Catalog products and retained WhatsApp Flows" />
            { body }
        </Layout>
    );
}

// ─────────────────────────────── Add Product ───────────────────────────────
function ProductTab ( { acct, toast, confirm }: { acct: typeof ACCOUNTS[ number ]; toast: any; confirm: any } ) {
    const empty = { retailerId: '', name: '', price: '', salePrice: '', description: '', imageUrl: '', url: '', brand: 'WECARE.DIGITAL', availability: 'in stock' };
    const fieldId = useId();
    const [ form, setForm ] = useState<Record<string, string>>( empty );
    const [ saving, setSaving ] = useState( false );
    const [ products, setProducts ] = useState<any[]>( [] );
    const [ loading, setLoading ] = useState( false );
    const [ readError, setReadError ] = useState( '' );
    const [ masterError, setMasterError ] = useState( '' );
    const [ masters, setMasters ] = useState<MasterProduct[] | null>( null );
    const loadRevision = useRef( 0 );
    // Meta product id currently being edited; '' means the form is in create mode.
    const [ editId, setEditId ] = useState( '' );
    const [ masterDraft, setMasterDraft ] = useState( false );
    // The values Edit loaded into the form, kept so handleUpdate can send a field only
    // when it actually moved off what was loaded. That is what keeps an edit from
    // re-sending a value we only ever read back from Graph.
    const [ editBase, setEditBase ] = useState( { price: '', description: '', imageUrl: '', url: '', availability: '' } );

    const load = useCallback( async () => {
        const revision = ++loadRevision.current;
        setLoading( true ); setReadError( '' ); setMasterError( '' ); setMasters( null );
        const [ provider, master ] = await Promise.allSettled([
            api.listCatalogProductsAdmin( acct.catalogId ),
            (async () => {
                const response = await api.authFetch( MASTER_API );
                if ( !response.ok ) throw new Error( 'Master catalogue unavailable' );
                const data = await response.json();
                if ( !Array.isArray( data?.products ) || data.source !== 'AWS_PRODUCTS_TABLE' || data.total !== data.products.length ) throw new Error( 'Incomplete master catalogue' );
                return data.products as MasterProduct[];
            })(),
        ]);
        if ( revision !== loadRevision.current ) return;
        if ( provider.status === 'fulfilled' ) setProducts( provider.value );
        else { setProducts( [] ); setReadError( 'Meta catalogue unavailable or incomplete. No product count can be verified.' ); }
        if ( master.status === 'fulfilled' ) setMasters( master.value );
        else setMasterError( 'Master catalogue unavailable. Identity comparison cannot be verified.' );
        setLoading( false );
    }, [ acct.catalogId ] );

    useEffect( () => {
        const revisions = loadRevision;
        void load();
        return () => { ++revisions.current; };
    }, [ load ] );

    const masterVariants = new Map<string, { title: string; sku: string; displaySku: string; label?: string; status: string; intended: boolean; priceMinor?: number; currency?: string; imageUrl?: string; canonicalPath?: string }>();
    const ambiguous = new Set<string>();
    let invalidMaster = 0;
    for ( const product of masters || [] ) {
        for ( const variant of product.variants || [] ) {
            const sku = variant.sku || variant.id || '';
            const key = metaRetailerId( product.id, sku );
            if ( !key ) { invalidMaster += 1; continue; }
            if ( masterVariants.has( key ) ) ambiguous.add( key );
            masterVariants.set( key, { title: product.title, sku, displaySku: /^[A-Z0-9]{8}$/.test(variant.displaySku || '') ? variant.displaySku! : sku, label: variant.label, status: product.status, intended: product.metaEnabled === true, priceMinor: variant.priceMinor, currency: product.currency, imageUrl: approvedArtworkUrl(product.catalogImageKey), canonicalPath: product.canonicalPath } );
        }
    }
    const providerCounts = new Map<string, number>();
    for ( const item of products ) providerCounts.set( item.retailerId, (providerCounts.get( item.retailerId ) || 0) + 1 );
    const canCompare = !loading && !readError && !masterError && masters !== null;
    const linked = canCompare ? products.filter( p => masterVariants.has( p.retailerId ) && !ambiguous.has( p.retailerId ) && providerCounts.get( p.retailerId ) === 1 ) : [];
    const notIntended = linked.filter( p => !masterVariants.get( p.retailerId )?.intended || masterVariants.get( p.retailerId )?.status !== 'active' ).length;
    const missing = canCompare ? Array.from(masterVariants.entries()).filter( ([key, value]) => value.intended && value.status === 'active' && !providerCounts.has(key) && !ambiguous.has(key) ).length : 0;

    const selectable = canCompare ? Array.from(masterVariants.entries()).filter(([key, item]) =>
        item.intended && item.status === 'active' && item.currency === 'INR' && Number.isSafeInteger(item.priceMinor) && Number(item.priceMinor) > 0 && !!item.imageUrl && !ambiguous.has(key) && !providerCounts.has(key)) : [];
    const editMaster = canCompare && editId && !ambiguous.has(form.retailerId) && providerCounts.get(form.retailerId) === 1
        && products.some(p => p.id === editId && p.retailerId === form.retailerId)
        ? masterVariants.get(form.retailerId) : undefined;
    const canUseMaster = !!editMaster && editMaster.intended && editMaster.status === 'active'
        && editMaster.currency === 'INR' && Number.isSafeInteger(editMaster.priceMinor) && Number(editMaster.priceMinor) > 0 && !!editMaster.imageUrl;
    const loadMasterDraft = () => {
        if (!canUseMaster || !editMaster || saving) return;
        setForm(f => ({ ...f, price:(Number(editMaster.priceMinor)/100).toFixed(2), imageUrl:editMaster.imageUrl! }));
        setMasterDraft(true);
    };
    const selectMaster = ( key: string ) => {
        const match = selectable.find(([id]) => id === key)?.[1];
        if (!match) return;
        setForm({ ...empty, retailerId: key, name: match.label && match.label !== 'Standard' ? match.title + ' - ' + match.label : match.title,
            price: (Number(match.priceMinor) / 100).toFixed(2), imageUrl: match.imageUrl || '',
            url: match.canonicalPath?.startsWith('/') && !match.canonicalPath.startsWith('//') ? 'https://wecare.digital' + match.canonicalPath : '' });
    };
    const set = ( k: string, v: string ) => setForm( f => ( { ...f, [ k ]: v } ) );

    const handleCreate = async () => {
        if ( !form.retailerId.trim() || !form.name.trim() || !form.price )
        {
            toast.error( 'SKU (retailer id), name and price are required' ); return;
        }
        // New store items must join the authoritative product catalogue. Do not mass-publish
        // or guess what an old, foreign retailer ID represents.
        const match = selectable.find(([key]) => key === form.retailerId.trim())?.[1];
        if ( !match || !/^\d+(?:\.\d{1,2})?$/.test(form.price.trim()) || Number(form.price) !== Number(match.priceMinor) / 100 || form.salePrice.trim() ) {
            toast.error( 'Choose an active, WhatsApp-enabled master variant with its authoritative price; refresh if the catalogue changed. Sale prices are not independent checkout prices.' ); return;
        }
        setSaving( true );
        try
        {
            const r = await api.createCatalogProduct( {
                catalogId: acct.catalogId,
                retailerId: form.retailerId.trim(),
                name: form.name.trim(),
                price: Number( form.price ),
                description: form.description || undefined,
                imageUrl: form.imageUrl || undefined,
                url: form.url || undefined,
                brand: form.brand || undefined,
                availability: 'in stock',
            } );
            if ( r.success )
            {
                if ( r.imageFetchStatus === 'FETCH_FAILED' )
                {
                    // Meta fetches the image itself, so the URL has to be publicly
                    // reachable. Approved catalog artwork is public ONLY through the
                    // catalog-media API; the /get/ path refuses secure/d/public/catalog-deploy/.
                    toast.error( `Product created but the image failed to fetch — use an approved catalog image URL (for example ${ CATALOG_MEDIA_EXAMPLE })` );
                } else
                {
                    toast.success( `Product created (${r.productId || 'ok'})` );
                }
                setForm( empty );
                void load();
            } else
            {
                toast.error( r.error || 'Create failed' );
            }
        } catch ( e: any ) { toast.error( e?.message || 'Create failed' ); }
        finally { setSaving( false ); }
    };

    // The list `price` is whatever Graph formats it as ("₹6,999.00"), while the form edits
    // rupees as a number, so this strips everything that is not a digit or a decimal point
    // to make the field editable. It is a DISPLAY parse only: the result is never sent back
    // unless the user changes the field (see handleUpdate), because the repo's money rule is
    // to compare representations explicitly rather than infer one — if Graph ever returned
    // minor units here, re-sending the parse would multiply the stored price by 100. An
    // unparseable price leaves the field empty rather than guessing.
    const priceToRupees = ( v: any ) => {
        const n = Number( String( v ?? '' ).replace( /[^0-9.]/g, '' ) );
        return Number.isFinite( n ) && n > 0 ? String( n ) : '';
    };

    const startEdit = ( p: any ) => {
        const price = priceToRupees( p.price );
        const description = p.description || '';
        setMasterDraft(false);
        setEditId( p.id );
        setEditBase( { price, description, imageUrl: p.imageUrl || '', url: p.url || '', availability: p.availability || '' } );
        setForm( {
            ...empty,
            retailerId: p.retailerId || '',
            name: p.name || '',
            price,
            description,
            imageUrl: p.imageUrl || '',
            url: p.url || '',
            availability: p.availability || '',
        } );
    };

    const cancelEdit = () => { setMasterDraft(false); setEditId( '' ); setEditBase( { price: '', description: '', imageUrl: '', url: '', availability: '' } ); setForm( empty ); };

    const handleUpdate = async () => {
        if ( !editId ) return;
        if ( !form.name.trim() )
        {
            toast.error( 'Name is required' ); return;
        }
        // Send `price` only when the field moved off the value Edit loaded. An untouched
        // price therefore never leaves the browser: the handler omits the key, Graph keeps
        // the stored amount, and the format of the list price string stops mattering. It is
        // also what lets an availability-only edit succeed on a product whose price string
        // did not parse — requiring price here would have blocked every edit to it.
        if ( masterDraft && (!canUseMaster || !editMaster || !/^\d+(?:\.\d{1,2})?$/.test(form.price.trim())
            || Number(form.price) !== Number(editMaster.priceMinor)/100 || form.imageUrl !== editMaster.imageUrl) ) {
            toast.error('Master price or artwork changed. Refresh and load the current master values before saving.');
            return;
        }
        const priceChanged = masterDraft || (!!form.price && Number( form.price ) !== Number( editBase.price ));
        if ( priceChanged && !( Number( form.price ) > 0 ) )
        {
            toast.error( 'Price must be greater than 0' ); return;
        }
        setSaving( true );
        try
        {
            // A changed price goes out in rupees, same as handleCreate — the handler converts
            // to paise for both paths, so the two must not diverge here. Currency rides with
            // the price because the handler only reads it when a price is present.
            const done = await api.updateCatalogProduct( editId, {
                name: form.name.trim(),
                price: priceChanged ? Number( form.price ) : undefined,
                currency: priceChanged ? 'INR' : undefined,
                availability: form.availability !== editBase.availability ? (form.availability || undefined) : undefined,
                description: form.description !== editBase.description ? ( form.description || undefined ) : undefined,
                imageUrl: masterDraft || form.imageUrl !== editBase.imageUrl ? (form.imageUrl || undefined) : undefined,
                url: form.url !== editBase.url ? (form.url || undefined) : undefined,
            } );
            if ( done )
            {
                toast.success( 'Update accepted. Refreshing catalogue values for verification.' );
                cancelEdit();
                load();
            } else
            {
                toast.error( 'Update failed' );
            }
        } catch ( e: any ) { toast.error( e?.message || 'Update failed' ); }
        finally { setSaving( false ); }
    };

    const handleDelete = async ( p: any ) => {
        const ok = await confirm( { title: 'Delete product?', message: `Remove "${p.name}" (${p.retailerId}) from the catalog?`, confirmText: 'Delete', danger: true } );
        if ( !ok ) return;
        // The list row carries the Meta product id, so address the product directly. This
        // used to re-resolve the id through api.getCatalogProducts, whose /catalog/products
        // route does not exist (404), so every delete failed on 'Could not resolve product id'.
        if ( !p.id ) { toast.error( 'Could not resolve product id' ); return; }
        const done = await api.deleteCatalogProduct( p.id );
        if ( done )
        {
            if ( editId === p.id ) cancelEdit();
            toast.success( 'Product deleted' ); load();
        }
        else toast.error( 'Delete failed' );
    };

    return (
        <div>
            <div data-workspace-catalog-editor style={ S.card }>
                <h3 style={ { margin: '0 0 12px', fontSize: 'var(--text-md)', color: 'var(--accent)' } }>{ editId ? 'Edit product' : 'New product' }</h3>
                { !editId && <div style={ { marginBottom: 12 } }>
                    <Select label="Master variant for new WhatsApp item" value={ selectable.some(([key]) => key === form.retailerId) ? form.retailerId : '' }
                        onChange={ selectMaster } disabled={ !canCompare || saving } options={ [ { value: '', label: 'Choose a master variant' }, ...selectable.map(([key, item]) => ({ value: key, label: item.title + ' · ' + item.displaySku })) ] } />
                    { canCompare && !selectable.length && <p style={ { fontSize: 'var(--text-xs)' } }>No unpublished, WhatsApp-enabled master variants with verified identity and INR price. Set publication intent in Product Catalog first.</p> }
                </div> }
                { editId && <div style={{marginBottom:12}}>
                    <Button variant="secondary" size="sm" disabled={!canUseMaster || saving} onClick={loadMasterDraft}>Load master price &amp; artwork</Button>
                    <p style={{fontSize:'var(--text-xs)',marginTop:6}}>{masterDraft ? 'Master values loaded as a draft. Save changes to apply them to this WhatsApp item.' : 'Edit the master product price first, refresh here and load its current price and approved image. Availability stays unchanged.'}</p>
                </div> }
                <div style={ { ...S.grid, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))' } }>
                    { /* retailer_id is the SKU identity and the update payload cannot change it, so it is read-only while editing */ }
                    <div data-public-integrated-field=""><label htmlFor={ fieldId + '-retailerId' } style={ S.label }>SKU / Retailer ID *</label><input id={ fieldId + '-retailerId' } style={ editId ? { ...S.input, background: '#f3f4f6', color: 'var(--text-muted)' } : S.input } value={ form.retailerId } disabled={ !!editId } onChange={ e => set( 'retailerId', e.target.value ) } placeholder="PMD9Q3P6" data-public-ui="" data-public-neutral-placeholder="" /></div>
                    <div data-public-integrated-field=""><label htmlFor={ fieldId + '-name' } style={ S.label }>Name *</label><input id={ fieldId + '-name' } style={ S.input } value={ form.name } onChange={ e => set( 'name', e.target.value ) } placeholder="Merchandise" data-public-ui="" data-public-neutral-placeholder="" /></div>
                    <div data-public-integrated-field=""><label htmlFor={ fieldId + '-price' } style={ S.label }>{ editId ? 'Price (₹) — sent only if you change it' : 'Price (₹) *' }</label><input id={ fieldId + '-price' } style={ S.input } type="number" value={ form.price } onChange={ e => set( 'price', e.target.value ) } placeholder="1999" data-public-ui="" data-public-neutral-placeholder="" /></div>
                    { /* sale_price and brand are create-only — the update payload has no branch for
                         either, so they are hidden while editing rather than reading as editable */ }
                    { !editId && <div data-public-integrated-field=""><label htmlFor={ fieldId + '-brand' } style={ S.label }>Brand</label><input id={ fieldId + '-brand' } style={ S.input } value={ form.brand } onChange={ e => set( 'brand', e.target.value ) } data-public-ui="" /></div> }
                    { editId && <Select label="Availability" value={ form.availability } onChange={ v => set('availability', v) } options={ [ { value: '', label: 'Unspecified' }, { value: 'in stock', label: 'In stock' }, { value: 'out of stock', label: 'Out of stock' } ] } /> }
                    <div style={ { gridColumn: '1 / -1' } } data-public-integrated-field=""><label htmlFor={ fieldId + '-imageUrl' } style={ S.label }>Image URL (public https)</label><input id={ fieldId + '-imageUrl' } style={ S.input } value={ form.imageUrl } onChange={ e => set( 'imageUrl', e.target.value ) } placeholder="https://wecare.digital/get/o/stream/media/m/wecare-digital.png" data-public-ui="" data-public-neutral-placeholder="" /></div>
                    <div style={ { gridColumn: '1 / -1' } } data-public-integrated-field=""><label htmlFor={ fieldId + '-url' } style={ S.label }>Product link</label><input id={ fieldId + '-url' } style={ S.input } value={ form.url } onChange={ e => set( 'url', e.target.value ) } placeholder="https://wecare.digital/shop/merchandise/" data-public-ui="" data-public-neutral-placeholder="" /></div>
                    <div style={ { gridColumn: '1 / -1' } } data-public-integrated-field=""><label htmlFor={ fieldId + '-description' } style={ S.label }>Description</label><input id={ fieldId + '-description' } style={ S.input } value={ form.description } onChange={ e => set( 'description', e.target.value ) } placeholder="Short description" data-public-ui="" data-public-neutral-placeholder="" /></div>
                </div>
                <div style={ { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } }>
                    { editId
                        ? <Button variant="primary" onClick={ handleUpdate } loading={ saving }>Save changes</Button>
                        : <Button variant="primary" onClick={ handleCreate } loading={ saving } disabled={ !canCompare || !selectable.some(([key]) => key === form.retailerId.trim()) }>Create product</Button> }
                    { editId && <Button variant="secondary" onClick={ cancelEdit }>Cancel edit</Button> }
                </div>
                <p style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 8 } }>
                    New items require a WhatsApp-enabled active master variant, its authoritative price and approved master artwork. Price changes must match the master; availability changes are explicit. Publication changes here do not change the website catalogue.
                </p>
                <p style={ { fontSize: 'var(--text-xs)', color: '#9ca3af', marginTop: 8 } }>
                    New products need Meta&apos;s automated WhatsApp commerce review (NO_REVIEW → APPROVED) before they appear in the catalog browse. Use a public https image or it will fail review.
                </p>
            </div>

            <div style={ S.card }>
                <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 } }>
                    <h3 style={ { margin: 0, fontSize: 'var(--text-md)', color: 'var(--accent)' } }>Products in catalog { loading || readError ? '' : `(${products.length})` }</h3>
                    <Button variant="secondary" size="sm" onClick={ load } loading={ loading }>Refresh</Button>
                </div>
                { readError && <p role="alert">{ readError }</p> }
                { masterError && <p role="alert">{ masterError }</p> }
                { canCompare && <div style={ { marginBottom: 12, fontSize: 'var(--text-sm)' } }>
                    <strong>Master reconciliation</strong>
                    <p>{ linked.length } linked Meta items · { products.length - linked.length } unmatched or ambiguous · { notIntended } linked but not enabled in active master intent · { missing } intended variants missing from Meta · { invalidMaster + ambiguous.size } invalid or ambiguous master identities.</p>
                    <p>Compare the provider display and master amount. Edit, load master price and artwork, then explicitly save. No automatic price or publication changes are made.</p>
                </div> }
                { products.length === 0 && !loading && !readError && <p style={ { fontSize: 'var(--text-sm)', color: '#9ca3af' } }>No products yet.</p> }
                <div style={ S.grid }>
                    { products.map( ( p, i ) => (
                        <div key={ p.id || i } style={ { border: '1px solid var(--border)', borderRadius: 8, padding: 12, outline: editId === p.id ? '2px solid var(--accent)' : 'none' } }>
                            <div style={ { fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--accent)' } }>{ p.name }</div>
                            <div style={ { fontSize: 'var(--text-xs)', color: 'var(--text-muted)', margin: '2px 0' } }>{ p.retailerId }</div>
                            <div style={ { fontSize: 'var(--text-sm)', marginBottom: 8 } }>{ p.price } <span style={ S.pill( '#e0f2fe', '#0369a1' ) }>{ p.availability }</span></div>
                            { canCompare && (() => {
                                const match = masterVariants.get( p.retailerId );
                                if ( !match || ambiguous.has(p.retailerId) || providerCounts.get(p.retailerId) !== 1 ) return <p>Master mapping unresolved</p>;
                                return <p style={ { fontSize: 'var(--text-xs)' } }>Master: { match.title } · { match.displaySku } · { Number.isSafeInteger(match.priceMinor) ? (match.currency || 'INR') + ' ' + (Number(match.priceMinor) / 100).toFixed(2) : 'Price unavailable' } · { match.intended && match.status === 'active' ? 'Publication intended' : 'Not intended' }</p>;
                            })() }
                            <div style={ { display: 'flex', gap: 6 } }>
                                <Button variant="secondary" size="sm" onClick={ () => startEdit( p ) }>Edit</Button>
                                <Button variant="danger" size="sm" onClick={ () => handleDelete( p ) }>Delete</Button>
                            </div>
                        </div>
                    ) ) }
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────── Retained Flows ───────────────────────────────
function FlowTab ( { acct, toast }: { acct: typeof ACCOUNTS[ number ]; toast: any } ) {
    const [ flows, setFlows ] = useState<any[]>( [] );
    const [ loading, setLoading ] = useState( false );
    const retainedFlows = flows.filter( f => acct.key === 'waba1'
        && !!publishedFlowById( String( f.id || '' ) ) );

    const load = useCallback( async () => {
        setLoading( true );
        try { setFlows( await api.listFlows( acct.wabaId ) ); }
        catch { toast.error( 'Failed to load Meta Flows' ); }
        finally { setLoading( false ); }
    }, [ acct.wabaId, toast ] );

    useEffect( () => { void load(); }, [ load ] );

    return (
        <div>
            <div style={ S.card }>
                <h3 style={ { margin: '0 0 12px', fontSize: 'var(--text-md)', color: 'var(--accent)' } }>Published customer Flows</h3>
                <p style={ { color: 'var(--text-muted)', fontSize: 'var(--text-sm)', margin: 0 } }>
                    {retainedFlows.length} retained Flows. Historical Meta designs and new-Flow creation are not available in Workspace.
                </p>
            </div>
            <div style={ S.card }>
                <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 } }>
                    <h3 style={ { margin: 0, fontSize: 'var(--text-md)', color: 'var(--accent)' } }>Flows { loading ? '' : `(${retainedFlows.length})` }</h3>
                    <Button variant="secondary" size="sm" onClick={ load } loading={ loading }>Refresh</Button>
                </div>
                <div className="table-container">
                    <Table<any> ariaLabel="Retained flows" tableClassName="inner-table" keyField="id" data={ retainedFlows } columns={ [
                        { key: 'name', header: 'Name' },
                        { key: 'status', header: 'Meta status', render: ( f: any ) => <span style={ S.pill( f.status === 'PUBLISHED' ? 'var(--lime)' : 'var(--warning-bg)', f.status === 'PUBLISHED' ? 'var(--accent)' : 'var(--warning)' ) }>{ f.status }</span> },
                        { key: 'id', header: 'ID', render: ( f: any ) => <span style={ { fontFamily: 'monospace', fontSize: 'var(--text-xs)' } }>{ f.id }</span> },
                    ] } />
                </div>
            </div>
        </div>
    );
}
