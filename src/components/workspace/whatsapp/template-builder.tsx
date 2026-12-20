/**
 * Template Builder wizard (Part 5) — Basics → Header → Body → Footer → Buttons →
 * Flow button → TTL → Preview → Submit. Live chat preview, local validation
 * (errors + warnings), payload + cURL preview, create.
 */
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import * as api from '../../../api/client';
import {
    WabaSelector, TemplatePreviewCard, ValidationErrorList, WarningList,
    CurlPreview, RawJsonDrawer, MetaErrorPanel, WABA_OPTIONS,
} from '../../../components/wa';
import Select, { type SelectOption } from '../../../components/ui/Select';
import Checkbox from '../../ui/Checkbox';

import Button from '../../../components/ui/Button';
interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

const inp: React.CSSProperties = { width: '100%', padding: '8px 10px', border: '1px solid #d0d0d0', borderRadius: 6, marginTop: 4, marginBottom: 10, fontSize: 'var(--text-md)' };
const lbl: React.CSSProperties = { fontSize: 'var(--text-xs)', fontWeight: 600, color: '#444' };
/** Layout only: the two margins `inp` carried. The box comes from form-controls.css now. */
const selectLayout: React.CSSProperties = { marginTop: 4, marginBottom: 10 };
/* The old `<option key={ c }>{ c }</option>` had no `value`, so the native value WAS the text -
   which is why value and label are the same string here. */
const CATEGORY_OPTIONS: SelectOption[] = [ 'UTILITY', 'MARKETING', 'AUTHENTICATION' ]
    .map( c => ( { value: c, label: c } ) );
const HEADER_FORMAT_OPTIONS: SelectOption[] = [ 'NONE', 'TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT', 'LOCATION' ]
    .map( f => ( { value: f, label: f } ) );
// 'Offer' (the LIMITED_TIME_OFFER component, step 5) is kept: the step bodies below render
// `step === 0` through `step === 8`, so dropping it would orphan a reachable editor.
const STEPS = [ 'Basics', 'Header', 'Body', 'Footer', 'Buttons', 'Offer', 'Flow button', 'TTL', 'Preview' ];

type BtnType = 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER' | 'COPY_CODE';

// Mirrors whatsapp_types.LTO_TEXT_MAX. The counter below is a convenience; the
// rules are server-authoritative and the builder does not re-implement them.
const LTO_TEXT_MAX = 16;

// Meta's order details ("Review and Pay") template, as WhatsApp Manager's "Order details
// message" option builds it: one fixed ORDER_DETAILS button on a UTILITY template, or on a
// MARKETING one marked display_format "order_details". Mirrors whatsapp_types; the server
// validator stays authoritative.
const ORDER_DETAILS_BUTTON_TEXT = 'Review and Pay';
const ORDER_DETAILS_DISPLAY_FORMAT = 'order_details';
const ORDER_DETAILS_CATEGORIES = [ 'UTILITY', 'MARKETING' ];
// These are Meta template button launch actions, not runtime authorization choices.
const FLOW_ACTION_OPTIONS: SelectOption[] = [
    { value: 'data_exchange', label: 'Data exchange (INIT)' },
    { value: 'navigate', label: 'Navigate to a screen' },
];

const hint: React.CSSProperties = { fontSize: 'var(--text-xs)', color: '#666', lineHeight: 1.5, marginBottom: 10 };

