/**
 * Customer file collection: verify over WhatsApp, pay, download.
 *
 * Design
 * ------
 * Home is the typography source of truth. Exact-file Vault uses a compact, static
 * RotatingHero, an accessible ownership/status summary, and one clear primary action.
 * The file stays on the canonical 560px public-copy measure. Only presentation changes
 * here; all checkout, entitlement and download decisions remain server-owned.
 *
 * Route ownership
 * ---------------
 * /vault/?file=<id> is the one customer download route. This component is mounted only by that
 * exact-file Vault surface and always scopes the authenticated view to the named file.
 * /get/ is not a second file-collection page; the /get/<*> namespace remains reserved for
 * media delivery through CloudFront.
 *
 * It also has to be in the public allowlist in `_app.tsx`. Without that entry it
 * renders the staff Authenticator at HTTP 200 - which is how it shipped the first
 * time.
 *
 * The trust model, which is the whole point
 * -----------------------------------------
 * Nothing on this page can grant access. For UNPAID, the browser names only this
 * exact fileId to secure-files under the customer session. The backend re-proves
 * ownership and entitlement state before handing off to verified payment rails.
 * ProductsTable pricing, GST/fees, PaymentAttempt/PAYREF and Meta ORDER_DETAILS stay server-owned.
 * An OPEN/READY entitlement enables the Download action.
 *
 * Customer-facing states
 * ----------------------
 * UNPAID can enter website checkout. OPEN/READY show Download;
 * PAID_UNVERIFIED awaits verification. Missing, revoked or EXPIRED links
 * navigate Home after owner-scoped verification, never displaying a temporary
 * status or payment action. The backend remains authoritative.
 */

import React, { useCallback, useEffect, useState } from 'react';
import ActionGlyph from '../ui/ActionGlyph';
import Spinner from '../ui/Spinner';
import { FieldGlyph } from '../ui/FieldFeedback';
import { Icons as ActionIcons } from '../ui/Button';
import Link from 'next/link';
import SEO from '../SEO';
import RotatingHero from '../RotatingHero';
import CustomerVaultChrome from '../public/CustomerVaultChrome';
import { publicActionText, publicApiFailureText } from '../../lib/publicActionNotices';
import type { CycleWord } from '../RotatingHero';
import { homeHeroWords } from '../../lib/publicHeroRotation';
import * as api from '../../api/client';
import type { SecureFile, SecureFileAccessState } from '../../api/client';
import { fetchServicePrices, rupeesFromPaise } from '../../lib/servicePricing';
import { restoreSession, clearSession, getSession } from '../../lib/customerAuth';
import { serviceByKind } from '../../config/services';
import { postRequestIntent } from '../../lib/serviceRequests';
import { setServiceLine, serviceIntentFor, toLineItems, readCart, isServiceItem, basketFingerprint } from '../../lib/cart';
import { discardBasketToken } from '../../lib/whatsappBasket';
import { rememberVaultCheckoutReturn } from '../../lib/vaultCheckoutReturn';

function formatBytes ( bytes: number ): string {
    if ( !bytes ) return '0 B';
    const units = [ 'B', 'KB', 'MB', 'GB' ];
    const i = Math.min( Math.floor( Math.log( bytes ) / Math.log( 1024 ) ), units.length - 1 );
    return `${( bytes / Math.pow( 1024, i ) ).toFixed( i === 0 ? 0 : 1 )} ${units[ i ]}`;
}

/** The server's access state, or what an older backend's fields imply. */
function accessStateOf ( file: SecureFile ): SecureFileAccessState {
    if ( file.accessState ) return file.accessState;
    // No server state: a paid id alone does not prove the file is ready to open, so say the
    // payment is confirming (never offered checkout again) rather than READY.
    return file.paidEntitlementId || file.paidGrantId ? 'PAID_UNVERIFIED' : 'UNPAID';
}

/** An owner-verified expired Vault file returns Home, never Contact or Orders. */
function expiredVaultFile ( file: SecureFile ): boolean {
    const state = accessStateOf( file );
    if ( state === 'EXPIRED' ) return true;
    const endsAt = Number( file.accessWindowEndsAt || 0 );
    return ( state === 'OPEN' || state === 'READY' )
        && Number.isFinite( endsAt ) && endsAt > 0 && endsAt * 1000 <= Date.now();
}

