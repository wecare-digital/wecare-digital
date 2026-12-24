import { scheduleRequest } from '../../lib/scheduleRequest';
import { buildPageTitle } from '../../lib/page-title';
/**
 * /checkout/ - the website full-cart review and Razorpay rail.
 * A read-only server quote displays every line, discount, supply GST, delivery,
 * convenience fee and fee GST before payment. Neither cart prices nor browser
 * calculations are sent as money; prepare must match the reviewed server total.
 * A verified captured attempt is the only successful order transition.
 * One /checkout/ review surface offers website Razorpay only.
 * The server-priced quote and one-live-payment-per-basket guard remain authoritative.
 */
import Head from 'next/head';
import Link from 'next/link';
import Router from 'next/router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';

import RotatingHero from '../RotatingHero';
import { CHECKOUT_REVIEW_HERO } from '../../content/checkoutHero';
import CheckoutProfile, { checkoutDetailsComplete } from '../CheckoutProfile';
import { recordLegalAcceptance } from '../../lib/legalAcceptance';
import { LEGAL_DOCUMENTS } from '../../lib/legalDocuments';
import PublicNotice from '../public/PublicNotice';
import { publicActionText } from '../../lib/publicActionNotices';
import type { CheckoutProfileMode, CheckoutProfileValue } from '../CheckoutProfile';
import CheckoutIdentityCard from '../CheckoutIdentityCard';
import { whatsappServiceLink } from '../../config/whatsappServiceEntries';
import CheckoutReceipt from './CheckoutReceipt';
import { SHOP_LISTINGS } from '../../content/shopProducts';
import { loadProfileStatus, profileFrom, readCustomerProfile } from '../../lib/customerProfile';
import Select from '../ui/Select';
import { clearSession, getSession, restoreSession } from '../../lib/customerAuth';
import type { CustomerSession } from '../../lib/customerAuth';
import {
  readCart, addItem, refreshCartLineDisplay, removeItem, selectSingleCartItem, isSingleCartItem, clearCart, toLineItems, availableVariantsForItem,
  needsVariantSelection, setVariant, setContribution, isContributionItem,
  basketFingerprint, cartRequiresDelivery,
  serviceIntentFor, mergeClaimedLines, rememberServiceIntent, contributionOrderFor, setSubscribe, isSubscribeItem, subscribeOrderFor,
} from '../../lib/cart';
import { SERVICE_REFUSAL_MESSAGES, isServiceRefusal, postRequestIntent } from '../../lib/serviceRequests';
import { SERVICE_PRODUCT_IDS, SERVICE_CHOICES } from '../../config/services';
import type { CartItem, CheckoutLineItem } from '../../lib/cart';
import type { ShopProduct } from '../../content/shop';
import { parseCheckoutQuote, type CheckoutQuote } from '../../lib/checkoutQuote';
import { checkoutStatusHref, validCheckoutAttemptId, CHECKOUT_RECOVERY, CHECKOUT_NOTICE_KEY, resolveCheckoutRoute } from '../../lib/checkoutRoute';
// The WhatsApp catalogue hand-off. The page owns WHEN to claim; the module owns HOW, so the
// request shape has one definition. See `src/lib/whatsappBasket.ts`.
import {
  basketTokenFromUrl, claimBasket, claimMessage, rememberBasketToken, stripBasketParam,
  CLAIM_NOT_SHOWN_MESSAGE,
} from '../../lib/whatsappBasket';
import { CONTRIBUTION_CHOICES, CONTRIBUTION_PAYABLE_PAISE, CONTRIBUTION_PRODUCT_ID } from '../../config/contribution';
import { SUBSCRIBE_PRODUCT_ID, SUBSCRIBE_SKU, SUBSCRIBE_VERSION, SUBSCRIBE_APPROVED_TOTAL_PAISE } from '../../config/subscribe';
import { isOrderNumber } from '../../lib/paymentVocabulary';
import { colors } from '../../lib/design-tokens';
import { loadRazorpaySdk, type RazorpaySuccess, SINGLE_PAYMENT_WINDOW_OPTIONS, expireOnPaymentFailure, clearFailedPaymentWindow } from '../../lib/razorpayCheckout';
import { formatPaiseINR } from '../../lib/money';
import { CustomCheckoutModal, customCheckoutSelected } from '../../lib/razorpayCustomCheckout';
/**
 * THE OPAQUE SQUARE MARK, and it has to be that one. Razorpay composites this logo onto its own
 * modal surface, so it is a renderer we do not control - exactly the case `wecaredigital.png`
 * must not be used for, because that file is 68.4% transparent with a black mark
 * and flattens to an invisible logo on a dark ground. `schema.ts`'s LOGO_URL is the 1080x1080
 * opaque-white-ground asset already serving apple-touch-icon and the Organization logo, and it is
 * imported rather than restated so the two cannot drift.
 */
import { LOGO_URL } from '../../lib/schema';
import { stashPendingAction, takePendingAction, type CheckoutChannel } from '../../lib/serviceEntry';
// The two request-key slots live with the status-screen hand-off, so the screen that empties a
// paid cart and the page that minted its key name the same storage keys.
import {
  CHECKOUT_REQUEST_BASKET, CHECKOUT_REQUEST_KEY, rememberCheckoutAttempt,
} from '../../lib/checkoutHandoff';

const cartDisplaySku = ( item: CartItem ): string | undefined => {
  const variantId = item.variantId;
  if ( !variantId ) return undefined;
  const listing = SHOP_LISTINGS.find( product => product.sku === variantId );
  const sku = listing?.displaySku || variantId;
  return /^[A-Z0-9]{8}$/.test( sku ) ? sku : undefined;
};

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';
const PREPARE_CHECKOUT_URL = `${API_BASE}/ecommerce/prepare-checkout`;
const VERIFY_CHECKOUT_URL = `${API_BASE}/ecommerce/verify-callback`;
// The deployed checkout runtime now handles read-only action:quote explicitly.
// Enable the reviewed flow by default; an explicit false remains an emergency
// switch. Both payment actions still require a validated, current server quote.
const WEBSITE_FULL_CART_QUOTE_ENABLED =
  process.env.NEXT_PUBLIC_WEBSITE_FULL_CART_QUOTE_ENABLED !== 'false';

/**
 * Directly linked commerce QA items. It is intentionally absent from
 * catalogSnapshot, SHOP_PRODUCTS, SHOP_LISTINGS, /shop/ and Meta: those are
 * publication surfaces, not the ProductsTable payment authority.
 *
 * The static cart page already exists and is noindex,nofollow; this creates
 * neither a product page nor a public shop listing. The browser carries only
 * product/variant IDs to checkout, where ProductsTable supplies the price.
 */
const COMMERCE_TEST_VARIANT_ID = 'WCTEST2R26';
const COMMERCE_TEST_PRODUCT: ShopProduct = {
  id: 'native:commerce-test-2',
  name: 'Commerce Test - Rs 2',
  slug: '', // No /shop/commerce-test-2/ page exists.
  formattedPrice: '₹2.00', // Display only, NEVER transmitted to checkout.
  price: '2.00',
  currency: 'INR',
  inStock: true,
  tagline: 'Internal commerce verification only',
  body: [],
  variants: [ { id: COMMERCE_TEST_VARIANT_ID, label: 'Standard', inStock: true } ],
};

const COMMERCE_ONE_RUPEE_TEST_VARIANT_ID = 'WCTEST1R26';
const COMMERCE_ONE_RUPEE_TEST_PRODUCT: ShopProduct = {
  ...COMMERCE_TEST_PRODUCT,
  id: 'native:commerce-test-1',
  name: 'Commerce Test - Rs 1',
  formattedPrice: '₹0.99', // Base only; the server quote includes Delight and processing.
  price: '0.99',
  variants: [ { id: COMMERCE_ONE_RUPEE_TEST_VARIANT_ID, label: 'Standard', inStock: true } ],
};

/**
 * A one-time direct cart-prefill link, not a payment link or a second checkout.
 * It is an allowlist of fixed product/variant pairs, not a caller-supplied
 * product ID or price. A saved cart stays intact; an existing QA line is not
 * incremented on refresh, React StrictMode remount or link re-open.
 */
function cartFromDirectTestLink (): CartItem[] {
  const existing = readCart();
  if ( typeof window === 'undefined' ) return existing;
  const query = new URLSearchParams( window.location.search );
  const variantId = query.get( 'test' );
  const product = variantId === COMMERCE_TEST_VARIANT_ID
    ? COMMERCE_TEST_PRODUCT
    : variantId === COMMERCE_ONE_RUPEE_TEST_VARIANT_ID
      ? COMMERCE_ONE_RUPEE_TEST_PRODUCT
      : null;
  if ( !product || !variantId || query.has( 'basket' ) ) return existing;

  const present = existing.some( item =>
    item.productId === product.id && item.variantId === variantId );
  // Preserve the explicit one-rupee test-link repair from #2877, but never
  // choose among several existing products on an automatic page mount.
  const items = present && existing.length === 1 && existing[0].quantity !== 1
    ? addItem( product, 1, variantId )
    : present ? refreshCartLineDisplay( product, variantId )
      : existing.length ? existing : addItem( product, 1, variantId );

  // The link is consumed once. A reload must never add a second unit.
  query.delete( 'test' );
  const remaining = query.toString();
  window.history?.replaceState?.( null, '', window.location.pathname
    + ( remaining ? '?' + remaining : '' ) + window.location.hash );
  return items;
}

/** The explicit contribution entry is a cart selection, not payment consent.
 * Replace the current local basket through the same one-item writer as Shop.
 * Consume the selector only after successful storage; reload/OTP return must
 * not re-add a removed or already paid contribution. Recovery/other selectors
 * are never interpreted as a new contribution selection. */
function cartFromContributionLink (): CartItem[] | null {
  if ( typeof window === 'undefined' ) return null;
  const query = new URLSearchParams( window.location.search );
  const route = resolveCheckoutRoute( window.location.search, window.location.hash );
  if ( route.kind !== 'review' || !route.explicit || query.get( 'contribute' ) !== '1' ) return null;
  const choice = CONTRIBUTION_CHOICES[0];
  if ( !choice || choice.paise !== 30000 ) throw new Error( 'CONTRIBUTION_UNAVAILABLE' );
  const order = query.get( 'requestOrder' ) || undefined;
  if ( order !== undefined && !isOrderNumber( order ) ) throw new Error( 'CONTRIBUTION_UNAVAILABLE' );
  const next = setContribution( choice.variantId, order );
  if ( next.length !== 1 || !isContributionItem( next[0] ) || next[0].variantId !== choice.variantId || next[0].quantity !== 1 || next[0].contributionOrderNumber !== order ) {
    throw new Error( 'CONTRIBUTION_SELECTION_FAILED' );
  }
  query.delete( 'contribute' );
  query.delete( 'requestOrder' );
  const remaining = query.toString();
  window.history.replaceState( window.history.state, '', window.location.pathname
    + ( remaining ? '?' + remaining : '' ) + window.location.hash );
  return next;
}

function cartFromSubscribeLink (): CartItem[] | null {
  if (typeof window === 'undefined') return null;
  const query = new URLSearchParams(window.location.search);
  const route = resolveCheckoutRoute(window.location.search, window.location.hash);
  if (route.kind !== 'review' || !route.explicit || query.get('subscribe') !== '1') return null;
  const order = query.get('requestOrder') || undefined;
  if (order !== undefined && !isOrderNumber(order)) throw Error('SUBSCRIBE_UNAVAILABLE');
  const rows = setSubscribe(order);
  if (rows.length !== 1 || !isSubscribeItem(rows[0]) || rows[0].variantId !== SUBSCRIBE_SKU ||
      rows[0].quantity !== 1 || rows[0].subscribeOrderNumber !== order) throw Error('SUBSCRIBE_UNAVAILABLE');
  query.delete('subscribe'); query.delete('requestOrder');
  const remaining = query.toString();
  window.history.replaceState(window.history.state,'',window.location.pathname+(remaining?'?'+remaining:'')+window.location.hash);
  return rows;
}

/**
 * Every hand-off to /checkout/status/. The attempt is recorded first, so that screen empties this
 * cart once the server reports that attempt PAID (`lib/checkoutHandoff`). The cart stays until
 * then: the hand-off itself proves nothing about money.
 */
let lastHandoff = { id: '', at: 0 };
function goToCheckoutStatus ( attemptId: string, reviewedBasket: string ): void {
  // The dismiss, failure and effect paths can all reach here for one attempt: navigate once.
  if ( lastHandoff.id === attemptId && Date.now() - lastHandoff.at < 5000 ) return;
  lastHandoff = { id: attemptId, at: Date.now() };
  if ( validCheckoutAttemptId( attemptId ) ) rememberCheckoutAttempt( attemptId, reviewedBasket );
  const target = checkoutStatusHref( attemptId );
  void Router.replace( target, undefined, { shallow: true } ).catch( () => window.location.assign( target ) );
}
/**
 * What to say when the server refuses the contribution amount.
 *
 * It names the three amounts rather than a range, because there is no range: a contribution is one
 * of three fixed-price variants. DERIVED from `CONTRIBUTION_CHOICES`, so the sentence cannot offer
 * an amount the server does not accept - which a re-typed list eventually would.
 *
 * Reachable only from a crafted request or a cart written by an older build, since the only
 * controls that write a contribution line emit one of the three. Kept because the server can
 * answer it and a dead end is worse than a sentence.
 */
const CONTRIBUTION_HELP = `Choose one of the offered contribution amounts: ${
  CONTRIBUTION_CHOICES.map( choice => `\u20B9${ choice.rupees }` ).join( ', ' ) }.`;
/**
 * One contribution at a time.
 *
 * IT USED TO SAY "a contribution is paid on its own", AND THAT RULE IS GONE. Owner decision,
 * 2026-10-06: a product and a contribution check out together, priced the way any single order is
 * priced -- ProductsTable prices every line and `checkout_pricing` adds the 2.5% convenience fee plus 18%
 * GST on that fee over the whole collection. So there is no longer a browser-side mixed-basket
 * refusal, no notice and no disabled CTA for one.
 *
 * What remains is the server's narrowed `CONTRIBUTION_NOT_ALONE`: TWO contribution lines, which
 * is two contributions in one payment and has no single expected collection. Still ONE constant
 * shared with that outcome arm, so the sentence the customer reads is word for word the server's
 * own message.
 *
 * REACHABLE ONLY FROM A CRAFTED REQUEST, because `setContribution` replaces the contribution line
 * rather than adding to it. Kept for the same reason `CONTRIBUTION_HELP` is: the server can
 * answer it, and a dead end is worse than a sentence.
 */
const CONTRIBUTION_ALONE_MESSAGE =
  'Only one contribution can be paid at a time. Remove the extra contribution, then check out.';
/** The same words the blog block uses when the product is not configured. */
const CONTRIBUTION_UNAVAILABLE_MESSAGE = 'Contributions are not available right now.';
/**
 * What to say when the server could price nothing for a contribution basket.
 *
 * SEPARATE from `CART_NOT_PAYABLE`'s "Please review your cart and try again", because that names
 * the one action a contribution basket cannot take: it holds a single donation, so there is
 * nothing in it to review and no edit the customer can make that changes the answer. The second
 * sentence is there because this refusal arrives AFTER the Checkout press, which reads like a
 * failed payment unless it says otherwise - nothing is reserved, attempted or charged on this
 * path. Word for word the server's `CONTRIBUTION_NOT_PAYABLE` message.
 */
const CONTRIBUTION_NOT_PAYABLE_MESSAGE =
  'Contributions cannot be taken right now. Nothing has been charged.';
/**
 * Discounts are payment facts, not cart decoration. There is no coupon or gift-card system any
 * more: the one discount is the always-on Delight policy, applied SERVER-SIDE at checkout. This
 * page therefore STATES Delight and never offers an Apply control or a code field.
 */
/** Where an unauthenticated shopper is sent, and returned from, before checkout. */
const SIGN_IN_PATH = '/auth?return=/checkout/';
// Leave the checkout document and its provider state before restoring the session.
const openSignIn = () => window.location.assign( new URL( SIGN_IN_PATH, window.location.origin ).href );