const TemplateBuilder: React.FC<PageProps> = ( { signOut, user, embedded = false } ) => {
    const { toast, feedback } = useInlineNotice();
    const [ step, setStep ] = useState( 0 );
    const [ wabaId, setWabaId ] = useState( WABA_OPTIONS?.[ 0 ]?.wabaId || '' );

    // Basics
    const [ name, setName ] = useState( '' );
    const [ language, setLanguage ] = useState( 'en' );
    const [ category, setCategory ] = useState( 'UTILITY' );
    // Order details message. Derived against the category rather than reset by an effect, so
    // switching to AUTHENTICATION and back restores the choice instead of losing it.
    const [ orderDetailsChosen, setOrderDetailsChosen ] = useState( false );
    const orderDetailsAllowed = ORDER_DETAILS_CATEGORIES.includes( category );
    const isOrderDetails = orderDetailsChosen && orderDetailsAllowed;
    // Header
    const [ headerFormat, setHeaderFormat ] = useState( 'NONE' );
    const [ headerText, setHeaderText ] = useState( '' );
    // Body / Footer
    const [ bodyText, setBodyText ] = useState( 'Hi {{1}}, ' );
    const [ bodyExample, setBodyExample ] = useState( 'Asha' );
    const [ footerText, setFooterText ] = useState( '' );
    // Buttons
    const [ buttons, setButtons ] = useState<{ type: BtnType; text: string; url?: string; phone_number?: string; example?: string }[]>( [] );
    // Limited-time offer (MARKETING only). The offer code is a Meta coupon string
    // and the expiry is NOT part of the template — it travels per message.
    const [ offerEnabled, setOfferEnabled ] = useState( false );
    const [ offerText, setOfferText ] = useState( 'Expiring offer!' );
    const [ offerHasExpiration, setOfferHasExpiration ] = useState( true );
    // Flow button
    const [ flowEnabled, setFlowEnabled ] = useState( false );
    const [ flowName, setFlowName ] = useState( '' );
    const [ flowAction, setFlowAction ] = useState<'data_exchange' | 'navigate'>( 'data_exchange' );
    const [ flowScreen, setFlowScreen ] = useState( 'WELCOME' );
    const [ flowCtaText, setFlowCtaText ] = useState( 'Open' );
    // TTL
    const [ ttlRules, setTtlRules ] = useState<api.TtlRules | null>( null );
    const [ ttl, setTtl ] = useState<number | ''>( '' );
    // validation + submit
    const [ result, setResult ] = useState<api.TemplateValidationResult | null>( null );
    const [ submitting, setSubmitting ] = useState( false );
    const [ submitError, setSubmitError ] = useState<any>( null );

    useEffect( () => { api.getTemplateTtlRules().then( setTtlRules ).catch( () => { } ); }, [] );

    // Build a Meta template definition from the form state.
    const templateDef = useMemo( () => {
        const components: any[] = [];
        if ( headerFormat === 'TEXT' && headerText ) components.push( { type: 'HEADER', format: 'TEXT', text: headerText } );
        else if ( headerFormat !== 'NONE' && headerFormat !== 'TEXT' ) components.push( { type: 'HEADER', format: headerFormat } );
        const body: any = { type: 'BODY', text: bodyText };
        if ( /\{\{\s*1\s*\}\}/.test( bodyText ) && bodyExample ) body.example = { body_text: [ [ bodyExample ] ] };
        components.push( body );
        if ( offerEnabled && category === 'MARKETING' && !isOrderDetails ) components.push( { type: 'LIMITED_TIME_OFFER', limited_time_offer: { text: offerText, has_expiration: offerHasExpiration } } );
        if ( footerText ) components.push( { type: 'FOOTER', text: footerText } );
        // An order details template carries Meta's one fixed button and nothing else. The other
        // button state is kept, not cleared, so turning the option off restores it.
        const btns: any[] = isOrderDetails
            ? [ { type: 'ORDER_DETAILS', text: ORDER_DETAILS_BUTTON_TEXT } ]
            : buttons.map( b => ( { ...b } ) );
        if ( flowEnabled && flowName && !isOrderDetails ) btns.push( {
            type: 'FLOW', text: flowCtaText, flow_name: flowName, flow_action: flowAction,
            ...( flowAction === 'navigate' ? { navigate_screen: flowScreen } : {} ),
        } );
        if ( btns.length ) components.push( { type: 'BUTTONS', buttons: btns } );
        const def: any = { name, language, category, components };
        if ( isOrderDetails && category === 'MARKETING' ) def.display_format = ORDER_DETAILS_DISPLAY_FORMAT;
        if ( ttl !== '' ) def.message_send_ttl_seconds = Number( ttl );
        return def;
    }, [ name, language, category, isOrderDetails, headerFormat, headerText, bodyText, bodyExample, footerText, buttons, offerEnabled, offerText, offerHasExpiration, flowEnabled, flowName, flowAction, flowScreen, flowCtaText, ttl ] );

    const runValidate = useCallback( async () => {
        try { setResult( await api.validateTemplateDefinition( templateDef ) ); }
        catch ( e: any ) { toast.error( e?.message || 'Validation failed' ); }
    }, [ templateDef, toast ] );

    useEffect( () => scheduleRequest( () => { if ( step === STEPS.length - 1 ) runValidate(); } ), [ step, runValidate ] );

    const submit = async () => {
        const v = await api.validateTemplateDefinition( templateDef );
        setResult( v );
        if ( v && !v.ok ) { toast.error( 'Fix validation errors before submitting' ); return; }
        setSubmitting( true ); setSubmitError( null );
        try
        {
            const res = await api.createTemplate( { wabaId, templateDefinition: templateDef as any } );
            if ( res?.metaTemplateId ) toast.success( `Template submitted — ${res.templateStatus}` );
            else setSubmitError( res || 'Submit failed' );
        } catch ( e: any ) { setSubmitError( e?.message || 'Submit failed' ); }
        finally { setSubmitting( false ); }
    };

    const addButton = ( type: BtnType ) => setButtons( b => [ ...b, { type, text: '' } ] );
    const updateButton = ( i: number, patch: any ) => setButtons( b => b.map( ( x, j ) => j === i ? { ...x, ...patch } : x ) );
    const removeButton = ( i: number ) => setButtons( b => b.filter( ( _, j ) => j !== i ) );

    const content = (
        <div style={ { maxWidth: 900, margin: '0 auto', padding: 16 } }>
            { feedback }
            <SEO title="Template Builder" description="Build and validate WhatsApp message templates." noindex />
            <h1 style={ { fontSize: 22, fontWeight: 700, marginBottom: 4 } }>Template Builder</h1>
            <p style={ { color: '#777', fontSize: 'var(--text-sm)', marginBottom: 12 } }>Build, validate, and submit a WhatsApp template.</p>

            <div style={ { display: 'flex', gap: 4, borderBottom: '1px solid #e5e5e5', marginBottom: 16, flexWrap: 'wrap' } }>
                { STEPS.map( ( s, i ) => (
                    <Button variant="ghost" size="sm" key={ s } onClick={ () => setStep( i ) }>{ i + 1 }. { s }</Button>
                ) ) }
            </div>

            <div style={ { display: 'grid', gridTemplateColumns: '1fr 340px', gap: 20 } }>
                <div>
                    { step === 0 && (
                        <div>
                            <WabaSelector value={ wabaId } onChange={ setWabaId } />
                            <div style={ { marginTop: 10 } } />
                            <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span style={ lbl }>Name (lowercase_underscores)</span>
                            <input value={ name } onChange={ e => setName( e.target.value.toLowerCase().replace( /[^a-z0-9_]/g, '_' ) ) } placeholder="order_confirmation" data-public-ui="" data-public-neutral-placeholder="" /></label>
                            <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span style={ lbl }>Language</span>
                            <input value={ language } onChange={ e => setLanguage( e.target.value ) } data-public-ui="" /></label>
                            <label style={ lbl }>Category</label>
                            <Select ariaLabel="Category" value={ category } onChange={ v => setCategory( v ) }
                                options={ CATEGORY_OPTIONS } style={ selectLayout } />
                            <label style={ { ...lbl, display: 'flex', gap: 6, alignItems: 'center', minHeight: 'var(--tap-min, 44px)' } }>
                                <Checkbox checked={ isOrderDetails } disabled={ !orderDetailsAllowed }
                                    aria-describedby="order-details-hint"
                                    onChange={ e => setOrderDetailsChosen( e.target.checked ) } /> Order details message (Review and Pay)
                            </label>
                            <div id="order-details-hint" style={ hint }>
                                { !orderDetailsAllowed ? 'Order details messages are UTILITY or MARKETING templates, not AUTHENTICATION.' : ( <>
                                    Adds Meta&apos;s fixed { ORDER_DETAILS_BUTTON_TEXT } button. The bill and payment details are attached to each message, not stored in the template.
                                    { category === 'MARKETING'
                                        ? ` Submitted as MARKETING with display_format "${ ORDER_DETAILS_DISPLAY_FORMAT }".`
                                        : ' Keep the text factual: marketing content can get a UTILITY template recategorized.' }
                                    { ' ' }Customer payments still go out only on the server&apos;s approved payment template, from Pay Flow, Inbox or Commerce.
                                </> ) }
                            </div>
                        </div>
                    ) }
                    { step === 1 && (
                        <div>
                            <label style={ lbl }>Header format</label>
                            <Select ariaLabel="Header format" value={ headerFormat } onChange={ v => setHeaderFormat( v ) }
                                options={ HEADER_FORMAT_OPTIONS } style={ selectLayout } />
                            { headerFormat === 'TEXT' && ( <label data-public-integrated-field="">
                                <span style={ lbl }>Header text (≤60, ≤1 variable)</span>
                                <input data-public-ui="" value={ headerText } maxLength={ 60 } onChange={ e => setHeaderText( e.target.value ) } />
                            </label> ) }
                        </div>
                    ) }
                    { step === 2 && (
                        <div>
                            <label data-public-integrated-field=""><span style={ lbl }>Body text (≤1024). Use { '{{1}}' } for variables.</span>
                            <textarea rows={ 5 } value={ bodyText } maxLength={ 1024 } onChange={ e => setBodyText( e.target.value ) } data-public-ui="" /></label>
                            { /\{\{\s*1\s*\}\}/.test( bodyText ) && ( <label data-public-integrated-field="">
                                <span style={ lbl }>Example for { '{{1}}' }</span>
                                <input data-public-ui="" value={ bodyExample } onChange={ e => setBodyExample( e.target.value ) } />
                            </label> ) }
                        </div>
                    ) }
                    { step === 3 && (
                        <label data-public-integrated-field="">
                            <span style={ lbl }>Footer (≤60, no variables)</span>
                            <input value={ footerText } maxLength={ 60 } onChange={ e => setFooterText( e.target.value ) } data-public-ui="" />
                        </label>
                    ) }
                    { step === 4 && isOrderDetails && (
                        <div>
                            <div style={ { border: '1px solid #eee', borderRadius: 6, padding: 8, marginBottom: 8 } }>
                                <strong style={ { fontSize: 'var(--text-xs)' } }>ORDER_DETAILS</strong>
                                <div style={ { ...inp, background: '#f7f7f7', color: '#444' } }>{ ORDER_DETAILS_BUTTON_TEXT }</div>
                            </div>
                            <div style={ hint }>
                                Fixed by Meta: an order details template carries this one button.
                                { buttons.length > 0 && ' The other buttons you added are left out while Order details message is on.' }
                            </div>
                        </div>
                    ) }
                    { step === 4 && !isOrderDetails && (
                        <div>
                            <div style={ { display: 'flex', gap: 6, marginBottom: 10 } }>
                                { ( [ 'QUICK_REPLY', 'URL', 'PHONE_NUMBER', 'COPY_CODE' ] as BtnType[] ).map( t => (
                                    <Button variant="secondary" size="sm" key={ t } onClick={ () => addButton( t ) }>+ { t }</Button>
                                ) ) }
                            </div>
                            { buttons.map( ( b, i ) => (
                                <div key={ i } style={ { border: '1px solid #eee', borderRadius: 6, padding: 8, marginBottom: 8 } }>
                                    <div style={ { display: 'flex', justifyContent: 'space-between' } }>
                                        <strong style={ { fontSize: 'var(--text-xs)' } }>{ b.type }</strong>
                                        <Button variant="danger" size="sm" onClick={ () => removeButton( i ) }>remove</Button>
                                    </div>
                                    <input data-public-ui="" data-public-neutral-placeholder="" aria-label={ `Button ${ i + 1 } text` } placeholder="Button text (≤25)" maxLength={ 25 } value={ b.text } onChange={ e => updateButton( i, { text: e.target.value } ) } />
                                    { b.type === 'URL' && <input data-public-ui="" data-public-neutral-placeholder="" aria-label={ `Button ${ i + 1 } URL` } placeholder="https://…" value={ b.url || '' } onChange={ e => updateButton( i, { url: e.target.value } ) } /> }
                                    { b.type === 'PHONE_NUMBER' && <input data-public-ui="" data-public-neutral-placeholder="" aria-label={ `Button ${ i + 1 } phone number` } placeholder="+91…" value={ b.phone_number || '' } onChange={ e => updateButton( i, { phone_number: e.target.value } ) } /> }
                                    { b.type === 'COPY_CODE' && <input data-public-ui="" data-public-neutral-placeholder="" aria-label={ `Button ${ i + 1 } example code` } placeholder="Example code (≤20)" maxLength={ 20 } value={ b.example || '' } onChange={ e => updateButton( i, { example: e.target.value } ) } /> }
                                </div>
                            ) ) }
                        </div>
                    ) }
                    { step === 5 && (
                        <div>
                            { isOrderDetails ? (
                                <div style={ { fontSize: 'var(--text-sm)', color: '#666' } }>
                                    A limited-time offer cannot be combined with an order details message: it needs COPY_CODE and URL buttons.
                                </div>
                            ) : category !== 'MARKETING' ? (
                                <div style={ { fontSize: 'var(--text-sm)', color: '#777' } }>
                                    A limited-time offer is supported on MARKETING templates only. Change the category in step 1 to add one.
                                </div>
                            ) : ( <>
                                <label style={ { ...lbl, display: 'flex', gap: 6, alignItems: 'center' } }>
                                    <Checkbox checked={ offerEnabled } onChange={ e => setOfferEnabled( e.target.checked ) } /> Add a limited-time offer
                                </label>
                                { offerEnabled && ( <div style={ { marginTop: 8 } }>
                                    <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span style={ lbl }>Offer text ({ offerText.length }/{ LTO_TEXT_MAX })</span>
                                    <input value={ offerText } onChange={ e => setOfferText( e.target.value ) } placeholder="Expiring offer!" data-public-ui="" data-public-neutral-placeholder="" /></label>
                                    <label style={ { ...lbl, display: 'flex', gap: 6, alignItems: 'center' } }>
                                        <Checkbox checked={ offerHasExpiration } onChange={ e => setOfferHasExpiration( e.target.checked ) } /> Show a countdown (has_expiration)
                                    </label>
                                    <div style={ { fontSize: 'var(--text-xs)', color: '#888', marginTop: 10, lineHeight: 1.5 } }>
                                        The header must be an IMAGE or VIDEO, and the template needs both a COPY_CODE and a URL button.
                                        The offer code is a coupon string, not a payment — and the expiry is sent per message, not stored on the template.
                                    </div>
                                </div> ) }
                            </> ) }
                        </div>
                    ) }
                    { step === 6 && isOrderDetails && (
                        <div style={ { fontSize: 'var(--text-sm)', color: '#666' } }>
                            A Flow button cannot be added to an order details message.
                        </div>
                    ) }
                    { step === 6 && !isOrderDetails && (
                        <div>
                            <label style={ { ...lbl, display: 'flex', gap: 6, alignItems: 'center' } }>
                                <Checkbox checked={ flowEnabled } onChange={ e => setFlowEnabled( e.target.checked ) } /> Add a Flow button
                            </label>
                            { flowEnabled && ( <div style={ { marginTop: 8 } }>
                                <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span style={ lbl }>Flow name</span>
                                <input value={ flowName } onChange={ e => setFlowName( e.target.value ) } placeholder="lead-generation-flow" data-public-ui="" data-public-neutral-placeholder="" /></label>
                                <label data-public-integrated-field="" style={ { marginBottom: 10 } }><span style={ lbl }>CTA text</span>
                                <input value={ flowCtaText } onChange={ e => setFlowCtaText( e.target.value ) } data-public-ui="" /></label>
                                <label style={ lbl }>Flow action</label>
                                <Select ariaLabel="Flow action" value={ flowAction }
                                    onChange={ v => setFlowAction( v === 'navigate' ? 'navigate' : 'data_exchange' ) }
                                    options={ FLOW_ACTION_OPTIONS } />
                                { flowAction === 'navigate' && ( <label data-public-integrated-field="">
                                    <span style={ lbl }>Navigate screen</span>
                                    <input data-public-ui="" value={ flowScreen } onChange={ e => setFlowScreen( e.target.value ) } />
                                </label> ) }
                                <p style={ hint }>Data exchange starts with INIT. Sending still requires an authorized Flow token from the server.</p>
                            </div> ) }
                        </div>
                    ) }
                    { step === 7 && (
                        <div>
                            <label data-public-integrated-field=""><span style={ lbl }>TTL seconds (message_send_ttl_seconds)</span>
                            <input type="number" value={ ttl } onChange={ e => setTtl( e.target.value === '' ? '' : Number( e.target.value ) ) } placeholder="e.g. 43200" data-public-ui="" data-public-neutral-placeholder="" /></label>
                            { ttlRules && ttlRules.categories[ category ] && (
                                <div style={ { fontSize: 'var(--text-xs)', color: '#888' } }>{ ttlRules.categories[ category ].description }</div>
                            ) }
                        </div>
                    ) }
                    { step === 8 && (
                        <div>
                            <ValidationErrorList errors={ result?.errors } />
                            <WarningList warnings={ result?.warnings } />
                            <CurlPreview spec={ { method: 'POST', url: 'https://graph.facebook.com/v27.0/{WABA_ID}/message_templates', body: templateDef } } />
                            <RawJsonDrawer data={ templateDef } label="Template JSON payload" defaultOpen />
                            { submitError && <MetaErrorPanel error={ submitError } /> }
                            <Button variant="primary" size="md" style={ { marginTop: 12 } } onClick={ submit } disabled={ submitting || ( result ? !result.ok : false ) }>
                                { submitting ? 'Submitting…' : 'Submit to Meta' }
                            </Button>
                        </div>
                    ) }

                    <div style={ { display: 'flex', justifyContent: 'space-between', marginTop: 16 } }>
                        <Button variant="ghost" size="sm" onClick={ () => setStep( s => Math.max( 0, s - 1 ) ) } disabled={ step === 0 }>← Back</Button>
                        <Button variant="secondary" size="sm" onClick={ () => setStep( s => Math.min( STEPS.length - 1, s + 1 ) ) } disabled={ step === STEPS.length - 1 }>Next →</Button>
                    </div>
                </div>

                <div>
                    <div style={ { fontSize: 'var(--text-xs)', fontWeight: 600, color: '#444', marginBottom: 6 } }>Live preview</div>
                    <TemplatePreviewCard template={ { ...templateDef, components: templateDef.components } as any } />
                </div>
            </div>
        </div>
    );

    if ( embedded ) return content;
    return <Layout user={ user } onSignOut={ signOut }>{ content }</Layout>;
};


export default TemplateBuilder;