/** "26 Oct 2026, 4:30 pm" in the reader's locale, or '' when there is no window end. */
function windowEndLabel ( epochSeconds?: number ): string {
    if ( !epochSeconds ) return '';
    try
    {
        return new Date( epochSeconds * 1000 ).toLocaleString( undefined, { dateStyle: 'medium', timeStyle: 'short' } );
    } catch
    {
        return '';
    }
}

/** Home-style rotating keywords; each completes the phrase "Your secure ...". */
const GET_WORDS: CycleWord[] = homeHeroWords( ['document', 'file', 'download', 'access'] );

function fileStatusLabel ( state: SecureFileAccessState ): string {
    switch ( state ) {
        case 'OPEN': return '';
        case 'READY': return 'Payment verified';
        case 'PAID_UNVERIFIED': return 'Confirming paid access';
        case 'UNPAID': return 'Payment required';
        case 'EXPIRED': return 'Download disabled';
        default: return 'Access unavailable';
    }
}

const VAULT_AUTH_RETURN_FILE_KEY = 'wecare.vault.authReturnFile';
const VAULT_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

type Stage = 'loading' | 'files';

interface FilesPageProps {
    /** Canonical Vault deep-link target. Ownership is still proven server-side. */
    targetFileId: string;
}

/** `label` is the short, visible text the failed action shows on its own button (no inline notice). */
type FileFeedback = { kind: 'status' | 'error'; message: string; source: 'download' | 'website' | 'whatsapp'; label?: string; reviewCart?: boolean };

/* /vault bypasses _app's protected ConfirmProvider and its public chrome
   on purpose. The provider lives inside this exact-file page, so ownership
   checks and silent redirects still work, and address approval cannot crash
   with "useConfirm must be used within a ConfirmProvider". */
export default function FilesPage ( { targetFileId }: FilesPageProps ) {
    return (
        <VaultFileContent targetFileId={ targetFileId } />
    );
}