/**
 * Shared short blocked notice for verified pre-payment refusals only.
 * The browser still distinguishes refusals, attempted payments and unknown
 * outcomes. Unknown results disable another checkout attempt and direct
 * customers to Orders rather than encouraging a possible duplicate charge.
 */
const NOT_PREPARED = publicActionText( 'blocked' );

/** The inline states this page can show without leaving it. Handoffs navigate instead. */
type Notice =
  | { kind: 'none' }
  | { kind: 'quiet'; message: string }
  | { kind: 'error'; message: string };

/**
 * THE READINESS QUESTION, ASKED BEFORE ANYTHING IS RENDERED.
 *
 *   unknown  - not asked yet, or the answer never arrived (network, 5xx, bad JSON, a status
 *              string this build does not recognise). NEVER a block: see `proceed`.
 *   checking - a status call is in flight. A renderable state, deliberately NOT a lock.
 *   ready    - PAYABLE NOW: profile complete AND an address on file.
 *   required - something the customer must supply before the server will price the cart.
 */
type ProfileStatus = 'unknown' | 'checking' | 'ready' | 'required';

/** The `action:'profile'` reply. PROFILE_REQUIRED carries ONLY `status`; the rest are absent. */
/**
 * ONE DERIVATION OF `profileStatus`, USED BY EVERY WRITER - the mount effect, `proceed`'s own
 * status call, the server arms and `onReady`.
 *
 * `'ready'` means PAYABLE NOW: profile complete *and* an address on file. So a customer with a
 * verified email and no stored address is `'required'` and never sees an identity card with an
 * empty Deliver row. It is a PURE function precisely so a caller can branch on its RETURNED value
 * rather than on the state it later writes - see `proceed`.
 */
const deriveStatus = ( status: string, addressComplete: boolean, profileComplete?: boolean ): ProfileStatus =>
  status === 'PROFILE_READY' && addressComplete && profileComplete !== false ? 'ready'
    : status === 'PROFILE_READY' || status === 'PROFILE_REQUIRED' ? 'required'
      : 'unknown';


/**
 * What a `prepare` POST did, so the caller can act on it ONCE - including after a retry.
 *
 *   OPENED / NAVIGATED - the rail was entered or the browser was handed off; nothing left to say.
 *   UNAUTHORIZED       - 401, the session is gone.
 *   MALFORMED          - CHECKOUT_OPTIONS_READY with options the browser cannot open.
 *   SDK_UNAVAILABLE    - the hosted checkout script would not load.
 *   LOST               - the response never arrived, so it proves nothing in either direction.
 *   everything else    - the server's own status/error string, verbatim.
 */
type Outcome =
  | { kind: 'OPENED' }
  | { kind: 'NAVIGATED' }
  | { kind: 'UNAUTHORIZED' }
  | { kind: 'MALFORMED' }
  | { kind: 'SDK_UNAVAILABLE' }
  | { kind: 'QUOTE_CHANGED' }
  | { kind: 'LOST' }
  | { kind: 'PROFILE_REQUIRED' }
  | { kind: 'LEGAL_ACCEPTANCE_REQUIRED' }
  | { kind: 'DELIVERY_DETAILS_REQUIRED' }
  | { kind: 'DELIVERY_METHOD_UNAVAILABLE' }
  | { kind: 'CHECKOUT_REJECTED'; reason: string }
  | { kind: 'CONTRIBUTION_AMOUNT_INVALID' }
  | { kind: 'CONTRIBUTION_NOT_ALONE' }
  | { kind: 'CONTRIBUTION_UNAVAILABLE' }
  | { kind: 'CONTRIBUTION_REDEMPTION_NOT_ALLOWED' }
  | { kind: 'CONTRIBUTION_NOT_PAYABLE' }
  | { kind: 'SERVICE_REFUSED'; message: string }
  | { kind: 'CART_RESET_REQUIRED' }
  | { kind: 'SHORT_CHECKOUT_ONE_ITEM' }
  | { kind: 'CART_NOT_PAYABLE' }
  | { kind: 'CART_RECONCILIATION_REQUIRED' }
  | { kind: 'ITEMS_UNAVAILABLE' }
  | { kind: 'QUANTITY_REDUCED' }
  | { kind: 'PAYMENT_INITIATION_DISABLED' }
  | { kind: 'PAYMENT_UNAVAILABLE' }
  | { kind: 'LINE_ITEMS_REQUIRED' }
  | { kind: 'SEND_FAILED' }
  | { kind: 'PRICING_UNAVAILABLE' }
  | { kind: 'ITEM_UNAVAILABLE' }
  | { kind: 'UNRECOGNISED' };

/**
 * The one wait before the single post-save `prepare` retry.
 *
 * `_checkout_profile` and `_load_owned_address` both read `phone-index`, a GLOBAL secondary index,
 * which cannot be read strongly consistent - so a `prepare` issued immediately after a save can
 * legitimately see the pre-save row. A mitigation, not a guarantee.
 */
const POST_SAVE_RETRY_MS = 1200;

const sleep = ( ms: number ): Promise<void> => new Promise( resolve => {
  setTimeout( resolve, ms );
} );


/**
 * WHAT THE MODAL CALLS THIS PAYMENT, derived from the basket being sent and nothing else.
 *
 * A CONTRIBUTION IS NOT AN ORDER, which is why this is a branch rather than one string. The terms
 * say so in as many words - a contribution "does not create an order, a product or a shipment" -
 * so labelling a contribution modal "Order payment" would be the payment surface contradicting
 * the agreement the same page links to.
 *
 * IT TAKES THE LINE ITEMS AS AN ARGUMENT for the same reason `postPrepare` takes everything as
 * one: the descriptor must describe the basket in THIS request body, and reading component state
 * here would let the post-save retry label a basket it is not sending. `CheckoutLineItem` carries
 * a catalogue reference and a quantity only - never a name and never a price - so the item count
 * is the most this can honestly say about a mixed basket, and no money figure appears in it.
 *
 * Falls back to 'Order payment' for an empty list, which `proceed` does not produce.
 */
function checkoutDescription ( lineItems: CheckoutLineItem[] ): string {
  if ( lineItems.length === 0 ) return 'Order payment';
  const allContribution = !!CONTRIBUTION_PRODUCT_ID && lineItems.every(
    line => line.catalogReference.catalogItemId === CONTRIBUTION_PRODUCT_ID,
  );
  if ( allContribution ) return 'Contribution to WECARE.DIGITAL';
  const units = lineItems.reduce( ( total, line ) => total + line.quantity, 0 );
  return units === 1 ? 'Order payment - 1 item' : `Order payment - ${ units } items`;
}


/**
 * ONE REQUEST KEY, PLUS THE BASKET FINGERPRINT IT WAS MINTED FOR.
 *
 * The reservation's purpose is to make two clicks on the SAME basket resume one gateway order
 * instead of minting two. It was never meant to outlive the basket: a changed basket is a different
 * intent, `website_checkout.intent_fingerprint` refuses a resumed key whose intent moved, and
 * `applyOutcome` rendered that refusal as a PERMANENT `CHECKOUT_REJECTED` with `paymentBlocked`
 * latched for the life of the tab and no retry arm. The key was minted once per tab and the three
 * references to its slot never removed it. Recording the fingerprint keeps the property that was
 * wanted and drops the one that was not.
 *
 * RETURNING TO AN EARLIER BASKET MINTS A FRESH KEY, DELIBERATELY. One slot cannot be stale in the
 * way a per-basket slot can: edits to A, then B, then back to A re-ran the server-side reconcile,
 * whose add/remove commands mint new `lineItemId`s and move `cart.revision`, so A's original
 * reservation CANNOT match any more and resuming it would be a guaranteed refusal.
 *
 * IT TAKES THE PAYLOAD IT IS KEYING, for the same reason `postPrepare` takes everything as
 * arguments. The key must describe the basket in THIS request body. The no-argument,
 * read-from-storage rule applies to the render-path helpers, where the alternative is component
 * state captured by `useCallback`; here the value is a parameter already in hand at the call site,
 * and re-reading storage would let the post-save retry key a basket it is not sending.
 */
function getCheckoutRequestKey ( lineItems: CheckoutLineItem[] ): string {
  if ( typeof window === 'undefined' ) return '';
  // Phase O-1: a services basket also keys on its intent id, so switching an amendment's target
  // (same lines, new intent) mints a fresh key instead of resuming the superseded attempt. The
  // server refuses that resume with INTENT_CHANGED regardless; this saves the round trip. Every
  // other basket's fingerprint is byte-identical to before.
  const fingerprint = basketFingerprint( lineItems );
  const minted = window.sessionStorage.getItem( CHECKOUT_REQUEST_BASKET );
  const existing = window.sessionStorage.getItem( CHECKOUT_REQUEST_KEY );
  if ( existing && minted === fingerprint ) return existing;
  const generated = typeof window.crypto?.randomUUID === 'function'
    ? window.crypto.randomUUID()
    : `checkout-${ Date.now() }-${ Math.random().toString( 36 ).slice( 2 ) }`;
  window.sessionStorage.setItem( CHECKOUT_REQUEST_KEY, generated );
  window.sessionStorage.setItem( CHECKOUT_REQUEST_BASKET, fingerprint );
  return generated;
}



interface CartPageProps {
  /** Optional rail retained for legacy sign-in and explicit channel hand-offs. */
  checkoutChannel?: CheckoutChannel;
}

export default function Cart ( { checkoutChannel }: CartPageProps = {} ): React.ReactElement {
  const [ items, setItems ] = useState<CartItem[]>( [] );
  const [ ready, setReady ] = useState<boolean>( false );
  const [ cartUnavailable, setCartUnavailable ] = useState( false );
  const [ contributionSelectionError, setContributionSelectionError ] = useState( '' );
  const [ quote, setQuote ] = useState<CheckoutQuote | null>( null );
  // Display-only server preview. It never enters payment prepare.
  const [ previewQuote, setPreviewQuote ] = useState<{ quote: CheckoutQuote; basket: string; token: string } | null>( null );
  const [ profileActionsTarget, setProfileActionsTarget ] = useState<HTMLDivElement | null>( null );
  const savePayConsent = useRef<{ basket: string; quote: string; token: string; startedAt: number } | null>( null );
  const savedConsentReady = useRef( false );
  const quoteRetryAfterSave = useRef( false );
  const focusCheckoutAfterSave = useRef( false );
  const checkoutButton = useRef<HTMLButtonElement>( null );
  const [ quoteFor, setQuoteFor ] = useState( '' );
  const [ quoteToken, setQuoteToken ] = useState( '' );
  const [ checkingSavedDetails, setCheckingSavedDetails ] = useState( false );
  const [ quoteLoading, setQuoteLoading ] = useState( false );
  const [ quoteNotice, setQuoteNotice ] = useState( '' );
  const [ quoteSignInRequired, setQuoteSignInRequired ] = useState( false );
  const [ quoteRevision, setQuoteRevision ] = useState( 0 );
  const [ busy, setBusy ] = useState<boolean>( false );
  const [ modalOpen, setModalOpen ] = useState( false );
  const modalOpenRef = useRef( false );
  const noticeHintAtMount = useRef( false );
  const handedOffAttempt = useRef( '' );
  const [ pendingAttempt, setPendingAttempt ] = useState<{ id: string; basket: string } | null>( null );
  const [ notice, setNotice ] = useState<Notice>( { kind: 'none' } );
  const [ showProfile, setShowProfile ] = useState<boolean>( false );
  // Terms and Privacy acceptance is recorded server-side; the server refuses prepare until current.
  const [ profileArrivalChecked, setProfileArrivalChecked ] = useState( false );
  const [ arrivalSessionMissing, setArrivalSessionMissing ] = useState( false );
  const [ checkoutAccessToken, setCheckoutAccessToken ] = useState<string>( '' );
  const [ profile, setProfile ] = useState<CheckoutProfileValue | null>( null );
  const [ profileStatus, setProfileStatus ] = useState<ProfileStatus>( 'unknown' );
  const [ profileMode, setProfileMode ] = useState<CheckoutProfileMode>( 'create' );
  // A save landed in this page's lifetime, so a readiness refusal from the NEXT `prepare` may be
  // reading the pre-save row off an eventually-consistent GSI rather than reporting a real gap.
  // A ref, not state: the decision is made inside one `proceed` invocation.
  const justSavedRef = useRef<boolean>( false );
  const [ paymentBlocked, setPaymentBlocked ] = useState<boolean>( false );
  /**
   * Whether the "Start a new cart" control is on screen.
   *
   * Set only by the `CART_RESET_REQUIRED` outcome, and cleared on the next `proceed`, so the
   * control never lingers after the condition it answers is gone. It is NOT `paymentBlocked`: a
   * saved cart too large to reconcile is a recoverable state with exactly one action.
   */
  const [ cartResetOffered, setCartResetOffered ] = useState<boolean>( false );
  /**
   * One-shot: the next prepare carries `resetCart: true`, then this is cleared.
   *
   * A ref and not state, for the same reason `justSavedRef` is: the decision is made inside one
   * `proceed` invocation and must not be a render behind.
   *
   * READ AND CLEARED AT THE TOP OF `proceed`, above every early return, so the flag cannot leak
   * into a later click -- abandoning a customer's saved cart twice for one refusal would be a
   * surprise rather than a recovery. Reading it next to the first `postPrepare` instead leaves it
   * armed through a mixed-basket refusal, a sign-in failure or the address editor, and the reset
   * then fires on an unrelated click. Keep the read where it is.
   */
  const resetCartRef = useRef<boolean>( false );
  /** Set when automatic Terms recording was refused as stale, so the notice can say refresh. */
  const legalStaleRef = useRef<boolean>( false );
  // The payment rail was entered and returned a RESULT. A ref for the decision, so `proceed` is
  // never a render behind; a state for the render. DEFENCE IN DEPTH, NOT THE GUARANTEE: the latch
  // dies with the page, so a reload or a second tab walks straight past it. The server-side
  // one-live-payment-per-basket guard is the guarantee.
  const railTerminalRef = useRef<boolean>( false );
  const [ railTerminal, setRailTerminal ] = useState<boolean>( false );
  /**
   * A checkout run is in flight, so a second one must not start. SYNCHRONOUS, which is the whole
   * point, and it is ADDITIONAL to every guard already here rather than a replacement for one.
   *
   * THE MEASURED BUG IT FIXES (checkout v11, from API Gateway and Lambda logs): `prepare-checkout`
   * was posted TWICE in rapid succession. The first answered 200 and reserved the cart; the second,
   * one to three seconds later, hit the catalogue step on that already-reserved cart, failed, and
   * `handler.py` answered 502 `CATALOGUE_UNAVAILABLE` -- which this page renders as "We could not
   * prepare this order." Every payment attempt failed that way, and the customer's own first
   * attempt was what broke their second.
   *
   * WHY THE EXISTING GUARDS DO NOT COVER IT, each for its own reason:
   *   * `disabled={ busy || ... }` is REACT STATE. `setBusy(true)` does not disable the button
   *     until a render commits, so two clicks (or a double-tap, or a click arriving beside
   *     `CheckoutProfile`'s `onSaved`) both enter `proceed` while the attribute is still false.
   *     State cannot guard re-entry into the function that sets it.
   *   * `railTerminalRef` is synchronous but answers a different question: "the rail already
   *     returned a RESULT". It is set when a payment finishes, not while one is being prepared,
   *     so it is false for the whole window this latch covers.
   *   * The server's one-live-payment guard IS the guarantee, and it still is -- but when this was
   *     measured it sat BELOW the catalogue step, so the second request failed as a catalogue
   *     error before the guard could answer its designed 409. Stopping the second post is what
   *     keeps that 502 unreachable from this page.
   *
   * A ref and not state for the reason `justSavedRef` and `resetCartRef` are: the decision is
   * made inside one invocation and must not be a render behind. Cleared in a `finally`, so a
   * throw anywhere in the run cannot leave the page permanently unable to check out.
   */
  const proceedInFlightRef = useRef<boolean>( false );
  const selectedCheckoutChannelRef = useRef<CheckoutChannel | undefined>( undefined );
  /**
   * The WhatsApp hand-off claim has been attempted in this page's lifetime.
   *
   * A ref and not state because the claim is a SERVER-SIDE SINGLE-USE write: React 19 StrictMode
   * double-invokes effects in development, and a second POST is refused by design, so a state flag
   * (a render behind) would surface "this link is no longer available" for a claim that in fact
   * succeeded a millisecond earlier.
   */
  const basketClaimedRef = useRef<boolean>( false );
  const basketTokenRef = useRef<string>( '' );
  const basketClaimBusyRef = useRef( false );
  const [ basketClaimBusy, setBasketClaimBusy ] = useState( false );
  /** The one sentence a non-successful claim leaves on screen, or `null`. */
  const [ basketClaim, setBasketClaim ] = useState<string | null>( null );

  useEffect( () => scheduleRequest( () => {
    try {
      setItems( cartFromSubscribeLink() ?? cartFromContributionLink() ?? cartFromDirectTestLink() );
    } catch ( error ) {
      if ( new URLSearchParams( window.location.search ).get( 'contribute' ) === '1' ) {
        setContributionSelectionError( error instanceof Error && error.message === 'CONTRIBUTION_UNAVAILABLE'
          ? CONTRIBUTION_UNAVAILABLE_MESSAGE : 'Could not update your cart. Check browser storage and reload.' );
      } else if (new URLSearchParams(window.location.search).get('subscribe') === '1') {
        setContributionSelectionError('Subscribe selection unavailable. Return to Request and try again. Nothing has been charged.');
      } else setCartUnavailable( true );
      setReady( true );
      return undefined;
    }
    setReady( true );

    // Load owned details before mounting the editor: its initial values are
    // intentionally read once. Returning customers review the same outlined
    // fields as first-time customers. Never start payment from this read.
    let live = true;
    void ( async () => {
      try {
        const session = getSession() || await restoreSession();
        if ( !live ) return;
        if ( !session ) { setArrivalSessionMissing( true ); return; }
        const result = await readCustomerProfile( session.accessToken );
        if ( !live || getSession()?.accessToken !== session.accessToken ) return;
        if ( result.kind === 'expired' ) {
          setArrivalSessionMissing( true );
          setCheckoutAccessToken( '' );
          setQuoteSignInRequired( true );
          try { clearSession(); } catch { /* Sign-in remains available. */ }
          return;
        }
        if ( result.kind !== 'ok' ) return;
        setCheckoutAccessToken( session.accessToken );
        const reply = result.reply;
        const saved = profileFrom( reply );
        setProfile( saved );
        const status = deriveStatus( String( reply.status || '' ), Boolean( reply.addressComplete ), checkoutDetailsComplete( saved ) && reply.profileComplete !== false );
        setProfileStatus( status );
        if ( status !== 'unknown' && isSingleCartItem( readCart() ) && !railTerminalRef.current && !modalOpenRef.current && !proceedInFlightRef.current ) {
          setProfileMode( 'create' );
          setShowProfile( true );
        }
      } catch { /* A failed read is not a new or empty customer. The quote/proceed path rechecks. */ }
      finally { if ( live ) setProfileArrivalChecked( true ); }
    } )();
    return () => { live = false; };
  } ), [] );

  // A read-only ProductsTable quote is mandatory before the website can start
  // Razorpay. Profile, delivery or cart edits trigger an independent fresh quote.
  // No payment attempt or provider order is created by this effect.
  useEffect( () => scheduleRequest( () => {
    let live = true;
    setPreviewQuote( null );
    setQuoteToken( '' );
    setQuoteSignInRequired( false );
    if ( !WEBSITE_FULL_CART_QUOTE_ENABLED ) {
      setQuote( null );
      setQuoteFor( '' );
      setQuoteLoading( false );
      setCheckingSavedDetails( false );
      setQuoteNotice( 'Checkout is temporarily unavailable. Please try again later. Nothing has been charged.' );
      return () => { live = false; };
    }
    if ( !ready || contributionSelectionError || items.length === 0 || cartUnavailable ) {
      setQuote( null );
      setQuoteFor( '' );
      setQuoteNotice( '' );
      setQuoteLoading( false );
      setCheckingSavedDetails( false );
      return () => { live = false; };
    }
    if ( !isSingleCartItem( items ) ) {
      savePayConsent.current = null;
      savedConsentReady.current = false;
      setQuote( null );
      setQuoteFor( '' );
      setQuoteLoading( false );
      setCheckingSavedDetails( false );
      setQuoteNotice( '' );
      return () => { live = false; };
    }
    if ( items.some( needsVariantSelection ) ) {
      setQuote( null );
      setQuoteFor( '' );
      setQuoteNotice( 'Choose a current option for each item to review the total.' );
      setQuoteLoading( false );
      setCheckingSavedDetails( false );
      return () => { live = false; };
    }

    let lines: CheckoutLineItem[];
    try { lines = toLineItems( items ); }
    catch {
      setQuote( null );
      setQuoteFor( '' );
      setQuoteNotice( 'Check cart items and quantities.' );
      setQuoteLoading( false );
      setCheckingSavedDetails( false );
      return () => { live = false; };
    }
    const fingerprint = basketFingerprint( lines );
    setQuote( null );
    setQuoteFor( '' );
    setQuoteLoading( true );
    setQuoteNotice( '' );
    const controller = new AbortController();
    let timeout: number | undefined;
    void ( async () => {
      try {
        const session = getSession() || await restoreSession();
        if ( !session ) {
          if ( live ) { savePayConsent.current = null; setCheckoutAccessToken( '' ); setQuoteSignInRequired( true ); setQuoteNotice( 'Sign in to review your full price and choose a payment method.' ); }
          return;
        }
        if ( !live ) return;
        if ( basketFingerprint() !== fingerprint ) { setQuoteNotice( 'Your cart changed. Try again.' ); return; }
        const serviceIntent = serviceIntentFor( lines );
        const requestOrderNumber = contributionOrderFor( lines ) || subscribeOrderFor( lines );
        const subscription = lines.length === 1 && lines[0].catalogReference.catalogItemId === SUBSCRIBE_PRODUCT_ID;
        timeout = window.setTimeout( () => controller.abort(), 15000 );
        const requestQuote = () => fetch( PREPARE_CHECKOUT_URL, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json',
            Authorization: `Bearer ${ session.accessToken }` },
          body: JSON.stringify( { action: 'quote', lineItems: lines,
            ...( serviceIntent ? { serviceIntentId: serviceIntent } : {} ),
            ...( requestOrderNumber ? { requestOrderNumber } : {} ) } ),
        } );
        let response = await requestQuote();
        let body = await response.json().catch( () => ( {} ) ) as Record<string, unknown>;
        if ( !live ) return;
        // One bounded readiness retry after the profile write: the phone GSI can lag.
        if ( quoteRetryAfterSave.current && ( body.error === 'PROFILE_REQUIRED' || body.error === 'DELIVERY_DETAILS_REQUIRED' ) ) {
          quoteRetryAfterSave.current = false;
          await sleep( POST_SAVE_RETRY_MS );
          if ( !live || controller.signal.aborted || basketFingerprint() !== fingerprint ) return;
          response = await requestQuote();
          body = await response.json().catch( () => ( {} ) ) as Record<string, unknown>;
          if ( !live ) return;
        }
        quoteRetryAfterSave.current = false;
        // Do not reveal a late quote after its owning session has been cleared or replaced.
        if ( getSession()?.accessToken !== session.accessToken ) return;
        const candidate = response.ok ? parseCheckoutQuote( body ) : null;
        const matchesSelection = ( candidate: ReturnType<typeof parseCheckoutQuote> ) => candidate
          && ( candidate.linkedOrderNumber || '' ) === requestOrderNumber
          && (subscription ? candidate.subscriptionVersion === SUBSCRIBE_VERSION && candidate.charges.totalPaise === SUBSCRIBE_APPROVED_TOTAL_PAISE : !candidate.subscriptionVersion);
        const parsed = matchesSelection(candidate) ? candidate : null;
        if ( !parsed ) {
          savePayConsent.current = null;
          savedConsentReady.current = false;
          const error = String( body.error || '' );
          if ( error === 'PROFILE_REQUIRED' || error === 'DELIVERY_DETAILS_REQUIRED' ) {
            const preview = response.status === 409 ? parseCheckoutQuote( { status: 'QUOTE_READY', quote: body.quote } ) : null;
            setPreviewQuote( preview && matchesSelection(preview) && basketFingerprint( toLineItems( readCart() ) ) === fingerprint
              ? { quote: preview, basket: fingerprint, token: session.accessToken } : null );
            // The profile editor can display a catalogue preview but cannot prepare
            // payment until its owned save and a new ready quote have succeeded.
            setCheckoutAccessToken( session.accessToken );
            setProfileMode( 'create' );
            setProfileStatus( 'required' );
            setShowProfile( true );
          }
          if ( response.status === 401 ) {
            setQuoteSignInRequired( true );
            setCheckoutAccessToken( '' );
            setShowProfile( false );
            // This is a definitive authorization refusal, not a payment.
            // Prevent a stale access token from repeating the same dead end.
            try { clearSession(); } catch { /* sign-in remains available */ }
          }
          setQuoteNotice( response.status === 401 ? 'Your session has expired. Sign in again to continue.'
            : error === 'SHORT_CHECKOUT_ONE_ITEM' ? 'Choose one item to continue.'
              : error === 'PROFILE_REQUIRED' ? 'Complete customer details.'
              : error === 'DELIVERY_DETAILS_REQUIRED' ? 'Complete delivery address.'
                : error === 'SERVICE_INTENT_REQUIRED' || error === 'VAULT_PAYMENT_REQUIRED'
                  ? 'Start this request from Orders so it is linked to the correct request or file.'
                  : 'Price unavailable. Nothing has been charged.' );
          return;
        }
        // A stale response must never price a different basket selected meanwhile.
        if ( basketFingerprint( toLineItems( readCart() ) ) !== fingerprint ) return;
        setCheckoutAccessToken( session.accessToken );
        setQuote( parsed );
        setQuoteFor( fingerprint );
        setQuoteToken( session.accessToken );
        setPreviewQuote( null );
        setQuoteNotice( '' );
      } catch {
        // Cleanup flips live before aborting; obsolete quotes must never render a failure.
        // A timeout on the *current* request still needs a visible retry action.
        if ( live ) {
          savePayConsent.current = null;
          savedConsentReady.current = false;
          quoteRetryAfterSave.current = false;
          setQuoteNotice( controller.signal.aborted
            ? 'Price check timed out. Nothing has been charged.'
            : 'Connection unavailable. Nothing has been charged.' );
        }
      } finally {
        if ( timeout !== undefined ) window.clearTimeout( timeout );
        if ( live ) { setQuoteLoading( false ); setCheckingSavedDetails( false ); }
      }
    } )();
    return () => {
      live = false;
      if ( timeout !== undefined ) window.clearTimeout( timeout );
      controller.abort();
    };
  } ), [ items, ready, profile, profileStatus, quoteRevision, contributionSelectionError, cartUnavailable ] );

  /**
   * THE WHATSAPP BASKET CLAIM. Runs only when `?basket=` is present, and at most once.
   *
   * ONCE IS ENFORCED BY A REF, NOT BY THE DEPENDENCY LIST. The effect has an empty list, but React
   * 19's StrictMode double-invokes effects in development and the claim is a SERVER-SIDE
   * SINGLE-USE write: a second POST is refused by design, so a double invoke would render "this
   * link is no longer available" over a cart that had just been filled correctly. A synchronous
   * ref latch is the only guard that holds, for the same reason `proceedInFlightRef` is one.
   *
   * NO SESSION MEANS SIGN IN FIRST, AND THE TOKEN TRAVELS BESIDE THE URL, NOT INSIDE IT. A link
   * opened in WhatsApp's in-app browser usually has no session, so this is the normal case rather
   * than an edge. Use the allowlisted `/checkout/` return, without a basket query:
   * `safeLocalReturnPath` deliberately rejects query strings. `rememberBasketToken`
   * stashes the token in `sessionStorage` before sign-in and `basketTokenFromUrl()`
   * reads and CLEARS it on the canonical checkout after return.
   * Single-use on purpose: a stale token could only be refused, and a refusal for a basket already
   * in the cart is the confusing outcome this whole effect exists to avoid.
   *
   * THE PARAMETER IS STRIPPED ON SUCCESS ONLY. On a refusal it is left in place: the sentence
   * explains what happened, and a customer who reloads sees the same honest answer rather than a
   * silently different page. See `stripBasketParam`.
   *
   * IT FETCHES NOTHING WHEN THE PARAMETER IS ABSENT, which is most visits. That keeps the static
   * export's no-fetch-at-render property intact -- `src/test/CartRedemption.test.tsx` asserts it.
   *
   * THE CLAIMED LINES ARE MERGED INTO THE BROWSER CART, and that is the whole point of the round
   * trip rather than a nicety. The claim merges them into the customer's SERVER-side cart, but this
   * page renders `readCart()` and `proceed` posts `toLineItems( currentItems )` from the same
   * storage -- so a claim that returned only a count left the customer looking at an unchanged cart
   * (a success indistinguishable from a refusal) and the next checkout reconciled the claimed lines
   * back OUT of the server-side cart, because the checkout makes that cart match the REQUEST.
   * `mergeClaimedLines` writes them through the same `cart.ts` helpers /shop/ uses.
   *
   * ONE RETRY FOR A STALE SAVED CART, AND ONLY WHEN THIS CART IS EMPTY. `BASKET_CART_IN_USE` is
   * the server's `CUSTOMERCART#<phone>` pointer, which lives thirty days and SURVIVES the payment
   * that consumed its cart -- `clearCart()` only empties localStorage. So "empty your website cart
   * and open the link again" was an instruction with no way to follow it for anyone who had
   * already paid once. With an empty cart here there is nothing of the customer's to lose, so the
   * retry sends `resetCart: true`, which releases that pointer exactly as the existing "Start a
   * new cart" control does. With a NON-empty cart the sentence is true as written, and is shown.
   */
  useEffect( () => {
    const token = basketTokenRef.current || basketTokenFromUrl();
    if ( !token || basketClaimedRef.current ) return;
    basketTokenRef.current = token;
    basketClaimBusyRef.current = true;
    setBasketClaimBusy( true );
    let live = true;
    void ( async () => {
      // Restore the persisted session before attempting sign-in again. The
      // microtask also lets StrictMode's first effect cleanup run before a POST.
      const session = await Promise.resolve().then( () => getSession() || restoreSession() ).catch( () => null );
      if ( !live || basketClaimedRef.current ) return;
      basketClaimedRef.current = true;
      if ( !session ) {
        rememberBasketToken( token );
        openSignIn();
        return;
      }
      if ( readCart().length ) {
        setBasketClaim( 'Complete or remove your current item before opening the WhatsApp cart.' );
        return;
      }
      let outcome = await claimBasket( session.accessToken, token );
      if ( !live ) return;
      if ( outcome.kind === 'CART_IN_USE' && readCart().length === 0 )
      {
        outcome = await claimBasket( session.accessToken, token, { resetCart: true } );
        if ( !live ) return;
      }
      if ( outcome.kind === 'CLAIMED' )
      {
        const { items: merged, merged: placed } = mergeClaimedLines( outcome.lines );
        setItems( merged );
        // Said out loud only when NOTHING could be placed. A partial merge needs no sentence: the
        // customer pays for the lines they can see, which the server reconciles the cart down to.
        setBasketClaim( outcome.lines.length > 0 && placed === 0
          ? CLAIM_NOT_SHOWN_MESSAGE : null );
        stripBasketParam();
        return;
      }
      setBasketClaim( claimMessage( outcome ) );
    } )().catch( () => {
      if ( live ) setBasketClaim( 'Could not confirm the linked basket. Check your cart before paying.' );
    } ).finally( () => {
      if ( live ) { basketClaimBusyRef.current = false; setBasketClaimBusy( false ); }
    } );
    return () => { live = false; };
  }, [] );

  const drop = useCallback( ( ref: string ): void => {
    if ( modalOpenRef.current || proceedInFlightRef.current || railTerminalRef.current ) return;
    savePayConsent.current = null;
    savedConsentReady.current = false;
    setPreviewQuote( null );
    try {
      setItems( removeItem( ref ) );
      setQuote( null );
    } catch {
      setNotice( { kind: 'error', message: 'Could not update the cart. Check browser storage and try again.' } );
    }
  }, [] );

  const keepSingleItem = useCallback( ( ref: string ): void => {
    if ( modalOpenRef.current || proceedInFlightRef.current || railTerminalRef.current ) return;
    savePayConsent.current = null;
    savedConsentReady.current = false;
    setPreviewQuote( null );
    try {
      setItems( selectSingleCartItem( ref ) );
      setQuote( null );
      setNotice( { kind: 'none' } );
      setPaymentBlocked( false );
    } catch {
      setNotice( { kind: 'quiet', message: publicActionText( 'failure' ) } );
    }
  }, [] );

  const chooseVariant = useCallback( ( ref: string, variantId: string ): void => {
    if ( !variantId || modalOpenRef.current || proceedInFlightRef.current || railTerminalRef.current ) return;
    savePayConsent.current = null;
    savedConsentReady.current = false;
    setPreviewQuote( null );
    setItems( setVariant( ref, variantId ) );
    setQuote( null );
    setPaymentBlocked( false );
    setNotice( { kind: 'none' } );
  }, [] );

  /**
   * THE PREPARE POST AND ITS WHOLE RESPONSE HANDLING, LIFTED OUT OF `proceed` UNCHANGED.
   *
   * WHY IT IS ITS OWN FUNCTION. The post-save retry needs a SECOND call, and `proceed` cannot
   * call itself: `proceed` is a `useCallback`, so naming it inside its own initialiser is a
   * use-before-define problem, and re-entering it would re-run the auth gate, the
   * `railTerminalRef` short-circuit, the `setNotice({kind:'none'})` reset and the
   * `setBusy`/`finally` pair. This is therefore the ONLY thing the retry re-runs, and `busy`
   * stays true across the wait, so the CTA stays disabled and the copy stays honest throughout.
   *
   * It takes everything it needs as ARGUMENTS and closes over no state, so it adds no dependency
   * to `proceed` and cannot go stale. Nothing about the response handling changed - it moved. The
   * copy for each refusal lives in `applyOutcome`, with the evidence note that justifies it.
   */
  const postPrepare = useCallback( async (
    session: CustomerSession,
    lineItems: ReturnType<typeof toLineItems>,
    expectedTotalPaise: number,
    reviewedFingerprint: string,
    // AN ARGUMENT, not a ref read inside the body, for the same reason `lineItems` is one: this
    // callback closes over no state, so what it sends has to be handed to it.
    resetCart = false,
  ): Promise<Outcome> => {
    const reviewedBasket = reviewedFingerprint;
    try
    {
      if ( !reviewedBasket || basketFingerprint() !== reviewedBasket || basketFingerprint( lineItems ) !== reviewedBasket ) return { kind: 'QUOTE_CHANGED' };
      const serviceIntent = serviceIntentFor( lineItems );
      const requestOrderNumber = contributionOrderFor( lineItems ) || subscribeOrderFor( lineItems );
      if ( basketFingerprint( lineItems ) !== reviewedBasket ) return { kind: 'QUOTE_CHANGED' };
      const services = lineItems.filter( line => SERVICE_PRODUCT_IDS.has( line.catalogReference.catalogItemId ) );
      const submit = SERVICE_CHOICES.find( choice => choice.kind === 'SUBMIT_REQUEST' )!;
      if ( !serviceIntent && services.length === 1 && services[ 0 ].quantity === 1
        && services[ 0 ].catalogReference.options?.variantId === submit.variantId )
      {
        const intent = await postRequestIntent( session.accessToken, 'SUBMIT_REQUEST' );
        if ( intent.kind === 'expired' ) return { kind: 'UNAUTHORIZED' };
        if ( intent.kind !== 'ok' || intent.intent.variantId !== submit.variantId )
        {
          return { kind: 'SERVICE_REFUSED', message: intent.kind === 'refused'
            ? intent.message : 'We could not start your service. Nothing has been charged. Please try again.' };
        }
        if ( basketFingerprint() !== reviewedBasket ) return { kind: 'QUOTE_CHANGED' };
        rememberServiceIntent( submit.variantId, intent.intent.intentId );
        // The newly bound service requires its own reviewed quote before pay.
        return { kind: 'QUOTE_CHANGED' };
      }
      // Website checkout always uses Razorpay prepare; it cannot send a WhatsApp payment.
      const response = await fetch( PREPARE_CHECKOUT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify( {
          action: 'prepare',
          lineItems,
          expectedTotalPaise,
          requestKey: getCheckoutRequestKey( lineItems ),
          // Omit resetCart unless explicitly requested.
          ...( resetCart ? { resetCart: true } : {} ),
          // Phase O-1: only a services basket carries its intent id; every other body is
          // byte-identical to before.
          ...( serviceIntent ? { serviceIntentId: serviceIntent } : {} ),
          ...( requestOrderNumber ? { requestOrderNumber } : {} ),
        } ),
      } );

      if ( response.status === 401 )
      {
        // Session gone or invalid: sign in again.
        return { kind: 'UNAUTHORIZED' };
      }

      const data = ( await response.json().catch( () => ( {} ) ) ) as {
        status?: string;
        error?: string;
        paymentAttemptId?: string;
        /** 'custom' only when the server enables Razorpay Custom Checkout (WEBSITE_CUSTOM_CHECKOUT_ENABLED). */
        checkoutUi?: string;
        amountPaise?: number;
        sendUnconfirmed?: boolean;
        message?: string;
        /**
         * The refusal reason on a `CHECKOUT_REJECTED`. Read because exactly one value --
         * `INTENT_CHANGED` -- is recoverable by rotating the request key, and the rest are not.
         */
        reason?: string;
        options?: {
          keyId?: string;
          orderId?: string;
          amountPaise?: number;
          currency?: string;
          prefill?: Record<string, string>;
          paymentAttemptId?: string;
        };
      };
      const status = String( data.status || data.error || '' ).toUpperCase();

      if ( status === 'QUOTE_CHANGED' ) return { kind: 'QUOTE_CHANGED' };

      // THE THREE READINESS REFUSALS. The server is the authority on readiness, which is why
      // 'unknown' is allowed to reach this call at all - these arms are what catch it.
      if ( status === 'PROFILE_REQUIRED' ) return { kind: 'PROFILE_REQUIRED' };
      if ( status === 'LEGAL_ACCEPTANCE_REQUIRED' ) return { kind: 'LEGAL_ACCEPTANCE_REQUIRED' };
      if ( status === 'DELIVERY_DETAILS_REQUIRED' ) return { kind: 'DELIVERY_DETAILS_REQUIRED' };
      if ( status === 'DELIVERY_METHOD_UNAVAILABLE' ) return { kind: 'DELIVERY_METHOD_UNAVAILABLE' };

      if ( status === 'CHECKOUT_OPTIONS_READY' )
      {
        const options = data.options;
        // Prepare may already have reserved an attempt even if its response is
        // unusable. Recover that attempt instead of offering a new prepare.
        const recoverPrepared = (): Outcome => {
          if ( validCheckoutAttemptId( data.paymentAttemptId ) ) {
            goToCheckoutStatus( String( data.paymentAttemptId ), reviewedBasket );
          } else {
            void Router.replace( CHECKOUT_RECOVERY, undefined, { shallow: true } );
          }
          return { kind: 'NAVIGATED' };
        };
        if ( !options ||
          typeof options.keyId !== 'string' || !/^rzp_(test|live)_[A-Za-z0-9]+$/.test( options.keyId )
          || typeof options.orderId !== 'string' || !/^order_[A-Za-z0-9]+$/.test( options.orderId )
          || !Number.isSafeInteger( options.amountPaise ) || typeof options.amountPaise !== 'number'
          || options.amountPaise <= 0 || !options.currency || !validCheckoutAttemptId( data.paymentAttemptId )
          || ( options.paymentAttemptId !== undefined && options.paymentAttemptId !== data.paymentAttemptId )
        )
        {
          return recoverPrepared();
        }

        // A quote change between review and prepare must never open a payment modal.
        // Exact integer paise equality is checked BEFORE invoking the provider SDK.
        if ( options.currency !== 'INR' || options.amountPaise !== expectedTotalPaise ) {
          return recoverPrepared();
        }

        const sdkReady = await loadRazorpaySdk();
        // Another tab can change the basket or Vault service intent while
        // prepare or SDK loading is in flight. Never present the old order as
        // payment for the newly selected basket.
        let sameBasket = false;
        try { sameBasket = basketFingerprint() === reviewedBasket; } catch { /* Storage unavailable. */ }
        if ( !sdkReady || !window.Razorpay || !sameBasket )
        {
          return recoverPrepared();
        }

        const attemptId = String( data.paymentAttemptId );
        let failedWindow = false;
        clearFailedPaymentWindow( attemptId );
        // Server-decided: Custom Checkout (our own method screen, razorpay.js) or the Standard
        // modal. Same options, same handler/ondismiss/payment.failed contract either way.
        const RazorpayModal = customCheckoutSelected( data.checkoutUi ) ? CustomCheckoutModal : window.Razorpay;
        const razorpay = new RazorpayModal( {
          ...SINGLE_PAYMENT_WINDOW_OPTIONS,
          key: options.keyId,
          amount: options.amountPaise,
          currency: options.currency,
          order_id: options.orderId,
          /*
           * THE BRAND HALF OF THE MODAL, and it is the ONLY half this block decides. `key`,
           * `amount`, `currency` and `order_id` above all come from the server's prepare
           * response and are untouched - the browser still never names a figure or an order.
           *
           * `theme.color` is `colors.primary` from src/lib/design-tokens.ts (#1a3a2a, the dark
           * forest green that tokens.css publishes as --accent / --color-primary), imported
           * rather than written as a hex so the pay modal cannot drift from the site it opened
           * from. The lime (#d1f470) is deliberately NOT used here: Razorpay tints its primary
           * BUTTON with this value and paints white label text on it, and lime measures about
           * 1.4:1 against white - the same measurement that already disqualified it as a mark in
           * BrandLockup. The green is the colour the rest of the site uses for a primary action.
           */
          name: 'WECARE.DIGITAL',
          description: checkoutDescription( lineItems ),
          image: LOGO_URL,
          theme: { color: colors.primary },
          prefill: options.prefill,
          handler: async ( result: RazorpaySuccess ) => {
            if ( railTerminalRef.current ) return;
            // Latched BEFORE verify runs. This is what makes it hold on a LOST response: the
            // request throwing is exactly the case where money may have moved and there is no
            // body to read. Setting it after the fetch would leave the catch arm with a live CTA.
            railTerminalRef.current = true;
            setRailTerminal( true );
            modalOpenRef.current = false;
            setModalOpen( false );
            try {
              if ( result.razorpay_order_id !== options.orderId ) {
                goToCheckoutStatus( attemptId, reviewedBasket );
                return;
              }
              const verified = await fetch( VERIFY_CHECKOUT_URL, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${ session.accessToken }`,
                },
                body: JSON.stringify( {
                  action: 'verify',
                  razorpay_payment_id: result.razorpay_payment_id,
                  razorpay_order_id: result.razorpay_order_id,
                  razorpay_signature: result.razorpay_signature,
                } ),
              } );
              const verdict = await verified.json().catch( () => ( {} ) ) as {
                status?: string;
                paymentAttemptId?: string;
              };
              if ( verified.ok && String( verdict.status || '' ).toUpperCase() === 'VERIFIED_PAID'
                && verdict.paymentAttemptId === attemptId )
              {
                /*
                 * THE FINALIZATION THE DOCBLOCK AT THE TOP OF THIS FILE PROMISES. "Cart/resume
                 * data is kept until a VERIFIED_PAID finalization" was half-implemented: the
                 * keeping worked, the finalization did not exist, so `clearCart` shipped as dead
                 * code and EVERY paid order left its lines in the browser. The next basket then
                 * silently carried the previous purchase - an over-charge risk for a product
                 * basket, and the whole of the contribution dead end, because a leftover product
                 * plus a contribution is the mixed basket the Checkout button refuses.
                 *
                 * `VERIFIED_PAID` IS THE ONLY MOMENT THIS MAY RUN. It is the single point where
                 * the server has confirmed an authoritative capture. Deliberately NOT on
                 * `OPENED`, on dismiss, on `payment.failed`, on the two verify-failure arms
                 * below, or on `CHECKOUT_AMBIGUOUS` - the resume data is exactly what lets an
                 * unresolved attempt be recovered, and emptying the cart on a pending or failed
                 * state destroys it.
                 *
                 * The two reservation slots go with it, so the next basket mints a fresh request
                 * key rather than resuming the one this payment just consumed.
                 *
                 * It cannot race the success screen: /checkout/status/ is a full navigation that
                 * reads the attempt from the server by id and never reads the cart, and the
                 * `assign` below is the last statement on this path.
                 */
                // The cart can change in another tab while the provider is open.
                // A verified capture must never discard that newer basket.
                if ( basketFingerprint() === reviewedBasket ) {
                  clearCart();
                  window.sessionStorage.removeItem( CHECKOUT_REQUEST_KEY );
                  window.sessionStorage.removeItem( CHECKOUT_REQUEST_BASKET );
                }
                // The same hand-off as every other path: remember the attempt, then navigate.
                goToCheckoutStatus( attemptId, reviewedBasket );
                return;
              }
              /*
               * ANY OTHER ANSWER, OR NONE, HANDS OFF TO THE STATUS SCREEN. Razorpay has returned a
               * payment for this attempt, so the money may have moved whatever verify said: a lost
               * response, a 503, or NOT_CAPTURED while the capture is still settling. The Razorpay
               * webhook settles the attempt independently, and /checkout/status/ polls exactly
               * that and opens the order page once it is paid. Staying here left the customer on
               * a latched cart, told to "check your orders". The screen never says a charge was
               * or was not made; the cart is emptied there only if this attempt is reported PAID.
               */
              goToCheckoutStatus( attemptId, reviewedBasket );
            } catch {
              // The verify request itself failed. Same hand-off: the attempt is the one Razorpay
              // just returned, and the status screen asks the server about it.
              goToCheckoutStatus( attemptId, reviewedBasket );
            }
          },
          modal: {
            ondismiss: () => {
              modalOpenRef.current = false;
              setModalOpen( false );
              if ( railTerminalRef.current || failedWindow ) return;
              // Automatically check the exact attempt; never reopen the modal from this callback.
              goToCheckoutStatus( attemptId, reviewedBasket );
            },
          },
        } );
        expireOnPaymentFailure( razorpay, () => {
          if ( railTerminalRef.current ) return;
          failedWindow = true;
          modalOpenRef.current = false;
          setModalOpen( false );
          goToCheckoutStatus( attemptId, reviewedBasket );
        } );
        setPendingAttempt( { id: attemptId, basket: reviewedBasket } );
        modalOpenRef.current = true;
        setModalOpen( true );
        try { razorpay.open(); }
        catch {
          modalOpenRef.current = false;
          setModalOpen( false );
          goToCheckoutStatus( attemptId, reviewedBasket );
          return { kind: 'NAVIGATED' };
        }
        return { kind: 'OPENED' };
      }

      if ( data.reason === 'CUSTOMER_PAYMENT_IN_FLIGHT' || data.reason === 'CUSTOMER_PAYMENT_REVIEW_REQUIRED' )
      {
        // This is NOT the basket currently displayed. Never associate another
        // attempt with it or clear it after the other payment is confirmed.
        try {
          window.sessionStorage.removeItem( CHECKOUT_REQUEST_KEY );
          window.sessionStorage.removeItem( CHECKOUT_REQUEST_BASKET );
        } catch { /* Storage is optional. */ }
        void Router.replace( CHECKOUT_RECOVERY, undefined, { shallow: true } );
        return { kind: 'NAVIGATED' };
      }

      if ( status === 'CHECKOUT_AMBIGUOUS' && data.paymentAttemptId )
      {
        goToCheckoutStatus( String( data.paymentAttemptId ), reviewedBasket );
        return { kind: 'NAVIGATED' };
      }

      if ( status === 'CHECKOUT_REJECTED' )
      {
        // The reason travels with the refusal now, because exactly ONE of them is recoverable by
        // a retry: `INTENT_CHANGED` means the reservation was taken against a fingerprint that
        // has since moved for a reason the browser cannot observe. `proceed` rotates the key once
        // for that one; every other reason still latches on the first refusal.
        return { kind: 'CHECKOUT_REJECTED', reason: String( data.reason || '' ) };
      }

      // The contribution arms. These codes could not arrive on this route before Phase 2 -- the
      // conditions existed, but `_website_prepare` had no arm for them and they fell through to a
      // generic 503 the browser reads as transient.
      if ( status === 'CONTRIBUTION_AMOUNT_INVALID' ) return { kind: 'CONTRIBUTION_AMOUNT_INVALID' };
      if ( status === 'CONTRIBUTION_NOT_ALONE' ) return { kind: 'CONTRIBUTION_NOT_ALONE' };
      if ( status === 'CONTRIBUTION_UNAVAILABLE' ) return { kind: 'CONTRIBUTION_UNAVAILABLE' };
      if ( status === 'CONTRIBUTION_REDEMPTION_NOT_ALLOWED' )
      {
        return { kind: 'CONTRIBUTION_REDEMPTION_NOT_ALLOWED' };
      }
      if ( status === 'CONTRIBUTION_NOT_PAYABLE' ) return { kind: 'CONTRIBUTION_NOT_PAYABLE' };
      // Phase O-1 service refusals, one sentence each, all before any money moves.
      if ( isServiceRefusal( status ) )
      {
        return { kind: 'SERVICE_REFUSED', message: SERVICE_REFUSAL_MESSAGES[ status ] };
      }
      // Single-item server preflight: this 409 is before payment initiation.
      if ( status === 'SHORT_CHECKOUT_ONE_ITEM' ) return { kind: 'SHORT_CHECKOUT_ONE_ITEM' };
      // The Cart V2 arms, in the vocabulary `_create` already speaks.
      if ( status === 'CART_RESET_REQUIRED' ) return { kind: 'CART_RESET_REQUIRED' };
      if ( status === 'CART_NOT_PAYABLE' ) return { kind: 'CART_NOT_PAYABLE' };
      if ( status === 'CART_RECONCILIATION_REQUIRED' )
      {
        return { kind: 'CART_RECONCILIATION_REQUIRED' };
      }
      if ( status === 'ITEMS_UNAVAILABLE' ) return { kind: 'ITEMS_UNAVAILABLE' };
      if ( status === 'QUANTITY_REDUCED' ) return { kind: 'QUANTITY_REDUCED' };

      // PAYMENT_REQUEST_SENT hands off to the hosted status screen, which owns the honest copy for
      // an attempt that is genuinely in flight. NO claim about a charge is made here in either
      // direction: the request has left and only the server knows where it stands.
      if ( status === 'PAYMENT_REQUEST_SENT' && data.paymentAttemptId )
      {
        // If a server/provider mismatch ever slips past the pre-send check, do not
        // invite another request. Inspect the in-flight attempt on the status screen.
        if ( data.amountPaise !== expectedTotalPaise )
        {
          goToCheckoutStatus( String( data.paymentAttemptId ), reviewedBasket );
          return { kind: 'NAVIGATED' };
        }
        // Message acceptance is NOT a charge; status waits for verified capture.
        goToCheckoutStatus( String( data.paymentAttemptId ), reviewedBasket );
        return { kind: 'NAVIGATED' };
      }

      if ( status === 'PAYMENT_INITIATION_DISABLED' ) return { kind: 'PAYMENT_INITIATION_DISABLED' };

      // 409 readiness-blocked.
      if ( status === 'PAYMENT_UNAVAILABLE' ) return { kind: 'PAYMENT_UNAVAILABLE' };

      // Empty cart per the server.
      if ( status === 'LINE_ITEMS_REQUIRED' ) return { kind: 'LINE_ITEMS_REQUIRED' };

      // A sender timeout can happen AFTER Meta accepted Review and Pay. Never
      // tell the customer to retry or claim no message was sent in this case.
      if ( status === 'SEND_FAILED' && data.sendUnconfirmed === true )
      {
        if ( data.paymentAttemptId )
        {
          goToCheckoutStatus( String( data.paymentAttemptId ), reviewedBasket );
          return { kind: 'NAVIGATED' };
        }
        return { kind: 'LOST' };
      }
      // A definite sender refusal is different: no payment request was delivered.
      if ( status === 'SEND_FAILED' ) return { kind: 'SEND_FAILED' };

      // A cart item is no longer available in the store (retired/out-of-stock product or variant).
      // Permanent and caller-fixable: tell the customer to remove it, do not imply a system failure.
      if ( status === 'CART_ITEM_UNAVAILABLE' )
      {
        return { kind: 'ITEM_UNAVAILABLE' };
      }

      // Priced/currency/catalogue problems. The request was refused, so nothing was charged.
      if (
        status === 'UNSUPPORTED_CURRENCY' || status === 'AMOUNT_NOT_SETTLED'
        || status === 'CATALOGUE_UNAVAILABLE'
      )
      {
        return { kind: 'PRICING_UNAVAILABLE' };
      }

      // Anything unrecognised: fail honestly rather than implying success.
      return { kind: 'UNRECOGNISED' };
    }
    catch
    {
      // A lost response cannot prove that the request never reached the server.
      return { kind: 'LOST' };
    }
  }, [] );

  /**
   * ACT ON ONE `prepare` OUTCOME, EXACTLY ONCE.
   *
   * Named `applyOutcome` and not `act`, because `act` is testing-library's.
   *
   * Every sentence below is the one the evidence supports, and nothing else: "no charge was made"
   * appears only on an outcome that means the request never reached the payment rail. Like
   * `postPrepare`, it takes what it needs as arguments and closes over no state.
   */
  const applyOutcome = useCallback( ( outcome: Outcome, session: CustomerSession ): void => {
    // The rail was entered, or the browser was handed off. The server has now priced the cart
    // against the saved row, so a later refusal is a real refusal rather than a stale read.
    if ( outcome.kind === 'OPENED' || outcome.kind === 'NAVIGATED' )
    {
      justSavedRef.current = false;
      return;
    }

    if ( outcome.kind === 'QUOTE_CHANGED' )
    {
      setQuote( null );
      setQuoteFor( '' );
      setQuoteRevision( previous => previous + 1 );
      setNotice( { kind: 'quiet', message:
        'The payable amount changed. Review the updated price breakdown before paying.' } );
      return;
    }

    if ( outcome.kind === 'UNAUTHORIZED' )
    {
      // Preserve the explicit website checkout context across sign-in.
      const channel = selectedCheckoutChannelRef.current;
      if ( channel ) stashPendingAction( { kind: 'checkout', channel } );
      try { clearSession(); } catch { /* continue to the explicit sign-in route */ }
      openSignIn();
      return;
    }

    if ( outcome.kind === 'LEGAL_ACCEPTANCE_REQUIRED' )
    {
      // `proceed` already tried to record acceptance and re-post once; this is what is left.
      const stale = legalStaleRef.current;
      legalStaleRef.current = false;
      setNotice( { kind: 'error', message: stale
        ? 'Our Terms were updated. Refresh the page, then choose Checkout again. Nothing was charged.'
        : 'Could not continue to payment. Please try again. Nothing was charged.' } );
      return;
    }

    if ( outcome.kind === 'PROFILE_REQUIRED' )
    {
      setCheckoutAccessToken( session.accessToken );
      // Retain the owned profile so the customer can complete only missing answers.
      setProfileMode( 'create' );
      setProfileStatus( 'required' );
      setShowProfile( true );
      setNotice( { kind: 'quiet', message: publicActionText( 'blocked' ) } );
      return;
    }

    // The server has the profile and refuses the ADDRESS, so the address form is the thing to
    // open - not the whole creation flow the customer already completed.
    if ( outcome.kind === 'DELIVERY_DETAILS_REQUIRED' )
    {
      setProfileMode( 'create' );
      setProfileStatus( 'required' );
      setShowProfile( true );
      setNotice( { kind: 'quiet', message: publicActionText( 'blocked' ) } );
      return;
    }

    // NOT THE CUSTOMER'S MISTAKE, so no editor opens. The address is known-good; the store has no
    // delivery method that serves it, which needs a shipping rule on our side. The cart survives,
    // the same way PAYMENT_INITIATION_DISABLED leaves it alone.
    if ( outcome.kind === 'DELIVERY_METHOD_UNAVAILABLE' )
    {
      setPaymentBlocked( true );
      setNotice( {
        kind: 'quiet',
        message: 'We could not get a delivery option for this address. Nothing was charged.',
      } );
      return;
    }

    if ( outcome.kind === 'CHECKOUT_REJECTED' )
    {
      setPaymentBlocked( true );
      setNotice( { kind: 'error', message: NOT_PREPARED } );
      return;
    }

    // ── the contribution refusals ──────────────────────────────────────────────
    // None of these latches `paymentBlocked`: every one is either an amount the customer can
    // change, a basket they can fix, or a configuration state that has nothing to do with them.
    if ( outcome.kind === 'CONTRIBUTION_AMOUNT_INVALID' )
    {
      setNotice( { kind: 'quiet', message: CONTRIBUTION_HELP } );
      return;
    }
    if ( outcome.kind === 'CONTRIBUTION_NOT_ALONE' )
    {
      // NOW THE ONLY PLACE THIS SENTENCE APPEARS. There is no browser-side mixed-basket refusal
      // to agree with any more -- the server narrowed this code to two contribution lines, which
      // only a crafted request builds -- so this arm is both the sole call site and the sole way
      // the customer ever sees it. Still word for word the server's own message.
      setNotice( { kind: 'quiet', message: CONTRIBUTION_ALONE_MESSAGE } );
      return;
    }
    if ( outcome.kind === 'CONTRIBUTION_UNAVAILABLE' )
    {
      setNotice( { kind: 'quiet', message: CONTRIBUTION_UNAVAILABLE_MESSAGE } );
      return;
    }
    if ( outcome.kind === 'CONTRIBUTION_REDEMPTION_NOT_ALLOWED' )
    {
      // Copy that NAMES the action, because this one is recoverable -- unlike the
      // misconfiguration refusal, which looks the same to the server and is not.
      setNotice( {
        kind: 'quiet',
        message: 'A contribution takes no discount. Remove it to continue.',
      } );
      return;
    }
    if ( outcome.kind === 'CONTRIBUTION_NOT_PAYABLE' )
    {
      // `error` rather than `quiet`: unlike the four above, this one is not something the
      // customer did and not something they can undo, so it is the page's own failure to report
      // rather than a gentle correction. It still does not latch `paymentBlocked` -- no payment
      // was attempted, and a dashboard setting can be fixed between two presses.
      setNotice( { kind: 'error', message: CONTRIBUTION_NOT_PAYABLE_MESSAGE } );
      return;
    }

    // Phase O-1: shown as an error and deliberately NOT latched -- nothing was charged, and the
    // customer (or a dashboard fix) can clear every one of these between two presses.
    if ( outcome.kind === 'SERVICE_REFUSED' )
    {
      setNotice( { kind: 'error', message: outcome.message } );
      return;
    }

    // The backend refused the proposed order shape before creating a PaymentAttempt.
    // Do not misreport this as an ambiguous or possibly captured payment.
    if ( outcome.kind === 'SHORT_CHECKOUT_ONE_ITEM' )
    {
      setPaymentBlocked( true );
      setNotice( {
        kind: 'quiet',
        message: 'Choose one item to continue. Nothing has been charged.',
      } );
      return;
    }

    // ── the Cart V2 refusals ───────────────────────────────────────────────────
    if ( outcome.kind === 'CART_RESET_REQUIRED' )
    {
      // The ONE outcome arm that carries an action rather than only words. The excess lines are on
      // the SERVER cart, which nothing on this page can touch, so "review your cart" would name
      // an action the customer cannot perform. `resetCart` abandons the server pointer only; the
      // browser cart is untouched and the next prepare rebuilds the server cart from it.
      setCartResetOffered( true );
      setNotice( {
        kind: 'quiet',
        message: 'Your saved cart has too many items to update. Start a new cart.',
      } );
      return;
    }
    if ( outcome.kind === 'CART_NOT_PAYABLE' )
    {
      setNotice( { kind: 'error', message: 'Please review your cart and try again.' } );
      return;
    }
    if ( outcome.kind === 'CART_RECONCILIATION_REQUIRED' )
    {
      setNotice( { kind: 'quiet', message: 'Your cart is being updated. Please try again shortly.' } );
      return;
    }
    if ( outcome.kind === 'ITEMS_UNAVAILABLE' )
    {
      setNotice( {
        kind: 'error',
        message: publicActionText( 'blocked' ),
      } );
      return;
    }
    if ( outcome.kind === 'QUANTITY_REDUCED' )
    {
      setNotice( {
        kind: 'error',
        message: 'Some items are available in smaller quantities than you asked for. '
          + 'Please confirm the new amounts.',
      } );
      return;
    }

    // PAYMENT_INITIATION_DISABLED IS ANSWERED HERE, NOT ON THE STATUS SCREEN, and both halves of
    // that are deliberate.
    //
    // WHY IT STAYS ON THIS PAGE. This status means the server's own initiation gate is off, so it
    // stopped before the payment rail: there is backend evidence that nothing reached a provider,
    // which is exactly the condition the approved sentence requires. The status screen cannot
    // carry that sentence, because its viewFor() folds this status in with "we cannot find this
    // attempt" and anything unrecognised - states where the money may in fact have moved - and a
    // claim of no charge is the one wrong answer that cannot be taken back. Keeping the sentence
    // on the page that received the response keeps it pinned to the evidence for it.
    //
    // WHY THE CART SURVIVES. It used to be cleared here, alongside the in-flight case. That was
    // wrong twice over: a disabled gate leaves the shopper nothing to come back to, and the
    // notice below renders inside the items list, so clearing the cart would have replaced the
    // explanation with "Your cart is empty." The attempt the server recorded is not payable, so
    // the cart is still the shopper's.
    if ( outcome.kind === 'PAYMENT_INITIATION_DISABLED' )
    {
      setPaymentBlocked( true );
      setNotice( { kind: 'quiet', message: NOT_PREPARED } );
      return;
    }

    // 409 readiness-blocked. The server refused before reaching the payment rail, so the same
    // evidence holds and the same sentence is the honest one.
    if ( outcome.kind === 'PAYMENT_UNAVAILABLE' )
    {
      setPaymentBlocked( true );
      setNotice( { kind: 'quiet', message: NOT_PREPARED } );
      return;
    }

    // Empty cart per the server: reflect the empty state.
    if ( outcome.kind === 'LINE_ITEMS_REQUIRED' )
    {
      setItems( readCart() );
      return;
    }

    // The message did not go out. The attempt exists and nothing was charged, so a retry is safe.
    if ( outcome.kind === 'SEND_FAILED' )
    {
      setPaymentBlocked( true );
      setNotice( {
        kind: 'quiet',
        message: publicActionText( 'failure' ),
      } );
      return;
    }

    if ( outcome.kind === 'PRICING_UNAVAILABLE' )
    {
      setPaymentBlocked( true );
      setNotice( { kind: 'error', message: NOT_PREPARED } );
      return;
    }

    if ( outcome.kind === 'ITEM_UNAVAILABLE' )
    {
      setPaymentBlocked( true );
      setNotice( {
        kind: 'error',
        message: 'An item in your cart is no longer available. Remove it and try again.',
      } );
      return;
    }

    if ( outcome.kind === 'SDK_UNAVAILABLE' )
    {
      setNotice( { kind: 'error', message: publicActionText( 'failure' ) } );
      return;
    }

    // MALFORMED, LOST and UNRECOGNISED. Safe to claim nothing: a lost response cannot prove the
    // request never reached the server, and the others carried no live attempt to be wrong about.
    // An unknown result may represent an active payment. Do not invite another attempt.
    railTerminalRef.current = true;
    setRailTerminal( true );
    setNotice( { kind: 'error', message: publicActionText( 'blocked' ) } );
  }, [] );

  const runCheckout = useCallback( async ( channel?: CheckoutChannel, reviewedSession?: string ): Promise<void> => {
    // One website checkout screen. Payment is always an explicit Razorpay action.
    if ( !WEBSITE_FULL_CART_QUOTE_ENABLED ) {
      setNotice( { kind: 'quiet', message:
        publicActionText( 'blocked' ) } );
      return;
    }
    if ( contributionSelectionError || modalOpenRef.current || basketClaimBusyRef.current ) return;
    // Legacy channel hints must never start a WhatsApp payment from the site.
    if ( channel === 'whatsapp' ) {
      setNotice( { kind: 'quiet', message: 'Choose Pay to continue.' } );
      return;
    }
    const chosenChannel: CheckoutChannel = 'website';
    void checkoutChannel;
    selectedCheckoutChannelRef.current = chosenChannel;
    // AHEAD of the notice reset, deliberately: a re-entry -- from CheckoutProfile's onSaved, or
    // a stray click -- must neither re-enter the rail nor wipe the explanation already on screen.
    if ( railTerminalRef.current ) return;
    // THE IN-FLIGHT LATCH IS NOT HERE. It is `proceedInFlightRef`, in `proceed`, which is the only
    // caller of this function -- see that docstring for the measured double-fire it fixes and for
    // why it is a wrapper rather than a check bolted in at this line. An inline latch was tried
    // and removed: it sat ABOVE the one-shot consume below and did not disarm it, so a call it
    // turned away left `resetCart` armed for the next click, which is the exact leak the consume's
    // placement exists to prevent. The wrapper disarms the one-shot on the path it refuses.
    setNotice( { kind: 'none' } );
    setCartResetOffered( false );

    // THE ONE-SHOT IS CONSUMED ON ENTRY, beside the control it answers, and the placement is the
    // whole guarantee rather than a tidy-up.
    //
    // It used to be read immediately before the first `postPrepare`, with SIX `return`s above that
    // point -- the mixed-basket refusal, a `restoreSession()` throw, an empty basket, and the
    // `status === 'required'` arm that opens the address editor and returns WITHOUT navigating
    // away. Arm the flag with "Start a new cart", hit any of them, and the flag survived: the next
    // Checkout click posted `resetCart: true` and the server abandoned a saved cart nobody asked
    // to discard. `setCartResetOffered(false)` is on the line above, so the control vanished while
    // the flag it armed stayed armed -- the docstring on `resetCartRef` promised exactly the
    // property the old position did not hold.
    //
    // Consuming it here makes the one-shot independent of WHICH branch returns. The cost of
    // consuming it on a branch that never posts is that the customer clicks "Start a new cart"
    // again after fixing the basket, which is the recoverable direction: the control is re-offered
    // by the next `CART_RESET_REQUIRED`, and the alternative is a silent destructive write.
    //
    // The `railTerminalRef` return above is deliberately NOT covered, and cannot leak: nothing
    // clears that ref, so once it is set every later `proceed` returns on that same line and no
    // `postPrepare` can ever carry the flag again.
    const resetCart = resetCartRef.current;
    resetCartRef.current = false;

    // THE MIXED-BASKET REFUSAL THAT USED TO SIT HERE IS GONE, and nothing replaced it.
    //
    // Owner decision, 2026-10-06: a product and a contribution are paid together. There is no
    // longer a local fact to refuse on, so the basket goes to the server and is priced like any
    // other order. The server's `_contribution_request` returns `None` for a mix, which puts it
    // on the ordinary path -- fee-bearing quote, ordinary delivery handling -- rather than on the
    // fee-exempt contribution path.
    //
    // ONE-SHOT NOTE, since the consume above was positioned partly because of this return: the
    // early returns it defends against are still there (`restoreSession()` throwing, an empty
    // basket, an unresolved variant, the `status === 'required'` address arm), so its placement
    // is unchanged and still load-bearing.

    // AUTH GATE. No session -> sign-in first, cart preserved in localStorage. No create call.
    let session;
    try { session = getSession() || await restoreSession(); }
    catch {
      setNotice( { kind: 'quiet', message: 'Sign-in is temporarily unavailable. Please try again.' } );
      return;
    }
    if ( !session )
    {
      // Keep the website checkout context across WhatsApp OTP. A fresh click is required after sign-in.
      stashPendingAction( { kind: 'checkout', channel: chosenChannel } );
      openSignIn();
      return;
    }

    if ( reviewedSession && session.accessToken !== reviewedSession ) {
      setNotice( { kind: 'quiet', message: 'Your sign-in changed. Review the amount and choose Checkout again.' } );
      return;
    }

    // THE TOKEN HOIST, and it is load-bearing rather than tidy. The editor is gated on
    // `showProfile && checkoutAccessToken` and the token starts ''. Any arm below that opens the
    // editor without passing through here would leave a customer reading "Add your delivery
    // address to continue" above NO FORM - the same dead-end class this phase exists to remove.
    setCheckoutAccessToken( session.accessToken );

    // ASK THE READINESS QUESTION FIRST, AND BRANCH ON THE LOCAL, NOT ON THE STATE.
    //
    // `profileStatus` is a `useState` value captured in this `useCallback`'s closure, so
    // `setProfileStatus(...)` does NOT change it for the remainder of this invocation. Branching
    // on the state after setting it means the 'ready' arm is never taken on a first click and the
    // whole first-click path falls through every branch. `deriveStatus` is pure precisely so this
    // can branch on its RETURNED value; `setProfileStatus` is still called, as a cache for the
    // next render and the next click.
    let status = profileStatus;
    if ( status === 'unknown' || status === 'checking' )
    {
      setProfileStatus( 'checking' );
      const reply = await loadProfileStatus( session.accessToken );
      const saved = reply ? profileFrom( reply ) : null;
      status = reply ? deriveStatus( String( reply.status || '' ), Boolean( reply.addressComplete ), checkoutDetailsComplete( saved ) && reply.profileComplete !== false ) : 'unknown';
      if ( reply ) setProfile( saved );
      setProfileStatus( status );
    }

    // The same customer details are required for every new website purchase.
    // The server independently checks the owned profile before payment.
    if ( status === 'required' )
    {
      setProfileMode( 'create' );
      setShowProfile( true );
      setNotice( { kind: 'none' } );
      return;
    }

    setPaymentBlocked( false );
    const currentItems = readCart();
    if ( !isSingleCartItem( currentItems ) ) {
      setItems( currentItems );
      setNotice( { kind: 'quiet', message: 'Choose one item to continue.' } );
      return;
    }
    // New website checkout is one item, one unit. The server independently enforces it.
    const unresolved = currentItems.find( needsVariantSelection );
    if ( unresolved )
    {
      setItems( currentItems );
      setPaymentBlocked( true );
      setNotice( {
        kind: 'quiet',
        message: 'Choose a current product option below before secure payment.',
      } );
      return;
    }
    let lineItems: CheckoutLineItem[];
    try { lineItems = toLineItems( currentItems ); }
    catch {
      setItems( currentItems );
      setNotice( { kind: 'quiet', message: publicActionText( 'failure' ) } );
      return;
    }
    if ( lineItems.length === 0 ) {
      setItems( readCart() );
      return;
    }
    if ( !quote || quoteFor !== basketFingerprint( lineItems ) || quoteLoading ) {
      setNotice( { kind: 'quiet', message:
        'Wait for the verified price breakdown before choosing a payment method.' } );
      setQuoteRevision( previous => previous + 1 );
      return;
    }
    const expectedTotalPaise = quote.charges.totalPaise;
    if ( currentItems.length === 1 && isContributionItem( currentItems[0] ) && expectedTotalPaise !== CONTRIBUTION_PAYABLE_PAISE ) {
      setNotice( { kind: 'error', message: CONTRIBUTION_NOT_PAYABLE_MESSAGE } );
      return;
    }

    if (currentItems.some(isSubscribeItem) && (quote.subscriptionVersion !== SUBSCRIBE_VERSION || expectedTotalPaise !== SUBSCRIBE_APPROVED_TOTAL_PAISE)) {
      setNotice({kind:'error',message:'Subscription price is not available. Nothing has been charged.'});
      return;
    }

    // Payment is initiated from this reviewed one-product cart, without a second chooser page.
    // The two existing server actions, their idempotency key, and verification remain unchanged.
    setBusy( true );
    try
    {
      // Load the provider UI before reserving a gateway attempt.
      if ( !await loadRazorpaySdk() ) {
        setNotice( { kind: 'error', message: 'Could not open secure payment. Check your connection or browser settings, then try again. No new payment was started.' } );
        return;
      }
      // MUST STAY A `let`: the rotation below reassigns it, so "tidying" this into a `const`
      // breaks that block rather than the line it is on.
      //
      // ONLY THE FIRST POST OF THIS INVOCATION CARRIES `resetCart` -- it was read and cleared at
      // the top of `proceed`, and the retry and the rotation below deliberately omit it: both are
      // re-posts of a request whose cart was already abandoned, and abandoning it a second time
      // would mint a third cart.
      let outcome = await postPrepare( session, lineItems, expectedTotalPaise, quoteFor, resetCart );

      // ONE BOUNDED RETRY AFTER A SAVE. `phone-index` is a GLOBAL secondary index and cannot be
      // read strongly consistent, so a `prepare` issued seconds after a save can legitimately see
      // the pre-save row and refuse an address that is already stored. The ref is cleared BEFORE
      // the retry so this cannot loop, and only the SECOND refusal reaches the editor-opening
      // arms. `busy` stays true across the wait, so the CTA stays disabled throughout.
      if (
        ( outcome.kind === 'DELIVERY_DETAILS_REQUIRED' || outcome.kind === 'PROFILE_REQUIRED' )
        && justSavedRef.current
      )
      {
        justSavedRef.current = false;
        await sleep( POST_SAVE_RETRY_MS );
        outcome = await postPrepare( session, lineItems, expectedTotalPaise, quoteFor );
      }

      // TERMS AND PRIVACY ARE ACCEPTED BY PAYING. The line beside the Checkout button says so,
      // and the server still refuses a prepare until acceptance of the current versions is
      // recorded. So on that refusal this records it through the same profile action
      // (same documents, same confirmations) and re-posts once.
      if ( outcome.kind === 'LEGAL_ACCEPTANCE_REQUIRED' )
      {
        const recorded = await recordLegalAcceptance( session.accessToken, 'pay-click' );
        if ( recorded.kind === 'ok' && recorded.accepted )
          outcome = await postPrepare( session, lineItems, expectedTotalPaise, quoteFor );
        else if ( recorded.kind === 'expired' ) outcome = { kind: 'UNAUTHORIZED' };
        else if ( recorded.kind === 'profile-required' ) outcome = { kind: 'PROFILE_REQUIRED' };
        else if ( recorded.kind === 'stale' ) legalStaleRef.current = true;
      }
      // ONE ROTATION ON `INTENT_CHANGED`, and this is the ONE `CHECKOUT_REJECTED` reason a
      // rotation can clear.
      //
      // The reservation was taken against a fingerprint that has since moved for a reason the
      // browser cannot observe: `intent_fingerprint` keeps `cart_revision` AND `snapshot_hash`,
      // and `checkout_pricing.basket_hash`'s own docstring records as MEASURED that the website
      // prepare path writes to the server cart on every call -- so a second prepare of an UNEDITED
      // basket can present a different `snapshot_hash`. Every reason the browser CAN predict is
      // already handled by the basket-scoped key, so this is off the common path.
      //
      // It lives HERE and not in `applyOutcome`, and that placement is forced rather than
      // preferred: a re-post must be awaited, `applyOutcome` is `useCallback(..., [])` returning
      // void, and calling it from inside its own initialiser is a use-before-define. `proceed` is
      // async, already holds `lineItems`, and already has exactly this shape in the retry above.
      //
      // THE BOUND IS THE ABSENCE OF A LOOP, and nothing else. This block is straight-line code
      // reached once per `proceed`, so one rotation per click is structural. It previously also
      // carried a `rotated` local guarding its own condition; that flag was dead -- `!rotated` was
      // unconditionally true at its single evaluation and the assignment was never read -- so it
      // was removed rather than left reading as a guarantee it did not provide. Do NOT wrap this in
      // a loop: the bound would go with it.
      //
      // One rotation is also provably SUFFICIENT: the second post cannot answer `INTENT_CHANGED` at
      // all, because both slots were just removed, so `getCheckoutRequestKey` mints a key no
      // reservation holds and the server's reservation WINS rather than losing.
      //
      // It cannot mint a second gateway order: the one-live-payment guard is keyed on the CART,
      // not on the request key, and it runs before the reservation is attempted. The re-post
      // either prepares cleanly or is refused as `CHECKOUT_AMBIGUOUS`, which this page already
      // handles by navigating to /checkout/status/.
      //
      // A non-`INTENT_CHANGED` `CHECKOUT_REJECTED` still latches on the FIRST refusal, unchanged.
      if ( outcome.kind === 'CHECKOUT_REJECTED' && outcome.reason === 'INTENT_CHANGED' )
      {
        if ( typeof window !== 'undefined' )
        {
          window.sessionStorage.removeItem( CHECKOUT_REQUEST_KEY );
          window.sessionStorage.removeItem( CHECKOUT_REQUEST_BASKET );
        }
        outcome = await postPrepare( session, lineItems, expectedTotalPaise, quoteFor );
      }

      applyOutcome( outcome, session );
    }
    finally
    {
      setBusy( false );
    }
    // `postPrepare` and `applyOutcome` are `useCallback(..., [])`, so they are referentially
    // stable for the life of this component and cannot go stale. The only live dependencies are
    // the two pieces of state read above.
  }, [ profileStatus, checkoutChannel, quote, quoteFor, quoteLoading, contributionSelectionError, applyOutcome, postPrepare ] );

  /**
   * THE ONLY WAY INTO A CHECKOUT RUN, and it is a latch and nothing else.
   *
   * A thin wrapper rather than a check bolted inside `runCheckout`, for two reasons that are both
   * about the guarantee rather than about style:
   *
   *   1. `runCheckout` has fourteen `return` statements. A `finally` has to wrap the WHOLE body
   *      to clear the latch on every one of them, and wrapping a 200-line body in a `try` makes
   *      the diff the body rather than the fix -- so the next reader cannot see what changed.
   *   2. A latch that lives outside the function it guards cannot be defeated by an early return
   *      added later. There is no path into the run that skips it, because there is no other
   *      caller: `onClick` and `startNewCart` both call THIS.
   *
   * CHECK-AND-SET, SYNCHRONOUSLY, BEFORE THE FIRST `await`. JavaScript is single-threaded, so
   * nothing can interleave between the read and the write; that is what makes a ref sufficient
   * here where React state is not.
   *
   * THE RESET ONE-SHOT IS DISARMED ON A REFUSED ENTRY, which is not optional. `startNewCart` arms
   * `resetCartRef` and then calls this; if the latch turns that call away, a flag the customer
   * armed would survive into their NEXT click and abandon a saved cart on an ordinary Checkout
   * press. `resetCartRef`'s own docstring calls that out as the failure to avoid. The cost is one
   * more click on "Start a new cart" after the in-flight run finishes -- and the control is
   * re-offered by the next `CART_RESET_REQUIRED`, so the recoverable direction is the one taken.
   *
   * No notice is set on a refused entry, deliberately. The run in flight is already showing
   * "Preparing…" on the CTA, and "please wait" on top of that explains nothing the customer cannot
   * already see.
   */
  const proceed = useCallback( async ( channel?: CheckoutChannel, reviewedSession?: string ): Promise<void> => {
    if ( proceedInFlightRef.current || modalOpenRef.current || railTerminalRef.current )
    {
      resetCartRef.current = false;
      return;
    }
    proceedInFlightRef.current = true;
    try
    {
      await runCheckout( channel, reviewedSession );
    }
    finally
    {
      proceedInFlightRef.current = false;
    }
  }, [ runCheckout ] );

  /**
   * Re-post the SAME prepare with `resetCart: true`, the answer to `CART_RESET_REQUIRED`.
   *
   * It goes through `proceed` rather than calling `postPrepare` directly, so the auth gate, the
   * readiness question, the retry and every outcome arm still apply -- a reset is an ordinary
   * checkout with one extra boolean, not a second path. `proceed` consumes the flag ON ENTRY, so
   * if this click is refused before it ever posts -- a mixed basket, a sign-in failure, the
   * address editor -- the flag dies with that invocation rather than silently abandoning a cart on
   * a later click. The customer clicks this again once the refusal is cleared, and the control is
   * re-offered by the next `CART_RESET_REQUIRED`.
   */
  const startNewCart = useCallback( (): void => {
    resetCartRef.current = true;
    setCartResetOffered( false );
    void proceed( selectedCheckoutChannelRef.current );
  }, [ proceed ] );

  useEffect( () => {
    // A saved payment-channel choice is not permission to initiate a charge
    // automatically after OTP. Show the reviewed price and require a fresh click.
    takePendingAction();
  }, [] );

  const isEmpty = ready && !cartUnavailable && !contributionSelectionError && items.length === 0;
  // A closed or failed provider window never needs a manual check: the attempt is read automatically.
  useEffect( () => {
    // One owner for the hand-off: the effect navigates once per attempt, and pendingAttempt stays set so Pay stays disabled.
    if ( pendingAttempt && !modalOpen && !railTerminal && handedOffAttempt.current !== pendingAttempt.id ) {
      handedOffAttempt.current = pendingAttempt.id;
      goToCheckoutStatus( pendingAttempt.id, pendingAttempt.basket );
    }
  }, [ pendingAttempt, modalOpen, railTerminal ] );
  // The status screen leaves this one-shot hint only after the server confirmed retry is safe.
  useEffect( () => scheduleRequest( () => {
    try {
      const hint = window.sessionStorage.getItem( CHECKOUT_NOTICE_KEY );
      if ( hint ) { window.sessionStorage.removeItem( CHECKOUT_NOTICE_KEY ); noticeHintAtMount.current = true; setNotice( { kind: 'quiet', message: hint } ); }
    } catch { /* Presentation only. */ }
  } ), [] );
  // An empty basket with an unfinished payment on the account is routed to its automatic verification.
  useEffect( () => {
    // Arriving from the status screen's return to Pay: do not send the customer straight back.
    if ( !isEmpty || noticeHintAtMount.current ) return undefined;
    const session = getSession();
    if ( !session ) return undefined;
    const controller = new AbortController();
    void fetch( ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout/status', {
      method: 'POST', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ session.accessToken }` },
      body: JSON.stringify( { action: 'active-checkout' } ),
    } ).then( r => r.ok ? r.json() : null ).then( data => {
      if ( data && data.state === 'active' ) void Router.replace( CHECKOUT_RECOVERY, undefined, { shallow: true } );
    } ).catch( () => undefined );
    return () => controller.abort();
  }, [ isEmpty ] );
  const hasContribution = items.some( isContributionItem );
  const contributionOnly = items.length === 1 && hasContribution;
  const contributionNeedsReview = hasContribution && ( !contributionOnly || items[0].quantity !== 1 );
  const needsSingleItem = items.length > 0 && !isSingleCartItem( items );
  const contributionQuoteMismatch = Boolean( contributionOnly && quote && quote.charges.totalPaise !== CONTRIBUTION_PAYABLE_PAISE );
  const reviewedBasketFingerprint = ( (): string => {
    try { return basketFingerprint( toLineItems( items ) ); }
    catch { return ''; }
  } )();
  // The stored cart is only selection intent. Review, form and pricing require an
  // authenticated server profile or quote response; a local session hint is not enough.
  const checkoutAuthenticated = profileArrivalChecked && Boolean( checkoutAccessToken ) && !quoteSignInRequired && !arrivalSessionMissing;
  // Persist the local selection first. A linked WhatsApp basket owns its own
  // token handoff; do not race that claim or lose the token.
  const redirectToSignIn = ready && !cartUnavailable && !contributionSelectionError && items.length > 0
    && profileArrivalChecked && !basketClaimBusy && ( arrivalSessionMissing || quoteSignInRequired );
  useEffect( () => {
    if ( redirectToSignIn && !basketClaimBusyRef.current ) window.location.replace( SIGN_IN_PATH );
  }, [ redirectToSignIn ] );
  const quoteReady = Boolean( checkoutAuthenticated && WEBSITE_FULL_CART_QUOTE_ENABLED && quote && !quoteLoading
    && quoteToken === checkoutAccessToken && quoteFor && quoteFor === reviewedBasketFingerprint
    && profileArrivalChecked && !basketClaimBusy && !contributionSelectionError && !needsSingleItem && !contributionQuoteMismatch && !contributionNeedsReview && !showProfile && !items.some( needsVariantSelection ) );
  // Display the ready amount, or a server preview during the required editor.
  const editorActive = Boolean( checkoutAuthenticated && showProfile && !railTerminal );
  const editorBlocked: boolean = busy || modalOpen || quoteLoading || basketClaimBusy || Boolean( contributionSelectionError )
    || needsSingleItem || contributionNeedsReview || contributionQuoteMismatch || items.some( needsVariantSelection )
    || !WEBSITE_FULL_CART_QUOTE_ENABLED || Boolean( pendingAttempt ) || cartResetOffered;
  const editorQuote = editorActive && !editorBlocked
    && previewQuote?.basket === reviewedBasketFingerprint && previewQuote.token === checkoutAccessToken
    && ( !contributionOnly || previewQuote.quote.charges.totalPaise === CONTRIBUTION_PAYABLE_PAISE )
    ? previewQuote.quote : editorActive && !editorBlocked && quoteFor === reviewedBasketFingerprint && quoteToken === checkoutAccessToken ? quote : null;

  // Consume consent from the actual Checkout click, not from a profile-save
  // success or ordinary quote refresh. A changed total requires a new click.
  useEffect( () => {
    if ( !quoteReady || !quote ) return;
    if ( focusCheckoutAfterSave.current ) {
      focusCheckoutAfterSave.current = false;
      checkoutButton.current?.focus();
    }
    if ( !savedConsentReady.current ) return;
    savedConsentReady.current = false;
    const consent = savePayConsent.current;
    savePayConsent.current = null;
    if ( !consent || busy || modalOpen || railTerminal || pendingAttempt || cartResetOffered
      || Date.now() - consent.startedAt > 120000 || consent.basket !== quoteFor
      || consent.basket !== basketFingerprint() || getSession()?.accessToken !== consent.token ) return;
    if ( consent.quote !== JSON.stringify( quote ) ) {
      setNotice( { kind: 'quiet', message: 'The amount changed. Review the updated total before checkout.' } );
      return;
    }
    void proceed( 'website', consent.token );
  }, [ quoteReady, quote, quoteFor, busy, modalOpen, railTerminal, pendingAttempt, cartResetOffered, proceed ] );
  /**
   * THE WHATSAPP CLAIM SENTENCE, when the claim did not simply work. One line, no amount, no retry
   * button: every outcome's own sentence already names the action that helps, and a button here
   * would re-post a single-use claim. A success says nothing at all - the items appearing in the
   * list is the message.
   *
   * HOISTED OUT OF THE LIST BRANCH because it was unreachable exactly when it mattered most. It
   * used to live inside `items.length > 0`, so a customer whose cart was EMPTY - which is the
   * state every refusal arrives in for anyone who has just paid, and the state the stale-saved-cart
   * retry is for - read nothing at all and was left on "Your cart is empty." with no explanation
   * of the link they had just opened. Rendered in both branches from one definition, in the same
   * position within the list branch as before, so nothing moves for a customer who has items.
   */
  const basketClaimLine = basketClaimBusy || basketClaim ? (
    <p className="cart-status" role="status" data-wc-basket-claim="true">
      { basketClaimBusy ? 'Checking your linked basket…' : basketClaim }
    </p>
  ) : null;

  return (
    <>
      <Head>
        <title>{ buildPageTitle( 'Checkout' ) }</title>
        {/* Customer-session, per-person: never indexed. */}
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      {/* UNIFIED TOP HERO (owner 2026-10-13): every public page carries the same frame + lime pill
          + sub via the shared RotatingHero. The rotation has a visible pause control and
          respects reduced motion. The global action dock is mounted once by _app. */}
      <RotatingHero
        ariaLabel="WECARE.DIGITAL customer"
        { ...CHECKOUT_REVIEW_HERO }
        mobileFoundation
        compact
      >
        <section className="cart-in unified-checkout-container public-auth-task-container" data-public-task-frame={ !ready || busy || quoteLoading || checkingSavedDetails || basketClaimBusy ? 'checking' : 'idle' } aria-label="Checkout" aria-busy={ !ready || undefined }>
          { cartUnavailable && <PublicNotice mode="inline" tone="error" message="Your browser is blocking cart storage. Allow site storage and reload to continue." /> }
          { contributionSelectionError && <PublicNotice mode="inline" tone="error" message={ contributionSelectionError } /> }

          {isEmpty && (
            <div className="cart-empty">
              <p className="cart-body">Your cart is empty.</p>
              <div className="cart-actions"><Link className="cart-auth-action cart-auth-primary" data-wc-action="primary" data-wc-action-arrow="" href="/shop/">Shop</Link></div>
              { basketClaimLine }
            </div>
          )}

          { redirectToSignIn && <p className="cart-status" role="status">Opening sign in…</p> }
          { ready && !cartUnavailable && !contributionSelectionError && items.length > 0 && profileArrivalChecked
            && !checkoutAuthenticated && !redirectToSignIn && !basketClaimBusy && !quoteLoading && (
              <div>
                <PublicNotice mode="inline" tone="error" message="Could not verify your checkout session. Try again." />
                <Button className="cart-auth-action" variant="secondary" type="button" onClick={ () => window.location.reload() }>Try again</Button>
              </div>
          ) }

          {ready && !contributionSelectionError && items.length > 0 && checkoutAuthenticated && (
            <>
              <div className="cart-review-grid">
              <div className="cart-details-panel">
                <section className="cart-customer-summary" aria-labelledby="cart-customer-heading">
                  <h2 className="cart-panel-heading" id="cart-customer-heading">Customer details</h2>
                  { quote?.linkedOrderNumber && <p>Linked to <strong data-wc-no-translate>{ quote.linkedOrderNumber }</strong></p> }
              {/* A returning customer's stored identity must remain visible when the
                  shipping address is missing. Non-shipping baskets omit the Deliver row;
                  physical baskets explicitly label an unsaved address. */}
              { profile && Boolean( profile.name ) && ( !showProfile || profileMode === 'address' ) && ( profileStatus === 'ready' || profileStatus === 'required' ) && (
                <CheckoutIdentityCard compact
                  identity={ { ...profile, customerId: profile.contactId } }
                  showAddress={ true }
                  addressLabel={ cartRequiresDelivery( items ) ? 'Deliver' : 'Address' }
                  emptyAddressLabel="Not saved yet"
                  editorOpen={ showProfile || busy || modalOpen || railTerminal }
                  subscribeHref={ profileStatus === 'ready' ? whatsappServiceLink( 'subscribe' ) : undefined }
                  onEditProfile={ () => { if ( modalOpenRef.current || proceedInFlightRef.current || railTerminalRef.current ) return; setProfileMode( 'create' ); setShowProfile( true ); } }
                  onEditAddress={ () => { if ( modalOpenRef.current || proceedInFlightRef.current || railTerminalRef.current ) return; setProfileMode( 'create' ); setShowProfile( true ); } }
                />
              ) }


              { profileArrivalChecked && showProfile && checkoutAccessToken && (
                <>
                <CheckoutProfile
                  /* `initial` is read ONCE at mount, so the editor is keyed on the mode: an
                     affordance that changes the mode gets a FRESH editor prefilled from the
                     current profile rather than a stale one that ignored the new prop. */
                  key={ profileMode }
                  patchOptionalDetails
                  requireAllDetails
                  accessToken={ checkoutAccessToken }
                  saveLabel="Checkout"
                  actionsTarget={ profileActionsTarget }
                  actionDisabled={ editorBlocked }
                  onSaveStart={ startedAt => {
                    savedConsentReady.current = false;
                    savePayConsent.current = editorQuote && basketFingerprint() === reviewedBasketFingerprint
                      && getSession()?.accessToken === checkoutAccessToken
                      ? { basket: reviewedBasketFingerprint, quote: JSON.stringify( editorQuote ), token: checkoutAccessToken, startedAt } : null;
                  } }
                  onSaveFailure={ () => { savePayConsent.current = null; savedConsentReady.current = false; } }
                  mode={ profileMode }
                  initial={ {
                    name: profile?.name || '',
                    firstName: profile?.firstName || '',
                    lastName: profile?.lastName || '',
                    username: profile?.username || '',
                    companyName: profile?.companyName || '',
                    designation: profile?.designation || '',
                    address: profile?.address || null,
                  } }
                  onSessionExpired={ () => {
                    savePayConsent.current = null;
                    savedConsentReady.current = false;
                    setPreviewQuote( null );
                    try { clearSession(); } catch { /* sign-in remains available */ }
                    setCheckoutAccessToken( '' );
                    setProfile( null );
                    setProfileStatus( 'unknown' );
                    setQuote( null );
                    setQuoteFor( '' );
                    setShowProfile( false );
                    setQuoteSignInRequired( true );
                    setQuoteNotice( 'Your session has expired. Sign in again to continue.' );
                  } }
                  onCancel={ checkoutDetailsComplete( profile ) && profile?.addressComplete ? () => { savePayConsent.current = null; savedConsentReady.current = false; setShowProfile( false ); } : undefined }
                  onReady={ next => {
                    // THE STATUS DECIDES THE EDITOR, NOT THE SAVE EVENT. A save that lands
                    // without a usable address must leave the address form MOUNTED: closing it
                    // and then asking for an address is a dead end, and it is reachable - a
                    // stored address that stopped mapping, or a backend that wrote one it cannot
                    // re-validate.
                    const nextStatus = deriveStatus(
                      'PROFILE_READY',
                      next.addressComplete,
                      checkoutDetailsComplete( next ),
                    );
                    setProfile( next );
                    justSavedRef.current = true;
                    setProfileStatus( nextStatus );
                    if ( nextStatus === 'ready' )
                    {
                      savedConsentReady.current = Boolean( savePayConsent.current );
                      quoteRetryAfterSave.current = true;
                      focusCheckoutAfterSave.current = true;
                      setCheckingSavedDetails( true );
                      setQuote( null );
                      setQuoteFor( '' );
                      setQuoteLoading( true );
                      setPreviewQuote( null );
                      setShowProfile( false );
                      setNotice( { kind: 'none' } );
                    }
                    else
                    {
                      savePayConsent.current = null;
                      savedConsentReady.current = false;
                      setProfileMode( 'create' );
                      setShowProfile( true );
                      setNotice( { kind: 'none' } );
                    }
                  } }
                />
                </>
              ) }

                </section>
              <section className="cart-order-summary" aria-labelledby="cart-order-heading">
              <h2 className="cart-panel-heading" id="cart-order-heading">{ contributionOnly ? 'Contribution summary' : 'Order summary' }</h2>
              { needsSingleItem && <p className="cart-status" role="status">Choose one item to continue.</p> }
              <ul className="cart-list">
                { items.map( item => (
                  <li className="cart-row" key={ item.ref }>
                    <div className="cart-row-main">
                      <p className="cart-name">{ item.name }{item.visaType ? ` · ${item.visaType}` : null}</p>
                      {/* The selected catalogue SKU is display-only; the quote owns all prices. */}
                      { cartDisplaySku( item ) && <p className="cart-sku" data-wc-no-translate="true">SKU: { cartDisplaySku( item ) }</p> }
                      { needsVariantSelection( item ) && (
                        /*
                         * BOTH LABELLING SOURCES, AND THAT IS THE POINT. The visible text is the
                         * same two words on every cart row, so it is `label` and the component
                         * renders and wires it; the accessible name is PER ITEM, so a shopper on
                         * a screen reader with three unvariant rows can tell the three
                         * comboboxes apart, and that is `ariaLabel`. Select emits `aria-label`
                         * and deliberately NOT `aria-labelledby` when both are passed, because
                         * `aria-labelledby` outranks `aria-label` and the per-item name would be
                         * lost silently. CartCheckout.test.tsx resolves this control by the EXACT
                         * string, which is the test standing in front of a wrong-amount order.
                         *
                         * The wrapping <label> is gone: a button with role="combobox" inside a
                         * <label> still associates, so the name would be computed by walking the
                         * label subtree and would come out as the caption plus the trigger text.
                         *
                         * The '' row stays a REAL option, disabled, rather than becoming a
                         * `placeholder`, so the row list is exactly what it was.
                         */
                        <Select
                          className="cart-option"
                          menuClassName="public-checkout-select"
                          label="Choose option"
                          disabled={ busy || modalOpen || railTerminal }
                          ariaLabel={ `Choose option for ${item.name}` }
                          value=""
                          onChange={ value => chooseVariant( item.ref, value ) }
                          options={ [
                            { value: '', label: 'Select fit / size', disabled: true },
                            ...availableVariantsForItem( item ).map(
                              variant => ( { value: variant.id, label: variant.label } )
                            ),
                          ] }
                        />
                      ) }
                    </div>
                    <div className="cart-row-controls">
                      { needsSingleItem && <Button className="cart-auth-action cart-select-single" variant="secondary" type="button"
                        disabled={ busy || modalOpen || railTerminal || Boolean( pendingAttempt ) }
                        aria-label={ `Keep one ${item.name}` } onClick={ () => keepSingleItem( item.ref ) }>
                        { items.length === 1 ? 'Use one' : 'Keep item' }
                      </Button> }
                      <IconButton
                        className="cart-remove"
                        icon="delete"
                        variant="danger"
                        ariaLabel={ `Remove ${item.name}` }
                        tooltip="Remove"
                        onClick={ () => drop( item.ref ) }
                        disabled={ busy || modalOpen || railTerminal }
                      />
                    </div>
                  </li>
                ) ) }
              </ul>
              </section>
              </div>

              <div className="cart-payment-panel" aria-busy={ quoteLoading || undefined }>
              { quoteNotice && !needsSingleItem && !showProfile && !quoteSignInRequired && (
                <div>
                  <p className="cart-status" role="status">{ quoteNotice }</p>
                  { !quoteLoading && !busy && !modalOpen && !railTerminal && !contributionNeedsReview && !items.some( needsVariantSelection ) && (
                    <div className="cart-actions">
                      <Button className="cart-auth-action" variant="secondary" type="button" onClick={ () => setQuoteRevision( previous => previous + 1 ) }>Try again</Button>
                    </div>
                  ) }
                </div>
              ) }
              { contributionQuoteMismatch && <PublicNotice mode="inline" tone="error" message={ CONTRIBUTION_NOT_PAYABLE_MESSAGE } /> }

              {/* The WhatsApp claim sentence. Defined once above, beside the reason it is not
                  written inline here any more. */}
              { basketClaimLine }

              {/* PublicNotice keeps both states inline until the checkout issue is resolved.
                  Error announcements stay assertive; no timer hides payment uncertainty. */}
              {notice.kind === 'quiet' && (
                <PublicNotice mode="inline" tone="info" message={ notice.message } />
              )}
              {notice.kind === 'error' && (
                <PublicNotice mode="inline" tone="error" message={ notice.message } />
              )}

              {/* The contribution-only rule is checked before quoting and preparing. */}



              {/* THE ONE REFUSAL THAT CARRIES AN ACTION. The excess lines are on the SERVER cart,
                  which nothing on this page can touch, so words alone would name an action the
                  customer cannot perform. This re-posts the SAME prepare with `resetCart: true`
                  and the SAME lineItems; the browser cart is not touched, and the next prepare
                  rebuilds the server cart from it. */}
              { cartResetOffered && !railTerminal && (
                <p className="cart-back">
                  <Button className="cart-auth-action" variant="secondary" type="button" disabled={ busy }
                          onClick={ startNewCart }>
                    New cart
                  </Button>
                </p>
              ) }

              { quoteReady && quote && (
                <section className="cart-quote" aria-label="Price breakdown">
                  <CheckoutReceipt quote={ quote } invoiceSummary />
                </section>
              ) }
              { editorActive && !needsSingleItem && (
                <section className="cart-quote" aria-label="Payment review">
                  { editorQuote ? <CheckoutReceipt quote={ editorQuote } invoiceSummary /> :
                    <p className="cart-profile-amount"><strong>Amount payable</strong><span>Unavailable</span></p> }
                  <div ref={ setProfileActionsTarget } className="cart-profile-payment-actions" />
                  { editorQuote && <p className="cart-legal-line" data-checkout-legal-line="">By paying, you agree to the <a href={ LEGAL_DOCUMENTS.terms.href }>{ LEGAL_DOCUMENTS.terms.label }</a> and <a href={ LEGAL_DOCUMENTS.privacy.href }>{ LEGAL_DOCUMENTS.privacy.label }</a>.</p> }
                </section>
              ) }
              { ( railTerminal || ( !editorActive && ( quoteReady || checkingSavedDetails || busy || modalOpen || pendingAttempt ) ) ) && <div className="cart-actions" role="group" aria-label="Payment">
                { railTerminal
                  ? <p className="cart-status" role="status" aria-live="polite">Verifying payment. Please do not pay again.</p>
                  : <>
                    <Link className="cart-auth-action" data-wc-action="secondary" href="/shop/">Cancel</Link>
                    <Button
                      className="cart-auth-action cart-auth-primary cart-pay-website" variant="primary"
                      ref={ checkoutButton }
                      type="button"
                      onClick={ () => { void proceed( 'website' ); } }
                      disabled={ busy || modalOpen || !quoteReady || Boolean( pendingAttempt ) }
                      loading={ busy || modalOpen || checkingSavedDetails }
                    >
                      { pendingAttempt ? 'Confirming payment' : checkingSavedDetails ? 'Checking details…' : modalOpen ? 'Payment window open' : busy ? 'Checking payment…' : paymentBlocked ? 'Try again' : quote ? `Pay ${ formatPaiseINR( quote.charges.totalPaise, quote.currency ) }` : 'Pay' }
                    </Button>
                    <p className="cart-legal-line" data-checkout-legal-line="">By paying, you agree to the <a href={ LEGAL_DOCUMENTS.terms.href }>{ LEGAL_DOCUMENTS.terms.label }</a> and <a href={ LEGAL_DOCUMENTS.privacy.href }>{ LEGAL_DOCUMENTS.privacy.label }</a>.</p>
                  </> }
              </div> }
              </div>
              </div>
            </>
          )}

          {/* The site-wide Contribute / Subscribe / Share band is mounted once in _app, directly
              above Footer, so task pages do not own or duplicate it. */}
        </section>

        <style jsx>{`
          /* NO TOP PADDING, NO MEASURE AND NO FONT STACK HERE: PageTopBand owns all three, the
             way .shop-shell records for RotatingHero. This div sits inside .ptb-layout, which has
             already applied the 108px/96px header clearance, the 1300px measure and the gutter.
             820px is the reading measure for a list of lines plus a paragraph of terms - the band
             above it is wider, which is the same relationship .rh-sub has to .rh-head. */
          .cart-review-grid{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:22px;align-items:start}.cart-details-panel,.cart-payment-panel{min-width:0;display:grid;gap:16px;align-content:start}.cart-customer-summary,.cart-order-summary{min-width:0;padding:var(--public-card-padding);border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:var(--public-bg)}.cart-panel-heading{margin:0 0 16px;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);color:var(--public-heading);text-wrap:balance}.cart-customer-summary :global(.identity-card){margin-top:0}
          @media(max-width:800px){.cart-review-grid{grid-template-columns:minmax(0,1fr)}}
          .cart-subheading{margin:0;font-size:var(--public-card-size);line-height:var(--public-card-leading);font-weight:var(--public-card-weight);letter-spacing:var(--public-card-tracking);color:var(--public-heading)}





          .cart-quote{min-width:0;margin:0;padding:var(--public-card-padding);border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:var(--public-bg)}
          .cart-in{width:100%;max-width:100%;min-width:0;margin:0;padding:0;background:var(--public-bg);box-sizing:border-box;color:var(--public-text);font-family:var(--font-sans)}
          /* The body rung: 20px/400/1.4/-.125px at rgba(0,0,0,.898). It was 18px at .7 alpha,
             which is neither of the two rungs this site has. */
          .cart-body{
            font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
            color:var(--public-body);margin:0;
          }
          .cart-empty{margin:0}
          /* The cart is one review surface rather than a stack of loose divider rows. Keep one
             neutral card around the basket, matching the Orders table container: white fill,
             1px static hairline, 16px radius, no decorative shadow. */
          .cart-list{
            list-style:none;margin:0;padding:0;
            border:0;border-radius:0;background:transparent;
            overflow:visible;
          }
          /* Rows stay structurally identical; only the visual grouping changes. */
          .cart-row{
            display:flex;justify-content:space-between;align-items:center;gap:16px;
            padding-block:14px;border:0;flex-wrap:nowrap;
          }
          .cart-row-main{min-width:0}
          /* The card-heading rung: 22px/700/lh1.27/-.25px, the same three numbers as .shop-name
             and .shopd-price, which is what makes the cart read as the same site as the catalogue.
             It was 20px/600, a rung that exists nowhere else. */
          .cart-name{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);margin:0 0 4px;color:var(--public-text)}
          .cart-sku{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:400;line-height:1.5;color:var(--public-muted);margin:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
          .cart-price-note{
            margin:0 0 12px;font-size:max(14px,var(--public-phone-text-floor));line-height:1.5;
            color:var(--public-muted);
          }
          /* THE VARIANT CHOOSER, NOW OUR OWN COMBOBOX (batch 2f). What was a .cart-option-label
             wrapping a .cart-option select is one Select, so .cart-option is the className on
             the FIELD WRAPPER and the two rules below are the label-and-field layout the old
             wrapping label carried: the flex column, the 6px gap, the 12px top margin, and the
             caption type, inherited by the component label rather than restated on it.
             :global() IS MANDATORY ON BOTH, for the reason shop/<slug>.tsx records at length:
             styled-jsx stamps its scope hash only onto the lowercase DOM tags it can see in this
             file, and a className handed to a component reaches a node it never saw - so without
             :global() these rules match nothing and the chooser renders unspaced.
             max-width moves from the control to the wrapper, because the trigger is
             inline-size:100% of its field; 260px is the number the native control was capped at.
             THE BOX IS NOW form-controls.css's: the same 2px #e5e7eb, the same 13px radius, the
             same 44px floor and the same drawn chevron the native control was given in 1.3a, so
             the closed state does not change. What changes is the OPEN list, which is the one
             part no stylesheet could reach.
             THE FOCUS OUTLINE IS NOT REPRODUCED, and that is the one visible loss here: the
             shared file paints box-shadow var(--focus-ring) on :focus and declares outline none,
             which is what every other migrated control in the app does, and re-adding a 3px
             outline for this one control would make the checkout page the odd one out. The
             pairing rule is still gated - FormControlsCss.test.ts holds the ring on
             .ui-select-trigger:focus, and CartCheckout.test.tsx holds it on the two controls that
             are still styled here.
             NO APOSTROPHE OR STRAY QUOTE IN A CSS COMMENT HERE, deliberately: the census
             scanner blanks comments with a scanner that treats a quote as a string opener, so a
             lone apostrophe swallows the rules that follow and the census silently UNDER-counts.
             That is the one direction a gate must never fail in. */
          .cart-row-main :global(.cart-option){
            display:flex;flex-direction:column;gap:6px;margin-top:12px;max-width:260px;
            font-size:max(14px,var(--public-phone-text-floor));font-weight:700;color:var(--public-brand-green);
          }
          .cart-row-main :global(.cart-option .ui-field-label){
            margin-block-end:0;color:inherit;font-size:inherit;font-weight:inherit;
          }
          .cart-row-controls{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
          /* NO RED, ON OWNER INSTRUCTION, AND THE PALETTE HAS A BETTER ANSWER ANYWAY.
             This was #fbe9e9 on a #f0c0c0 border with #8a1f1f text - three colours that appear
             nowhere in the home design, on a site whose only red is the single full stop in the
             wordmark. The replacement is the lime state tint rgba(209,244,112,.22) behind a solid
             #d1f470 inline-start edge with #1a3a2a type, which is exactly the treatment
             .shop-asof and .blog-degraded already use for "read this before you trust what is
             below it". #1a3a2a on the composited tint measures about 10:1.
             COLOUR IS NOT THE ONLY CUE, which is what makes dropping red safe rather than a
             regression: the sentence states the problem, and role=status / role=alert carries the
             severity to assistive technology. The firmer variant thickens the edge to 4px and goes
             to weight 700 rather than changing hue - a luminance and weight step, which survives
             forced-colors and reduced colour discrimination in a way a hue swap does not.
             border-inline-start, not border-left, so the edge follows the reading direction. */
          .cart-status{
            margin:20px 0 0;padding:14px 16px;border-radius:10px;
            background:rgba(209,244,112,.22);border-inline-start:3px solid #d1f470;
            font-size:16px;line-height:1.5;color:var(--public-brand-green);
          }
          .cart-status-firm{border-inline-start-width:4px;font-weight:700}

          /* ONE side-by-side Cancel / Pay row at every width (owner spec, as on /checkout/status/); the
             legal line spans the row beneath. Notices that reuse .cart-actions hold one control. */
          .cart-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;gap:10px;margin-top:28px}
          .cart-actions > p{grid-column:1/-1}
          .cart-actions > :only-child{grid-column:1/-1}
          .cart-in :global(.cart-auth-action){width:100%;min-width:0}
          .cart-profile-amount{margin:0;display:grid;gap:4px;font-size:var(--public-body-size)}
          .cart-profile-amount span{font-size:var(--public-supporting-size);color:var(--public-muted)}
          .cart-profile-payment-actions :global(.checkout-profile-primary){flex:1 1 100%;width:100%;min-height:var(--public-cta-height)}
          .cart-profile-payment-actions :global(.checkout-profile-actions){margin-top:16px;width:100%}
          .cart-payment-panel .cart-actions{margin-top:0}
          .cart-legal-line{flex:1 1 100%;margin:0;font-size:var(--public-supporting-size);line-height:1.5;color:var(--public-muted)}
          .cart-legal-line a{color:inherit;text-decoration:underline}
          .cart-back{margin:28px 0 0;font-size:16px;line-height:1.55}
          @media(max-width:767px){
            .cart-customer-summary,.cart-order-summary,.cart-quote{padding:var(--public-card-padding-mobile)}
            .cart-row{gap:12px;padding-block:12px;align-items:flex-start;flex-wrap:wrap}
            .cart-row-main{flex:1 1 100%;min-width:0}
            .cart-name{font-size:var(--public-supporting-size);overflow-wrap:anywhere}
            .cart-row-controls{width:100%;justify-content:flex-start}
            .cart-actions{width:100%;margin-top:22px}
          }
          @media(max-width:279px){
            .cart-customer-summary,.cart-order-summary,.cart-quote{padding:var(--public-card-padding-reflow)}
            .cart-row-main,.cart-order-summary,.cart-quote,.cart-customer-summary{overflow-wrap:anywhere}
            .cart-row-controls{max-width:100%;justify-content:flex-start;gap:4px}

          }
        `}</style>
      </RotatingHero>
    </>
  );
}