function VaultFileContent ( { targetFileId }: FilesPageProps ) {
    const [ stage, setStage ] = useState<Stage>( 'loading' );
    const [ error, setError ] = useState( '' );

    const [ files, setFiles ] = useState<SecureFile[]>( [] );
    // Display-only preview from the ProductsTable-backed pricing endpoint. The native payment
    // backend re-prices independently before it creates any payment attempt.
    const [ payablePrice, setPayablePrice ] = useState<number | null>( null );
    const [ vaultLinePrice, setVaultLinePrice ] = useState<number | null>( null );
    const [ working, setWorking ] = useState<string>( '' );
    const [ fileFeedback, setFileFeedback ] = useState<Record<string, FileFeedback>>( {} );
    // Used only to hide the Download action exactly when the local window reaches its cutoff.
    // Server-side access checks remain authoritative.
    const [ nowSeconds, setNowSeconds ] = useState( () => Math.floor( Date.now() / 1000 ) );

    const redirectToAuth = useCallback( (): void => {
        if ( targetFileId && VAULT_FILE_ID_PATTERN.test( targetFileId ) )
        {
            try
            {
                window.sessionStorage.setItem( VAULT_AUTH_RETURN_FILE_KEY, targetFileId );
            } catch
            {
                // Same-tab storage is best-effort. Ownership still has to pass on the server.
            }
        }
        window.location.replace( `/auth?return=${ encodeURIComponent( '/vault/' ) }` );
    }, [ targetFileId ] );

    const loadFiles = useCallback( async () => {
        const result = await api.getMySecureFile( targetFileId );
        if ( result.ok )
        {
            const ownedFiles = result.data.files || [];
            const visibleFiles = targetFileId
                ? ownedFiles.filter( file => file.fileId === targetFileId && file.status === 'active' )
                : ownedFiles;
            if ( targetFileId && ( visibleFiles.length === 0 || visibleFiles.some( expiredVaultFile ) ) ) {
                // Check only after an authenticated owner-scoped read. Missing,
                // revoked and expired file links all return directly to Home.
                window.location.replace( '/' );
                return;
            }
            setFiles( visibleFiles );
            setStage( 'files' );
            setError( '' );
        } else if ( result.failure.status === 401 )
        {
            clearSession();
            redirectToAuth();
            return;
        } else if ( result.failure.status === 404 )
        {
            // The server deliberately treats missing, revoked and foreign files alike.
            window.location.replace( '/' );
            return;
        } else
        {
            setError( publicApiFailureText( result.failure.status ) );
        }
    }, [ targetFileId, redirectToAuth ] );

    // Fetch prices only after the owned file is verified; invalid and expired links
    // must not start a second background API request while navigating Home.
    useEffect( () => {
        if ( stage !== 'files' ) return;
        let active = true;
        void fetchServicePrices().then( prices => {
            if ( !active ) return;
            const vault = prices.vault;
            setPayablePrice(
                vault?.available && vault.breakdown
                    ? vault.breakdown.totalPayablePaise
                    : null
            );
            setVaultLinePrice( vault?.available && vault.breakdown ? vault.paise : null );
        } );
        return () => { active = false; };
    }, [ stage ] );

    // /auth is the only customer sign-in surface. Exact-file /vault/?file= links restore a
    // server-owned customer session here; when none exists, the file id is kept in same-tab
    // storage and /auth returns to /vault/, which restores the exact file query.
    useEffect( () => {
        let active = true;
        void restoreSession()
            .then( restored => {
                if ( !active ) return null;
                if ( !restored )
                {
                    redirectToAuth();
                    return null;
                }
                return api.getMySecureFile( targetFileId );
            } )
            .then( result => {
                if ( !active || !result ) return;
                if ( result.ok )
                {
                    const ownedFiles = result.data.files || [];
                    const visibleFiles = targetFileId
                        ? ownedFiles.filter( file => file.fileId === targetFileId && file.status === 'active' )
                        : ownedFiles;
                    if ( targetFileId && ( visibleFiles.length === 0
                        || visibleFiles.some( expiredVaultFile ) ) )
                    {
                        // Missing, revoked or expired: never prompt for a
                        // fresh payment or disclose a file's existence.
                        window.location.replace( '/' );
                        return;
                    }
                    setFiles( visibleFiles );
                    setStage( 'files' );
                    setError( '' );
                } else if ( result.failure.status === 401 )
                {
                    clearSession();
                    redirectToAuth();
                } else if ( result.failure.status === 404 )
                {
                    // No file existence leak to another customer or to revoked links.
                    window.location.replace( '/' );
                } else
                {
                    setError( publicApiFailureText( result.failure.status ) );
                }
            } )
            .catch( () => {
                if ( active ) setError( 'Sign-in is temporarily unavailable. Please try again.' );
            } );
        return () => { active = false; };
    }, [ targetFileId, redirectToAuth ] );

    // Refresh owner-verified paid access while the entitlement is reconciling.
    useEffect( () => {
        const reconciling = files.some( file => accessStateOf( file ) === 'PAID_UNVERIFIED' );
        if ( stage !== 'files' || !reconciling ) return;

        let active = true;
        const refresh = () => {
            if ( active ) void loadFiles();
        };
        const interval = window.setInterval( refresh, 5000 );
        window.addEventListener( 'focus', refresh );

        return () => {
            active = false;
            window.clearInterval( interval );
            window.removeEventListener( 'focus', refresh );
        };
    }, [ stage, files, loadFiles ] );

    // Switch an already-open page to the expired state at the paid cutoff, including mobile
    // tabs resumed later. A server refresh confirms the authoritative state.
    useEffect( () => {
        if ( stage !== 'files' ) return;
        const refresh = () => {
            if ( files.some( expiredVaultFile ) ) {
                window.location.replace( '/' );
                return;
            }
            setNowSeconds( Math.floor( Date.now() / 1000 ) );
            void loadFiles();
        };
        const nowMs = Date.now();
        const upcomingEnds = files
            .filter( file => accessStateOf( file ) === 'OPEN'
                && ( file.accessWindowEndsAt || 0 ) * 1000 > nowMs )
            .map( file => Number( file.accessWindowEndsAt ) * 1000 );
        const nextExpiryMs = upcomingEnds.length ? Math.min( ...upcomingEnds ) : null;
        const timer = nextExpiryMs === null
            ? null
            : window.setTimeout( refresh, Math.max( 0, nextExpiryMs - nowMs + 50 ) );
        window.addEventListener( 'focus', refresh );
        return () => {
            if ( timer !== null ) window.clearTimeout( timer );
            window.removeEventListener( 'focus', refresh );
        };
    }, [ stage, files, loadFiles ] );

    const handleDownload = async ( file: SecureFile ) => {
        const accessId = file.paidEntitlementId || file.paidGrantId;
        const feedback = ( kind: FileFeedback['kind'], message: string ) => {
            setFileFeedback( current => ( { ...current, [ file.fileId ]: { kind, message, source: 'download', label: kind === 'error' ? 'Download failed, try again' : undefined } } ) );
        };
        if ( !accessId )
        {
            feedback( 'error', publicActionText( 'blocked' ) );
            return;
        }
        setWorking( file.fileId );
        setFileFeedback( current => {
            const next = { ...current };
            delete next[ file.fileId ];
            return next;
        } );
        try
        {
            const result = await api.redeemSecureFileDownload( file.fileId, accessId );
            if ( !result.ok )
            {
                const code = result.failure.code;
                if ( result.failure.status === 401 )
                {
                    clearSession();
                    setFiles( [] );
                    redirectToAuth();
                    return;
                }
                if ( code === 'ACCESS_WINDOW_CLOSED' )
                {
                    // The server confirmed the access window is over.
                    // Return to Home; do not show a stale Vault download action.
                    window.location.replace( '/' );
                    return;
                }
                feedback(
                    'error',
                    code === 'NOT_REGISTERED'
                        ? publicActionText( 'blocked' )
                        : code === 'ACCESS_NOT_AUTHORIZED'
                            ? 'We could not confirm paid access for this file. If you already paid, do not pay again.'
                            : publicApiFailureText( result.failure.status )
                );
                return;
            }
            if ( !result.data.downloadUrl )
            {
                feedback( 'error', publicActionText( 'failure' ) );
                return;
            }
            // Only the approved private S3 bucket is a valid transport destination.
            let destination: URL;
            try { destination = new URL( result.data.downloadUrl ); }
            catch {
                feedback( 'error', publicActionText( 'failure' ) );
                return;
            }
            // SigV4 in us-east-1 legitimately uses either regional or legacy
            // virtual-hosted S3 endpoint. Allow only these exact bucket hostnames.
            const approvedS3Hosts = new Set( [
                'wecare-digital-get.s3.us-east-1.amazonaws.com',
                'wecare-digital-get.s3.amazonaws.com',
            ] );
            if ( destination.protocol !== 'https:' || destination.port || destination.username
                || destination.password || !approvedS3Hosts.has( destination.hostname ) ) {
                feedback( 'error', 'The file was not hosted at the expected secure location. Please contact support.' );
                return;
            }
            window.location.assign( destination.href );
        } catch
        {
            feedback( 'error', publicActionText( 'failure' ) );
        } finally
        {
            setWorking( '' );
        }
    };

    const handleWebsiteCheckout = async ( file: SecureFile ) => {
        const state = accessStateOf( file );
        if ( state !== 'UNPAID' ) return;
        const service = serviceByKind( 'VAULT' );
        if ( !service || !vaultLinePrice ) {
            setFileFeedback( current => ( { ...current, [ file.fileId ]: {
                kind: 'error', source: 'website', label: 'Price unavailable, try later', message: 'The current Vault price is unavailable. Nothing has been charged.',
            } } ) );
            return;
        }
        // The Vault/Drop Docs pricing contract is for a single service line.
        // Do not silently replace a customer's shopping basket, and never
        // apply the file-service GST/handling quote to unrelated merchandise.
        if ( readCart().some( item => !isServiceItem( item )
            || item.productId !== service.productId || item.variantId !== service.variantId ) ) {
            setFileFeedback( current => ( { ...current, [ file.fileId ]: {
                kind: 'error', source: 'website', label: 'Cart has other items, review cart', reviewCart: true,
                message: 'Other items are already in your cart. Complete or remove those items before adding Vault access. Your shopping cart has not been changed.',
            } } ) );
            return;
        }
        setWorking( file.fileId );
        try {
            const before = basketFingerprint();
            const session = getSession() || await restoreSession();
            if ( !session ) {
                redirectToAuth();
                return;
            }
            // Bind exactly THIS owner-verified Vault file to a pre-payment service
            // intent. The checkout verifies the same entitlement again before Razorpay.
            const response = await postRequestIntent(
                session.accessToken, 'VAULT', undefined, file.fileId,
            );
            if ( response.kind === 'expired' ) {
                clearSession();
                redirectToAuth();
                return;
            }
            if ( response.kind !== 'ok' || response.intent.variantId !== service.variantId ) {
                const message = response.kind === 'refused'
                    ? response.message
                    : response.kind === 'rate'
                        ? publicActionText( 'blocked' )
                        : 'We could not verify this file for website payment. Nothing has been charged.';
                setFileFeedback( current => ( { ...current, [ file.fileId ]: { kind: 'error', source: 'website', label: 'Could not verify, try again', message } } ) );
                if ( response.kind === 'refused' ) void loadFiles();
                return;
            }
            // Do not overwrite a cart or file selection that changed while
            // the authenticated service-intent request was in flight.
            const files = new URLSearchParams( window.location.search ).getAll( 'file' );
            if ( files.length !== 1 || files[0] !== file.fileId || basketFingerprint() !== before ) {
                setFileFeedback( current => ( { ...current, [ file.fileId ]: {
                    kind: 'error', source: 'website', label: 'Cart changed, retry checkout', message: 'Your cart or file selection changed. Review it again before paying.',
                } } ) );
                return;
            }
            const cart = setServiceLine( service.variantId, response.intent.intentId, vaultLinePrice );
            const lineItems = toLineItems( cart );
            const bound = serviceIntentFor( lineItems ) === response.intent.intentId
                && cart.some( item => item.productId === service.productId && item.variantId === service.variantId );
            if ( !bound ) {
                setFileFeedback( current => ( { ...current, [ file.fileId ]: {
                    kind: 'error', source: 'website', label: 'Checkout not started, try again',
                    message: 'Your cart could not preserve the verified Vault file selection. No payment was started.',
                } } ) );
                return;
            }
            // Same-tab, non-authoritative link for the success/status screen to offer.
            // File access still requires authenticated exact-file authorization.
            discardBasketToken();
            rememberVaultCheckoutReturn( file.fileId, basketFingerprint( lineItems ) );
            window.location.assign( '/checkout/' );
        } catch {
            setFileFeedback( current => ( { ...current, [ file.fileId ]: {
                kind: 'error', source: 'website', label: 'Checkout failed, try again',
                message: 'Website checkout could not be prepared. Nothing has been charged. Try again.',
            } } ) );
        } finally {
            setWorking( '' );
        }
    };


    // Shared spinner only during identity and ownership lookup. Only a verified, active file
    // may render the Vault hero. Failed requests present a retry action, not a notice.
    // The shared header/footer/support shell must not flash during redirects.
    // Shared progress only: no header, footer, support widget or notice region, so a redirect
    // never flashes the page shell. The spinner is decorative; main is aria-busy.
    if ( stage === 'loading' && !error ) return (
        <main className="sf-booting" aria-busy="true" aria-label="Vault">
            <Spinner size="lg" tone="brand" />
            <style jsx>{ `.sf-booting{min-block-size:60vh;display:grid;place-items:center;font-family:var(--font-sans)}` }</style>
        </main>
    );

    return (
        <CustomerVaultChrome>
            {/* noindex: a personal collection point, not a marketing page. There is
                nothing here for a crawler, and an indexed URL inviting a phone number
                is a phishing template waiting to be copied. */}
            <SEO
                title="Your files"
                description="Collect files shared with you by WECARE.DIGITAL"
                noindex
            />

            {/* THE HOME PAGE'S TOP SECTION, on owner instruction. This page previously opened
                straight into a bordered panel with no hero, which is why it read as a different
                site from the former customer sign-in page, which already sat on RotatingHero. The hero is
                the shared component rather than a copy of its markup, so the "animate as one
                family" guarantee holds (tools/browser/animcheck.js asserts the family shares one
                computed transition set) and this surface cannot drift from the other fifteen.

                NOT SUBORDINATE: the hero owns the page's single <main> landmark and its single
                <h1>, and the panel below is its child. The former <main className="sf-shell"> and
                <h1 className="sf-title"> are therefore GONE - keeping either would produce two
                mains and two h1s, which fails htmlcheck's MANY-MAIN and H1-MANY at once. The
                document-access heading is an <h2> inside the panel, while the file name
                is its subordinate <h3>. No duplicate page landmark is introduced.

                The contextual Vault eyebrow identifies this file-access journey without
                repeating the header's company name. */}
            <RotatingHero
              badgeLabel="Vault"
                frame="Your secure"
                words={ GET_WORDS }
                sub="Check the status and choose your next step."
                ariaLabel="Your secure document"
                mobileFoundation
                compact
            >
                <div className="sf-card">
                    <div className="sf-card-overview">
                        <span className="sf-vault-icon" aria-hidden="true">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="5" y="10" width="14" height="11" rx="2" />
                                <path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v2" />
                            </svg>
                        </span>
                        <div className="sf-card-overview-copy">
                            <p className="sf-card-kicker">PRIVATE VAULT</p>
                            <h2 className="sf-card-title">Shared with you</h2>
                        </div>
                    </div>
                    { stage === 'loading' && error && (
                        <div className="sf-load-error">
                            <button type="button" className="sf-file-action-button sf-secondary-btn" data-wc-action="secondary"
                                onClick={ () => { window.location.reload(); } }
                                aria-label={ error ? 'Retry file access. ' + error : 'Retry file access' }><span>Try again</span><ActionGlyph><ActionIcons.refresh size={ 18 } /></ActionGlyph></button>
                        </div>
                    ) }
                    { stage === 'files' && (
                        <div className="sf-form">
                            { files.length === 0 && (
                                <div className="sf-empty-state">
                                    <Link className="sf-back-link" data-wc-action="secondary" data-wc-action-arrow="" href="/orders/">Back to Orders</Link>
                                </div>
                            ) }

                            { files.map( file => {
                                const serverState = accessStateOf( file );
                                const state = serverState === 'OPEN' && !!file.accessWindowEndsAt
                                    && nowSeconds >= file.accessWindowEndsAt ? 'EXPIRED' : serverState;
                                const isPaid = state === 'OPEN' || state === 'READY';
                                const ends = state === 'OPEN' ? windowEndLabel( file.accessWindowEndsAt ) : '';
                                const feedback = fileFeedback[ file.fileId ];
                                const downloadFailed = feedback?.source === 'download' && feedback.kind === 'error';
                                const checkoutFailed = feedback?.source === 'website' && feedback.kind === 'error';

                                return (
                                    <div key={ file.fileId } className="sf-file" data-wc-no-translate="true">
                                        <div className="sf-file-head">
                                            <span className="sf-file-icon" aria-hidden="true">
                                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
                                                    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                                                    <path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Z" />
                                                    <path d="M13 3v7h7M8 15h8M8 18h5" />
                                                </svg>
                                            </span>
                                            <div className="sf-file-copy">
                                                <h3 className="sf-file-name">{ file.displayName }</h3>
                                                <div className="sf-file-meta">
                                                    { formatBytes( file.sizeBytes ) }
                                                    { file.contentType === 'application/pdf' ? ' · PDF' : '' }
                                                    { file.downloadCount > 0
                                                        && ` · downloaded ${ file.downloadCount } time${ file.downloadCount === 1 ? '' : 's' }` }
                                                    { state === 'OPEN' && ends && ` · Access expires ${ ends }` }
                                                </div>
                                            </div>
                                        </div>
                                        <div className="sf-file-divider" aria-hidden="true" />

                                        { isPaid ? (
                                            <>
                                                <div className="sf-file-action">
                                                    <button
                                                        type="button"
                                                        className="sf-file-action-button sf-download-button" data-wc-action="secondary"
                                                        data-wc-action-status={ downloadFailed ? 'failed' : undefined }
                                                        onClick={ () => { void handleDownload( file ); } }
                                                        disabled={ working === file.fileId }
                                                        aria-busy={ working === file.fileId }
                                                        title={ downloadFailed ? feedback?.message : undefined }
                                                        aria-label={ feedback?.source === 'download' && feedback.kind === 'error'
                                                            ? ( feedback.label || 'Download failed, try again' ) + '. ' + feedback.message
                                                            : state === 'READY'
                                                                ? 'Payment verified. Your 24-hour access begins with your first download. Download file.'
                                                                : 'Download file' }
                                                    >
                                                        <span>{ working === file.fileId ? 'Preparing…'
                                                            : downloadFailed
                                                                ? ( feedback?.label || 'Download failed, try again' ) : 'Download' }</span>
                                                        { downloadFailed && working !== file.fileId
                                                            ? <span data-wc-action-glyph="" aria-hidden="true"><FieldGlyph state="invalid" /></span>
                                                            : <ActionGlyph busy={ working === file.fileId }><ActionIcons.download size={ 18 } /></ActionGlyph> }
                                                    </button>
                                                </div>
                                            </>
                                        ) : state === 'EXPIRED' ? (
                                            <div className="sf-file-action">
                                                <button type="button"
                                                    className="sf-file-action-button sf-download-button sf-expired-button" data-wc-action="secondary" data-wc-action-arrow=""
                                                    disabled>
                                                    { fileStatusLabel( state ) }
                                                </button>
                                            </div>
                                        ) : state === 'PAID_UNVERIFIED' ? (
                                            <div className="sf-file-action">
                                                <button type="button" className="sf-file-action-button sf-download-button" data-wc-action="secondary" data-wc-action-arrow=""
                                                    disabled aria-label="Payment recorded. Confirming access. No additional payment is needed.">
                                                    { fileStatusLabel( state ) }
                                                </button>
                                            </div>
                                        ) : state === 'UNPAID' ? (
                                            <>
                                                    <div className="sf-payment-options" role="group" aria-label={ fileStatusLabel( state ) + '. Vault payment options' }>
                                                        <p className="sf-payment-lead">
                                                            Unlock this private file for 24 hours.
                                                        </p>
                                                        <p className="sf-payment-total">
                                                            { payablePrice !== null
                                                                ? 'Estimated total: ₹' + rupeesFromPaise( payablePrice )
                                                                    + '. Final total and tax are calculated at checkout.'
                                                                : 'Price unavailable. Please check again later.' }
                                                        </p>
                                                        <div className="sf-payment-option sf-payment-option-primary">
                                                            <div className="sf-payment-choice-head">
                                                                <strong>Checkout</strong>
                                                                { vaultLinePrice !== null && <span className="sf-choice-tag">Recommended</span> }
                                                            </div>
                                                            <span>Review the final amount before paying.</span>
                                                            <button type="button" className="sf-file-action-button" data-wc-action="primary" data-wc-action-arrow=""
                                                                data-wc-action-status={ checkoutFailed ? 'failed' : undefined }
                                                                onClick={ () => {
                                                                    // A cart conflict cannot clear itself on retry, so send the customer to the cart.
                                                                    if ( checkoutFailed && feedback?.reviewCart ) { window.location.assign( '/checkout/' ); return; }
                                                                    void handleWebsiteCheckout( file );
                                                                } }
                                                                disabled={ working === file.fileId || vaultLinePrice === null }
                                                                aria-busy={ working === file.fileId }
                                                                title={ checkoutFailed ? feedback?.message : undefined }
                                                                aria-label={ feedback?.source === 'website' && feedback.kind === 'error'
                                                                    ? ( feedback.label || 'Checkout failed, try again' ) + '. ' + feedback.message
                                                                    : undefined }>
                                                                { working === file.fileId ? 'Preparing cart…'
                                                                    : payablePrice === null ? 'Price unavailable'
                                                                        : checkoutFailed ? ( feedback?.label || 'Checkout failed, try again' )
                                                                            : 'Continue to checkout' }
                                                            </button>
                                                        </div>
                                                    </div>
                                            </>
                                        ) : null }
                                    </div>
                                );
                            } ) }

                        </div>
                    ) }
                </div>

            </RotatingHero>

            <style jsx>{ `
                /* NO .sf-shell ANY MORE, and no header offset here.

                   This page used to render its own <main className="sf-shell"> and pad the top by
                   calc(108px + 48px) to clear the fixed header. RotatingHero now owns the <main>
                   and the page measure, and it already handles the header offset for all sixteen
                   surfaces built on it - so repeating the padding here would double it and push
                   the panel half a screen down. The panel is simply the hero's child now.

                   The former min-height:100vh remains absent: CustomerVaultChrome now
                   renders the shared header, policy, Stay connected, footer and support widget
                   after Vault's ownership lookup. A full-viewport panel would push that footer down. */

                /* /auth is the one sign-in screen. After it returns here, Vault uses the same
                   card language: 560px measure, lime top rule, 24px radius and quiet lift. */
                .sf-card{
                  width:100%;max-width:560px;margin:0;padding:clamp(28px,4vw,36px) clamp(24px,4.5vw,40px) clamp(30px,4.5vw,40px);
                  border:1px solid var(--public-hairline);border-top:4px solid var(--public-brand-lime);
                  border-radius:24px;background:var(--public-bg);box-shadow:0 14px 38px rgba(0,0,0,.08);
                  box-sizing:border-box;margin-top:-16px;
                }
                .sf-card-overview{display:flex;align-items:center;gap:14px;padding-bottom:20px;margin-bottom:24px;
                  border-bottom:1px solid var(--public-hairline)}
                .sf-vault-icon{display:grid;place-items:center;flex:0 0 auto;width:50px;height:50px;
                  border-radius:16px;background:var(--public-lime-tint);color:var(--public-brand-green)}
                .sf-card-overview-copy{min-width:0;flex:1}
                .sf-card-kicker{margin:0 0 4px;font-size:11px;letter-spacing:.13em;font-weight:800;
                  color:var(--public-brand-green)}
                .sf-card-title{margin:0;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);
                  letter-spacing:var(--public-card-tracking);color:var(--public-heading)}
                .sf-load-error{display:grid;gap:12px;width:100%;padding-top:8px}
                .sf-load-error .sf-file-action-button{min-width:140px;justify-content:center}
                .sf-form{display:block}

                /* The auth-inspired outer card owns the surface; the exact file is its content,
                   not a second nested card. */
                .sf-file{padding:0;margin:0;background:transparent;border:0;border-radius:0;box-shadow:none}
                .sf-file-head{display:flex;gap:14px;align-items:flex-start}
                .sf-file-icon{
                  width:46px;height:46px;border-radius:13px;background:var(--public-lime-tint);
                  color:var(--public-brand-green);display:flex;align-items:center;justify-content:center;flex:0 0 auto;
                }
                .sf-file-copy{min-width:0;flex:1}
                .sf-file-name{
                  margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);
                  line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);
                  color:var(--public-heading);overflow-wrap:anywhere;
                }
                .sf-file-meta{
                  margin:8px 0 0;font-size:var(--public-supporting-size);line-height:1.4;color:var(--public-muted);
                }
                .sf-file-divider{height:1px;background:var(--public-hairline);margin:22px 0}
                .sf-file-action{margin-top:22px}
                .sf-file-divider + .sf-file-action{margin-top:0}
                .sf-file-action-button{width:max-content;max-width:100%}
                .sf-expired-button:disabled{opacity:1;cursor:not-allowed}
                .sf-payment-options{display:grid;gap:12px;min-width:0}
                .sf-payment-lead{margin:0 0 3px;font-size:var(--public-supporting-size);color:var(--public-heading);font-weight:650;line-height:1.5}
                .sf-payment-option{display:grid;gap:10px;padding:16px;border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);background:var(--public-card-surface)}
                .sf-payment-option-primary{background:var(--public-lime-tint);border-color:var(--public-card-hairline)}
                .sf-payment-choice-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
                .sf-payment-option strong{font-weight:800;color:var(--public-brand-green);font-size:var(--public-supporting-size)}
                .sf-payment-option span{font-size:var(--public-supporting-size);color:var(--public-muted);line-height:1.5}
                .sf-payment-option .sf-choice-tag{display:inline-flex;align-items:center;border-radius:999px;
                  padding:4px 9px;background:var(--public-brand-lime);color:var(--public-brand-green);
                  font-size:12px;line-height:1.3;font-weight:750}
                .sf-payment-option .sf-file-action-button{justify-content:center;width:100%;text-align:center}
                .sf-payment-total{font-size:var(--public-supporting-size);color:var(--public-heading);
                  padding:12px 14px;margin:0;line-height:1.5;background:var(--public-lime-tint);
                  border-radius:12px;border:1px solid #dce8d6}
                .sf-pay-waiting{display:grid;gap:12px}

                .sf-empty-state{display:grid;justify-items:start;gap:16px}

                @media(max-width:767px){
                  .sf-card{padding:28px 20px max(30px,env(safe-area-inset-bottom));border-radius:20px;margin-top:-8px}
                  .sf-file-name{font-size:var(--public-mobile-card-size)}
                  .sf-file-meta{
                    font-size:var(--public-mobile-supporting-size);
                  }
                  .sf-card-overview{align-items:flex-start;gap:12px}
                  .sf-vault-icon{width:44px;height:44px;border-radius:13px}
                  .sf-card-title{font-size:var(--public-mobile-card-size)}
                  .sf-file-head{gap:12px}
                  .sf-file-icon{width:42px;height:42px}
                  .sf-file-action-button:not(.sf-download-button){width:100%;justify-content:center;text-align:center}
                }
                @media(prefers-reduced-motion:reduce){
                }
            ` }</style>
        </CustomerVaultChrome>
    );
}
