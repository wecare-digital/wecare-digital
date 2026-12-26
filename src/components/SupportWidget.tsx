import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { WHATSAPP_CONTACT_URL } from '../config/share';
import { publicActionText } from '../lib/publicActionNotices';
import { rankNavigation } from '../lib/navigationSearch';
import { PublicSearchAccessories, PublicSearchLabel, PublicResultCheck } from './PublicSearchControls';
import { publicSupportGeometry } from '../lib/publicSupportGeometry';
import Button from './ui/Button';

import { glyphs } from '../lib/iconGlyphs';
/**
 * The single floating widget on every page: WhatsApp contact, and page translation.
 *
 * ONE ENDPOINT, ONE RESPONSE SHAPE. There is deliberately no provider probing and no
 * second URL here. This used to call a Cloud Run relay directly, which held the Google
 * API key server-side - the right instinct, since a browser widget can never hold a key -
 * but it billed a Google project with no request cap and was reachable by anything that
 * could set an Origin header. Provider selection now happens inside wecare-site-language,
 * behind the API Gateway throttle and the DynamoDB cache, where the key lives in Secrets
 * Manager. See amplify/functions/core/site-language/handler.py.
 *
 * Practical consequence: do NOT reintroduce a provider flag on the client. If Google
 * fails, the Lambda degrades to Amazon Translate and reports which one it used in
 * `provider` on the response. The widget does not need to care.
 *
 * TEXT TRANSLATION ONLY - READ-ALOUD HAS BEEN REMOVED, and it is not an oversight:
 *  - Amazon Polly has NO voice for Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada,
 *    Malayalam or Punjabi. Its entire Indic coverage is Hindi and Indian English, so the
 *    Listen button was hidden for almost every language this product serves.
 *  - Speaking English over Tamil text is worse than silence: it breaks the pairing
 *    between what is read and what is heard.
 *  - /tts responses were never cached, so every press billed ~2,800 characters. It was
 *    the single largest cost line in this feature - larger than all translation combined.
 *  - Pre-generating audio was considered and rejected: the blog, /orders and /get are
 *    dynamic, so the audio would either be stale or missing.
 *  - Accessibility is unaffected and arguably better served: VoiceOver, TalkBack and NVDA
 *    already read pages aloud in the user's own language, natively and already installed,
 *    including the Indic languages Polly does not support.
 * Removing it also deleted the /voices fetch (one less request on every page) and the
 * `canSpeak` branch it existed to feed.
 */
const API_BASE = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/site-language';
/* The localStorage key that used to persist the chosen language is gone, along with the
   restore it fed. See the catalogue effect: keeping it meant every later page load
   re-translated the page unasked, and translation is billed per character. */

interface Lang { code: string; name: string; native?: string }

const NATIVE: Record<string, string> = {
  en: 'English', hi: 'हिन्दी हिंदी', bn: 'বাংলা bangla', ta: 'தமிழ்', te: 'తెలుగు', mr: 'मराठी',
  gu: 'ગુજરાતી', kn: 'ಕನ್ನಡ', ml: 'മലയാളം', pa: 'ਪੰਜਾਬੀ panjabi', ur: 'اردو',
  or: 'ଓଡ଼ିଆ odia oriya', as: 'অসমীয়া axomiya', ne: 'नेपाली', si: 'සිංහල',
  ar: 'العربية', fa: 'فارسی farsi', he: 'עברית', ps: 'پښتو',
  ru: 'Русский', ja: '日本語', ko: '한국어', zh: '中文', th: 'ไทย',
};

const BHARAT_DEFAULT_ORDER: Record<string, number> = {
  en: 0, hi: 1, bn: 2, mr: 3, te: 4, ta: 5, gu: 6, kn: 7, ml: 8, pa: 9, ur: 10, or: 11, as: 12,
};

/**
 * THE CATALOGUE IS TRIMMED ON ARRIVAL, and every entry here has a reason.
 *
 * /languages returns the provider's full list - 76 entries - and it used to go straight
 * into the picker untouched. Two problems with that, one of them a real bug.
 *
 * 'auto' IS NOT A LANGUAGE. The provider includes {"code":"auto","name":"Auto"} as a
 * SOURCE-language sentinel meaning "detect it". As a destination it is meaningless:
 * selecting it sent `targetLanguage: "auto"` to /translate. It was offered to every
 * visitor, in the list, indistinguishable from a real choice.
 *
 * THE FOUR REGION VARIANTS ARE DROPPED because the requirement is one word per row and
 * "Canadian French", "Mexican Spanish", "Portugal Portuguese" and "Chinese Traditional"
 * are not. They are also the only entries in the list that duplicate a language already
 * in it - French, Spanish, Portuguese and Chinese all remain - so for translating a web
 * page nothing is lost; the base language serves the reader either way.
 *
 * That leaves 71 languages, every one a single word. The only remaining multi-word name
 * was "Haitian Creole", renamed rather than dropped - it has no base-language twin, and
 * "Creole" is how it is ordinarily labelled.
 *
 * Verified against the live endpoint, not assumed: mock/lang-search/live-catalogue.json on
 * the mock-device-audit branch is the response these rules were derived from.
 */
const DROP_CODES = new Set( [ 'auto', 'fr-CA', 'zh-TW', 'es-MX', 'pt-PT' ] );
const RENAME: Record<string, string> = { ht: 'Creole' };

/** Rows shown at once. Five is not arbitrary - see the note on searching below. */
const MAX_ROWS = 5;

/**
 * SEARCHING THE CATALOGUE. Three rules, each one measured against the real 71 entries
 * rather than guessed at.
 *
 * 1. MATCH THE CODE AS WELL AS THE NAME. For half the Indian languages the ISO code is not
 *    the first two letters of the English name - bn/Bengali, mr/Marathi, kn/Kannada,
 *    ml/Malayalam, pa/Punjabi. Matching only the name would mean a reader who knows the
 *    code types it and gets nothing; matching only the code would mean the opposite. Both
 *    are matched, so 'bn' and 'be' both find Bengali and it does not matter which one they
 *    reach for.
 *
 * 2. AN EXACT CODE MATCH RANKS FIRST, and this was a real defect caught in design review. The
 *    rows are sorted alphabetically, so typing 'ta' listed TAGALOG ABOVE TAMIL - Tagalog
 *    wins on spelling - while 'ta' is Tamil's own ISO code. For an audience in Bharat the
 *    most likely language was sitting second behind one almost nobody here will want. Same
 *    shape for 'ml', where Malayalam was behind Malay and Maltese.
 *
 * 3. THE NATIVE NAME IS MATCHED TOO, so a reader typing in their own script finds their own
 *    language. Costs nothing and is the only route in for someone using an Indic keyboard.
 *
 * WHY FIVE ROWS IS ENOUGH, measured across the whole catalogue: two letters resolve to
 * exactly one language 46 times out of 71, two languages 18 times, three twice, and five
 * times it returns five - the 'ma' cluster of Macedonian, Malay, Malayalam, Maltese,
 * Marathi. It never returns more than five. So five rows is not a truncation that usually
 * works, it is the true worst case, and the panel therefore has a fixed height and never
 * scrolls. The overflow hint below exists for the one- and zero-letter states only.
 */
function searchLanguages ( all: Lang[], query: string ): Lang[] {
  const q = query.trim().toLowerCase();
  if ( !q ) return all;
  const scored: Array<{ lang: Lang; rank: number }> = [];
  for ( const lang of all ) {
    const code = lang.code.toLowerCase();
    const name = lang.name.toLowerCase();
    const native = ( lang.native || '' ).toLowerCase();
    let rank = -1;
    if ( code === q ) rank = 0;
    else if ( name.startsWith( q ) ) rank = 1;
    else if ( native && native.split( /\s+/ ).some( token => token.startsWith( q ) ) ) rank = 2;
    else if ( code.startsWith( q ) ) rank = 3;
    // Substring last, and only for three or more characters: on one or two letters it turns
    // a five-row answer into a twenty-row one and defeats the fixed height.
    else if ( q.length >= 3 && name.includes( q ) ) rank = 4;
    if ( rank >= 0 ) scored.push( { lang, rank } );
  }
  // Exact codes, prefixes and native names keep their established priority.
  if ( scored.length ) return scored.sort( ( a, b ) => a.rank - b.rank ).map( row => row.lang );
  // Fall back to spelling tolerance for names, never guess a language code.
  if ( q.length < 4 ) return [];
  return rankNavigation( all.map( lang => ( { lang, label: lang.name, searchText: [ lang.name, lang.native || '' ].join( ' ' ) } ) ), q ).map( item => item.lang );
}

/**
 * RIGHT-TO-LEFT SCRIPTS. Translating into Arabic produced correct Arabic words inside a
 * left-to-right document, which is not a cosmetic problem: with `dir` left at ltr the
 * paragraph direction is wrong, so a full stop ending an Arabic sentence renders at the
 * LEFT edge of the line - reported from the live site, visible as a period sitting at the
 * start of every footer line. Latin fragments and digits inside the same run are ordered
 * wrongly too. The words were right and the writing system was not.
 *
 * MEASURED AGAINST THE LIVE CATALOGUE, not assumed. The response is captured in
 * docs/execution/language-catalogue.json: 76 entries, of which exactly SIX are right-to-left
 * - ar, fa, fa-AF, he, ps, ur - resolving to FIVE base codes. Sindhi is kept in the set below
 * and is NOT currently offered; it is a script-correct entry held against the catalogue
 * gaining it, and it can never mis-fire on a language that does not arrive.
 *
 * MATCHED ON THE BASE SUBTAG, and the catalogue proves this is load-bearing rather than
 * defensive: Dari arrives as `fa-AF`, and it is not one of the four regional variants the
 * trim above drops, so it reaches the picker intact. Whole-code matching would leave Dari
 * rendering left-to-right - the original defect, narrowed to one language.
 *
 * WHY A LIST RATHER THAN Intl.Locale. `new Intl.Locale('ar').getTextInfo()` is the correct
 * modern answer and is not dependable here: it is unavailable in older Safari, the method was
 * renamed from `textInfo` mid-standardisation so the shape differs between engines, and a
 * wrong answer silently mirrors the whole page. Six codes that change once a decade are
 * cheaper to own than a capability check with a silent failure mode.
 *
 * THE SET MUST NOT BE NARROWER THAN THE BUILD'S. Lightning CSS mirrors boxes for 19 :lang()
 * codes (see §5b of the skill). A language it mirrors that this set calls LTR would render
 * mirrored boxes around left-to-right text. Measured against the catalogue: the overlap of
 * "offered" and "Lightning-mirrored" is covered here with NOTHING left over, so the gap is
 * empirically empty rather than merely unlikely. rtlLanguage.test.tsx pins that.
 */
const RTL_BASE_LANGS = new Set( [ 'ar', 'fa', 'he', 'ur', 'ps', 'sd' ] );

export function isRtlLanguage ( code: string ): boolean {
  const base = ( code || '' ).toLowerCase().split( /[-_]/ )[ 0 ];
  return RTL_BASE_LANGS.has( base );
}

/**
 * Sets `dir` on <html> to match the language. Paired with `lang`, which was already being
 * set here - the two belong together, because assistive tech and the bidi algorithm read
 * different halves of the same fact.
 *
 * Always writes an explicit value rather than removing the attribute. `_document.tsx`
 * declares dir="ltr", and leaving a bare <html> to inherit means the direction depends on
 * the user agent instead of on us - the same argument as declaring color-scheme rather than
 * letting a browser guess.
 */
function applyDirection ( code: string ): void {
  document.documentElement.dir = isRtlLanguage( code ) ? 'rtl' : 'ltr';
}

const SKIP_TAGS = new Set( [
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO',
  'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'CODE', 'PRE', 'HEAD', 'META', 'LINK',
  // NEXT-ROUTE-ANNOUNCER is Next.js's own aria-live region, not page content. Next writes
  // document.title into it on every client navigation, so anything we translate there is
  // overwritten by the next route change - we would be paying per character to rewrite a
  // node that does not stay rewritten. It held the bare company name on the dynamic
  // dynamic page shell, which is why it surfaced: it was the last node in the export
  // reporting the brand as translatable. Skipping it is the honest description of what the
  // walker can usefully own.
  'NEXT-ROUTE-ANNOUNCER',
] );

function collectTextNodes ( root: HTMLElement ): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker( root, NodeFilter.SHOW_TEXT, {
    acceptNode ( node: Node ) {
      const value = node.nodeValue?.trim() || '';
      if ( value.length < 2 || !/[A-Za-z\u0900-\u0DFF\u0600-\u06FF]/.test( value ) ) return NodeFilter.FILTER_REJECT;
      let el = node.parentElement;
      while ( el ) {
        // NEAREST FLAG WINS, and data-wc-translate is the opt-in that makes aria-hidden
        // survivable.
        //
        // Rejecting aria-hidden subtrees is right in general - it is what keeps decorative
        // and duplicated text out of a billed translation batch. But a rotating headline
        // word carries aria-hidden for an equally good reason: without it a screen reader
        // reads the headline once per word. The two correct rules combined to produce a
        // MIXED-LANGUAGE HEADLINE - the frame line translated, the word inside the pill did
        // not - on every page with a rotating hero, 78 text nodes sitewide.
        //
        // Checking the opt-in first, per element, means the closest ancestor carrying either
        // flag decides. So a word can be marked translatable without weakening the rule for
        // anything else inside an aria-hidden container, and a SCRIPT or a
        // data-wc-no-translate subtree still wins wherever it is nearer.
        if ( el.dataset?.wcTranslate === 'true' ) return NodeFilter.FILTER_ACCEPT;
        // data-wc-no-translate is what keeps the dashboard safe. Layout.tsx puts it on
        // .main-content, and this walk rejects a node if ANY ancestor up to the root
        // carries it - so customer names, numbers and message bodies are exempt while the
        // sidebar around them still translates.
        if ( SKIP_TAGS.has( el.tagName ) || el.dataset.wcNoTranslate === 'true' || el.getAttribute( 'aria-hidden' ) === 'true' || el.hasAttribute( 'hidden' ) ) return NodeFilter.FILTER_REJECT;
        if ( el === root ) break;
        el = el.parentElement;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  } );
  let node = walker.nextNode();
  while ( node ) { nodes.push( node as Text ); node = walker.nextNode(); }
  return nodes;
}

/**
 * ATTRIBUTE TRANSLATION - explicit allowlist, nothing else.
 *
 * The TreeWalker above only sees Text nodes, so user-facing text that lives in an ATTRIBUTE
 * (an input's placeholder, an icon-button's aria-label, a tooltip title) stayed English even
 * after a language was chosen. This adds a NARROW, explicit allowlist of attributes to
 * translate. It must stay narrow: translating ids/URLs/classes/data-keys/coordinates/
 * dateTime/machine codes would corrupt behaviour, so only these three human-reading-only
 * attributes are ever touched.
 */
const TRANSLATABLE_ATTRS = [ 'placeholder', 'aria-label', 'title' ] as const;

/** One collected attribute slot: the element, which attribute, and its current English text. */
interface AttrSlot { el: Element; attr: string; }

/* An element is eligible on the SAME nearest-flag-wins rule as text nodes: a nearer
   data-wc-no-translate / SKIP_TAG / aria-hidden ancestor rejects it, a nearer
   data-wc-translate opts it in. (aria-hidden does NOT reject here the way it does for text,
   because an aria-label on an aria-hidden-decorated control is still read by AT via the label
   itself; but an explicit data-wc-no-translate ancestor still wins.) */
function attributeEligible ( start: Element, root: HTMLElement ): boolean {
  let el: Element | null = start;
  while ( el ) {
    const data = ( el as HTMLElement ).dataset;
    if ( data?.wcTranslate === 'true' ) return true;
    // SKIP_TAGS only disqualifies an ANCESTOR (e.g. a SCRIPT/STYLE wrapper), never the element
    // that OWNS the attribute - the whole point of attribute translation is to reach an INPUT's
    // placeholder or a button's aria-label, and INPUT/SELECT/TEXTAREA are in SKIP_TAGS for the
    // text-node walk. data-wc-no-translate still wins at any level, including the element itself.
    if ( data?.wcNoTranslate === 'true' || el.hasAttribute( 'hidden' ) ) return false;
    if ( el !== start && SKIP_TAGS.has( el.tagName ) ) return false;
    if ( el === root ) break;
    el = el.parentElement;
  }
  return true;
}

function collectAttrSlots ( root: HTMLElement ): AttrSlot[] {
  const slots: AttrSlot[] = [];
  const selector = TRANSLATABLE_ATTRS.map( attr => `[${attr}]` ).join( ',' );
  for ( const el of Array.from( root.querySelectorAll( selector ) ) ) {
    if ( !attributeEligible( el, root ) ) continue;
    for ( const attr of TRANSLATABLE_ATTRS ) {
      const value = el.getAttribute( attr )?.trim() || '';
      // Same floor as text nodes: at least two chars and a letter in a supported script, so
      // numbers, codes and single glyphs are never sent.
      if ( value.length < 2 || !/[A-Za-z\u0900-\u0DFF\u0600-\u06FF]/.test( value ) ) continue;
      slots.push( { el, attr } );
    }
  }
  return slots;
}

/* The shared byte-safe planner preserves the source order of every text and attribute. */

/** Below this width the pill goes slim and parks above the footer. Matches the CSS. */
const MOBILE_MAX = 767;
/** The pill may never park closer than this to the fixed header's bottom edge. */
const HEADER_GAP = 12;
/** Space between the pill and the panel above it. Matches the flex gap on .wc-langbar. */
const PANEL_GAP = 10;

const SupportWidget: React.FC = () => {
  const [ langs, setLangs ] = useState<Lang[]>( [] );
  const [ catalogueState, setCatalogueState ] = useState<'idle' | 'loading' | 'unavailable'>( 'idle' );
  const [ current, setCurrent ] = useState( 'en' );
  const [ busy, setBusy ] = useState( false );
  const [ status, setStatus ] = useState( '' );
  const [ appShell, setAppShell ] = useState( false );
  const [ parkedBottom, setParkedBottom ] = useState<number | null>( null );
  const [ open, setOpen ] = useState( false );
  const [ query, setQuery ] = useState( '' );
  const [ active, setActive ] = useState( 0 );
  const [ panelMax, setPanelMax ] = useState<number | null>( null );
  const barRef = useRef<HTMLDivElement | null>( null );
  const chipRef = useRef<HTMLButtonElement | null>( null );
  const inputRef = useRef<HTMLInputElement | null>( null );
  const listRef = useRef<HTMLDivElement | null>( null );
  const originals = useRef<Map<Text, string> | null>( null );
  // Original English attribute values, so returning to English restores placeholders/aria-labels/
  // titles exactly as they were. Keyed element -> attr -> original string.
  const attrOriginals = useRef<Map<Element, Record<string, string>> | null>( null );
  // The live-content observer and the current language, kept in refs so the observer callback
  // (created once) always sees the latest values and can be torn down on reset/unmount.
  const observerRef = useRef<MutationObserver | null>( null );
  const currentRef = useRef( 'en' );
  const translationRun = useRef<AbortController | null>( null );
  const appliedText = useRef( new Map<Text, string>() );
  const appliedAttrs = useRef( new Map<Element, Record<string, string>>() );
  // In-session translation memory (`lang\0source -> translated`) so tab switches and
  // toggling back to a previously translated language complete in 0ms with 0 API calls.
  const sessionTranslations = useRef( new Map<string, string>() );
  // True while WE are writing translated text/attributes into the DOM, so the observer ignores
  // its own mutations instead of looping. Also guards the debounce timer.
  const writingRef = useRef( false );
  const mutationTimer = useRef<ReturnType<typeof setTimeout> | null>( null );

  /**
   * WHAT GETS TRANSLATED, AND THE ONE RULE THAT MAKES IT SAFE ON THE DASHBOARD.
   *
   * `.layout` is checked FIRST, and it only exists on the authenticated dashboard. Picking
   * it means the walk starts above the sidebar, so navigation labels translate - which is
   * the point for an operator who reads Hindi or Tamil.
   *
   * It is safe only because Layout.tsx marks `.main-content` with data-wc-no-translate.
   * Machine-translating live operational data would corrupt what an operator is reading
   * and could not be distinguished from real data afterwards.
   *
   * Public pages have no `.layout`, so they fall through to `.page` / `main` and translate
   * in full.
   */
  /**
   * PUBLIC PAGES NOW TRANSLATE THE HEADER AND THE FOOTER, WHICH THEY DID NOT.
   *
   * This used to fall through to `.page` / `main`, and on a public page the header and footer
   * are SIBLINGS of main, not children. Measured across twelve public routes: the root
   * resolved to `main` on eleven and `.page` on /hilos/, and `root.contains(header)` was
   * false on all twelve. So the body of every page translated while the navigation menu and
   * the whole footer stayed in English - which is exactly what a visitor notices, because the
   * menu is the thing they need in order to go anywhere else.
   *
   * `#__next` is the wrapper that contains header, main and footer, so the walk now covers
   * all three. `.layout` still wins first: it only exists on the authenticated dashboard, and
   * it is safe there only because Layout.tsx marks `.main-content` with data-wc-no-translate,
   * so live operational data is never machine-translated.
   *
   * The widget itself is excluded by data-wc-no-translate on its own root - see the render
   * below. Translating the language list would rewrite the native names a reader is scanning
   * for, so the control that changes the language must not change with it.
   */
  const contentRoot = useCallback( (): HTMLElement => (
    document.querySelector( '.layout' ) as HTMLElement
      || document.getElementById( '__next' ) as HTMLElement
      || document.querySelector( '.page' ) as HTMLElement
      || document.querySelector( 'main' ) as HTMLElement
      || document.body
  ), [] );

  const restore = useCallback( () => {
    writingRef.current = true;
    if ( originals.current ) {
      for ( const [ node, value ] of originals.current ) {
        const last = appliedText.current.get( node );
        if ( node.isConnected && last !== undefined && node.nodeValue === last ) node.nodeValue = value;
      }
    }
    // Put every translated attribute back to its original English value.
    if ( attrOriginals.current ) {
      for ( const [ el, attrs ] of attrOriginals.current ) {
        if ( !el.isConnected ) continue;
        for ( const [ attr, value ] of Object.entries( attrs ) ) {
          const last = appliedAttrs.current.get( el )?.[ attr ];
          if ( last !== undefined && el.getAttribute( attr ) === last ) el.setAttribute( attr, value );
        }
      }
    }
    appliedText.current.clear();
    appliedAttrs.current.clear();
    writingRef.current = false;
  }, [] );

  /**
   * Translate a set of text nodes AND attribute slots to `code` in billing-conscious batches,
   * writing the result into the DOM. Shared by the initial language pass and the live-content
   * observer. Caches each node/attr's English original the first time it is seen so English
   * restoration (and the observer's "already handled, skip it" dedup) both work. `writingRef`
   * is held true across the DOM writes so the observer never reacts to our own edits.
   */
  const translateInto = useCallback( async ( code: string, nodes: Text[], slots: AttrSlot[], signal: AbortSignal ): Promise<void> => {
    if ( signal.aborted ) return;
    const originalText = originals.current ?? ( originals.current = new Map() );
    const originalAttributes = attrOriginals.current ?? ( attrOriginals.current = new Map() );
    const lastText = appliedText.current;
    const lastAttrs = appliedAttrs.current;
    // A pending entry has an original but no applied translation. If React
    // changed an already translated value, collect the new source instead.
    const freshNodes = nodes.filter( node => !originalText.has( node )
      || ( lastText.has( node ) && node.nodeValue !== lastText.get( node ) ) );
    const freshSlots = slots.filter( slot => {
      const existing = originalAttributes.get( slot.el );
      const applied = lastAttrs.get( slot.el )?.[ slot.attr ];
      return !existing || !( slot.attr in existing ) || ( applied !== undefined && slot.el.getAttribute( slot.attr ) !== applied );
    } );

    type Item = { text: string; apply: ( translated: string ) => void; abandon: () => void };
    const items: Item[] = [];
    for ( const node of freshNodes ) {
      const raw = node.nodeValue || '';
      const text = raw.trim();
      if ( !text ) continue;
      originalText.set( node, raw );
      lastText.delete( node );
      const abandon = () => { originalText.delete( node ); };
      items.push( { text, abandon, apply: value => {
        if ( !node.isConnected || node.nodeValue !== raw ) { abandon(); return; }
        const translated = raw.slice( 0, raw.length - raw.trimStart().length ) + value + raw.slice( raw.trimEnd().length );
        node.nodeValue = translated;
        lastText.set( node, translated );
      } } );
    }
    for ( const slot of freshSlots ) {
      const raw = slot.el.getAttribute( slot.attr ) || '';
      const text = raw.trim();
      if ( !text ) continue;
      const bucket = originalAttributes.get( slot.el ) || {};
      bucket[ slot.attr ] = raw;
      originalAttributes.set( slot.el, bucket );
      const previous = lastAttrs.get( slot.el );
      if ( previous ) delete previous[ slot.attr ];
      const abandon = () => { delete bucket[ slot.attr ]; };
      items.push( { text, abandon, apply: value => {
        if ( !slot.el.isConnected || slot.el.getAttribute( slot.attr ) !== raw ) { abandon(); return; }
        const translated = raw.slice( 0, raw.length - raw.trimStart().length ) + value + raw.slice( raw.trimEnd().length );
        slot.el.setAttribute( slot.attr, translated );
        const applied = lastAttrs.get( slot.el ) || {};
        applied[ slot.attr ] = translated;
        lastAttrs.set( slot.el, applied );
      } } );
    }
    if ( !items.length ) return;

    const uniqueTexts: string[] = [];
    const indexByText = new Map<string, number>();
    const itemUnique: number[] = [];
    for ( const item of items ) {
      let idx = indexByText.get( item.text );
      if ( idx === undefined ) { idx = uniqueTexts.length; indexByText.set( item.text, idx ); uniqueTexts.push( item.text ); }
      itemUnique.push( idx );
    }

    try {
      const { planTranslationBatches, assembleTranslations } = await import( '../lib/siteLanguageBatches' );
      if ( signal.aborted ) return;
      const cache = sessionTranslations.current;
      const translatedByUnique = new Array<string>( uniqueTexts.length );
      const uncachedTexts: string[] = [];
      const uncachedIndices: number[] = [];
      uniqueTexts.forEach( ( sourceText, idx ) => {
        const hit = cache.get( `${code}\0${sourceText}` );
        if ( hit !== undefined ) translatedByUnique[ idx ] = hit;
        else { uncachedTexts.push( sourceText ); uncachedIndices.push( idx ); }
      } );

      if ( uncachedTexts.length ) {
        const plan = planTranslationBatches( uncachedTexts );
        const replies = new Map<number, string>();
        // Bounded concurrency (3 batches per wave) cuts multi-batch translation latency by ~65%
        // while staying comfortably below API Gateway's 15 rps throttle.
        const CONCURRENCY = 3;
        for ( let start = 0; start < plan.batches.length; start += CONCURRENCY ) {
          const wave = plan.batches.slice( start, start + CONCURRENCY );
          await Promise.all( wave.map( async batch => {
            const response = await fetch( `${API_BASE}/translate`, {
              method: 'POST',
              signal,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify( { texts: batch.map( index => plan.parts[ index ].text ), targetLanguage: code, sourceLanguage: 'en' } ),
            } );
            if ( signal.aborted ) return;
            if ( !response.ok ) throw new Error( 'translate failed' );
            const payload = await response.json();
            const rows: Array<{ translatedText?: string }> = payload?.translations || [];
            if ( rows.length !== batch.length || rows.some( row => typeof row?.translatedText !== 'string' || !row.translatedText.trim() ) ) throw new Error( 'translation shape mismatch' );
            rows.forEach( ( row, i ) => { replies.set( batch[ i ], row.translatedText! ); } );
          } ) );
          if ( signal.aborted ) return;
        }
        const assembled = assembleTranslations( plan, replies );
        if ( cache.size > 2000 ) cache.clear();
        assembled.forEach( ( value, i ) => {
          translatedByUnique[ uncachedIndices[ i ] ] = value;
          cache.set( `${code}\0${uncachedTexts[ i ]}`, value );
        } );
      }
      if ( signal.aborted ) return;
      writingRef.current = true;
      try { items.forEach( ( item, i ) => item.apply( translatedByUnique[ itemUnique[ i ] ] ) ); }
      finally { writingRef.current = false; }
    } catch ( error ) {
      // Failed incremental reads must not permanently mark English as translated.
      if ( !signal.aborted ) for ( const item of items ) item.abandon();
      throw error;
    }
  }, [] );

  /**
   * EVERY CLIENT-SIDE NAVIGATION GOES BACK TO ENGLISH, and without this the site served
   * half-translated pages.
   *
   * THE DEFECT, as reported with a screenshot of /post/<slug>/ in Arabic: after translating a
   * page and then clicking through to another post, the chrome stayed Arabic - "شارك", "أقدم",
   * "أحدث", "المزيد في محادثات" - while every post title rendered in English, the whole
   * document still laid out right-to-left, and the language control still claimed AR.
   *
   * WHY, and it is not the translator's fault. This is a Next.js client-side route change, so
   * the document is never reloaded:
   *
   *   the shared chrome - header, footer, this widget, the share row - is NOT re-rendered, so
   *   its Text nodes survive the navigation still holding translated values
   *
   *   the page body IS re-rendered, so it arrives fresh from React in English
   *
   *   `lang` and `dir` live on <html>, outside React entirely, so the right-to-left layout
   *   persisted under English text - exactly the defect applyDirection() was written for,
   *   reappearing by a different route
   *
   *   `originals.current` kept Text node references for the PREVIOUS page's body, which are
   *   detached after the navigation. That is the stale cache: dead keys pinned in a Map, and
   *   a restore() that could never reach the nodes that needed restoring.
   *
   * RESETTING IS THE RIGHT ANSWER RATHER THAN RE-TRANSLATING, and the choice is already
   * recorded two effects down: a selection is deliberately not persisted, because translation
   * is billed per character and auto-translating each new page is what the removed
   * localStorage key used to do. So navigation returns to the documented resting state - "the
   * page always arrives in English and translates only when someone asks it to" - instead of
   * silently spending on a page nobody asked to have translated.
   *
   * ON routeChangeStart, NOT routeChangeComplete. At Start the old body nodes are still
   * attached, so restore() reaches all of them and the English is in place before the new page
   * paints. At Complete the chrome would flash translated text for a frame first.
   *
   * `originals.current` is cleared, not merely restored, so the Map cannot accumulate one
   * page's worth of dead Text nodes per navigation.
   *
   * The router is read defensively: this component renders in _app.tsx where a router always
   * exists, but it is also mounted directly by tests that do not provide one.
   */
  /**
   * LIVE-CONTENT OBSERVER. While a non-English language is active, pages like Nano Climate insert
   * new English text AFTER the initial translation pass (search results, Air Forecast cards,
   * pollutant popovers, Google health/condition strings that arrive from a later API response).
   * Without this, the page becomes half-translated. A MutationObserver watches the content root
   * and translates only the NEW eligible text/attributes, batched and debounced.
   *
   * Loop safety: every write we make flips `writingRef` true (see translateInto/restore), and the
   * callback bails while it is set. Dedup: translateInto skips nodes/attrs already in
   * originals/attrOriginals, so re-observing a node we already handled costs nothing. Billing:
   * only unseen English strings are sent, batched and de-duplicated per request.
   */
  const stopObserver = useCallback( () => {
    if ( mutationTimer.current ) { clearTimeout( mutationTimer.current ); mutationTimer.current = null; }
    if ( observerRef.current ) { observerRef.current.disconnect(); observerRef.current = null; }
  }, [] );

  const startObserver = useCallback( () => {
    if ( typeof MutationObserver === 'undefined' ) return;
    stopObserver();
    const root = contentRoot();
    const schedule = () => {
      // Ignore our own writes, and skip entirely if we are back on English.
      if ( writingRef.current || currentRef.current === 'en' ) return;
      // Debounce bursts of mutations into a single translation pass (120ms).
      if ( mutationTimer.current ) clearTimeout( mutationTimer.current );
      mutationTimer.current = setTimeout( () => {
        mutationTimer.current = null;
        const code = currentRef.current;
        const run = translationRun.current;
        if ( !run || run.signal.aborted || code === 'en' || writingRef.current ) return;
        // Re-collect; translateInto filters out everything already handled, so this only
        // translates genuinely new English content.
        const nodes = collectTextNodes( root );
        const slots = collectAttrSlots( root );
        void translateInto( code, nodes, slots, run.signal ).catch( () => { /* leave new text English on failure */ } );
      }, 120 );
    };
    const observer = new MutationObserver( schedule );
    observer.observe( root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [ ...TRANSLATABLE_ATTRS ] } );
    observerRef.current = observer;
    // Include content that arrived while the initial language request was in flight.
    schedule();
  }, [ contentRoot, stopObserver, translateInto ] );

  const resetTranslation = useCallback( () => {
    stopObserver();
    translationRun.current?.abort();
    translationRun.current = null;
    restore();
    originals.current = null;
    attrOriginals.current = null;
    currentRef.current = 'en';
    document.documentElement.lang = 'en';
    applyDirection( 'en' );
  }, [ restore, stopObserver ] );

  const router = useRouter();
  useEffect( () => {
    const events = router?.events;
    if ( !events ) return;
    const resetToEnglish = () => {
      resetTranslation();
      setCurrent( 'en' );
      setBusy( false );
      setStatus( '' );
      setOpen( false );
    };
    events.on( 'routeChangeStart', resetToEnglish );
    return () => { events.off( 'routeChangeStart', resetToEnglish ); };
  }, [ router?.events, resetTranslation ] );

  useEffect( () => () => { resetTranslation(); }, [ resetTranslation ] );

  // A catalogue read is useful only after opening the picker. Retain the
  // successful catalogue for this mounted widget; never translate on page load.
  useEffect( () => {
    if ( !open || langs.length >= 2 ) return;
    const controller = new AbortController();
    queueMicrotask( () => { if ( !controller.signal.aborted ) setCatalogueState( 'loading' ); } );
    ( async () => {
      try {
        const response = await fetch( `${API_BASE}/languages`, { signal: controller.signal } );
        if ( !response.ok ) throw new Error( 'language catalogue unavailable' );
        const rows: Array<{ code: string; name: string }> = ( await response.json() ).languages || [];
        const normalized = rows.filter( row => !DROP_CODES.has( row.code ) ).map( row => {
          const base = row.code.toLowerCase().split( '-' )[ 0 ];
          return { code: row.code, name: RENAME[ row.code ] || row.name, native: NATIVE[ base ] };
        } ).sort( ( a, b ) => {
          const pa = BHARAT_DEFAULT_ORDER[ a.code.toLowerCase().split( '-' )[ 0 ] ];
          const pb = BHARAT_DEFAULT_ORDER[ b.code.toLowerCase().split( '-' )[ 0 ] ];
          if ( pa !== undefined && pb !== undefined ) return pa - pb;
          if ( pa !== undefined ) return -1;
          if ( pb !== undefined ) return 1;
          return a.name.localeCompare( b.name );
        } );
        if ( normalized.length < 2 || !normalized.some( row => row.code === 'en' ) ) throw new Error( 'language catalogue incomplete' );
        if ( controller.signal.aborted ) return;
        setLangs( normalized );
        setCatalogueState( 'idle' );
      } catch {
        if ( !controller.signal.aborted ) setCatalogueState( 'unavailable' );
      }
    } )();
    return () => controller.abort();
  }, [ open, langs.length ] );

  // Selection is scoped to the current page. The language catalogue owns the displayed label.
  const applyLanguage = useCallback( async ( code: string ) => {
    if ( busy || code === currentRef.current ) return;
    // Always translate from the current page's English, never from the previous
    // translated DOM. Abort an obsolete observer before restoring its values.
    resetTranslation();
    setCurrent( code );
    if ( code === 'en' ) {
      setStatus( publicActionText( 'success' ) );
      return;
    }

    const root = contentRoot();
    const nodes = collectTextNodes( root );
    const slots = collectAttrSlots( root );
    const run = new AbortController();
    translationRun.current = run;
    currentRef.current = code;
    setBusy( true );
    setStatus( publicActionText( 'processing' ) );

    try {
      await translateInto( code, nodes, slots, run.signal );
      if ( run.signal.aborted || translationRun.current !== run ) return;
      document.documentElement.lang = code;
      applyDirection( code );
      startObserver();
      setStatus( publicActionText( 'success' ) );
    } catch {
      if ( run.signal.aborted || translationRun.current !== run ) return;
      resetTranslation();
      setCurrent( 'en' );
      setStatus( publicActionText( 'blocked' ) );
      setBusy( false );
    } finally {
      if ( translationRun.current === run ) setBusy( false );
    }
  }, [ busy, contentRoot, resetTranslation, translateInto, startObserver ] );

  /* The ref that mirrored applyLanguage for the catalogue effect is gone with the restore it
     existed to serve. It was only ever needed because that effect had to call a callback
     whose identity changes when `busy` flips, which it could not honestly list as a
     dependency. No caller outside this component reaches applyLanguage any more. */

  /**
   * OPENING AND CLOSING THE SEARCH PANEL.
   *
   * THIS IS THE COST OF LEAVING THE NATIVE CONTROL, and it is worth naming rather than
   * burying. A <select> gave us keyboard navigation, screen-reader announcement, an
   * outside-click that could not go wrong and the OS picker on a phone - all of it free and
   * all of it correct. A custom box means owning every part of that: arrow keys, Enter,
   * Escape, aria-expanded, aria-activedescendant, focus into the input on open, focus back
   * to the chip on close, and a document listener that does not fight the pill's own clicks.
   * Everything below is that bill being paid. If a future change is tempted to simplify it,
   * the thing that breaks first is the keyboard, and nobody notices a broken keyboard by
   * looking at a screenshot.
   */
  const closePanel = useCallback( ( returnFocus: boolean ) => {
    setOpen( false );
    setQuery( '' );
    setActive( 0 );
    // Focus goes back to the chip, not to the body. Dropping focus to the body would send a
    // keyboard user back to the top of the document, which is a page-length punishment for
    // pressing Escape.
    if ( returnFocus ) chipRef.current?.focus( { preventScroll: true } );
  }, [] );

  useEffect( () => {
    if ( !open ) return;
    // The input is focused in an effect rather than with autoFocus: autoFocus on a
    // conditionally rendered element is inconsistent across browsers, and on iOS it can
    // raise the keyboard before the panel has finished positioning.
    inputRef.current?.focus();

    const onPointerDown = ( event: MouseEvent | TouchEvent ) => {
      const bar = barRef.current;
      if ( bar && event.target instanceof Node && !bar.contains( event.target ) ) closePanel( false );
    };
    // Capture phase, so a click on a page element that stops propagation still closes the
    // panel. Without it the panel can be left open behind an overlay that swallowed the event.
    document.addEventListener( 'mousedown', onPointerDown, true );
    document.addEventListener( 'touchstart', onPointerDown, true );
    return () => {
      document.removeEventListener( 'mousedown', onPointerDown, true );
      document.removeEventListener( 'touchstart', onPointerDown, true );
    };
  }, [ open, closePanel ] );

  /**
   * THE PILL PARKS ABOVE THE FOOTER INSTEAD OF SLIDING OVER IT.
   *
   * The problem, measured at the end of the home page on every phone size: the pill landed
   * INSIDE the footer at all seven of them, covering the brand lockup or the tagline. A
   * fixed element and a footer both want the bottom of the screen, and the footer is the
   * one that has content in it.
   *
   * WHY NOT JUST HIDE IT THERE. That was the obvious alternative and it is the wrong one:
   * somebody who has read to the end of the page is the most likely person in the session
   * to want to talk to us, and hiding the contact button at that exact moment is the
   * opposite of what it is for. So it moves instead of disappearing - it stops descending
   * when the footer's top edge arrives and rides up with it.
   *
   * WHY THE FOOTER IS MEASURED RATHER THAN ASSUMED. A hardcoded offset would have been
   * right on six phones and wrong on the narrowest: at 280px the footer is 216px tall, not
   * 192, because the tagline wraps onto an extra line. Reading the live rectangle also means
   * a future change to the footer's own height needs no edit here.
   *
   * THE CEILING IS NOT DECORATION. A short viewport with a tall footer - a landscape phone,
   * or a footer that grows - would push a naively parked pill up behind the fixed header,
   * turning one collision into another. No current device triggers it (on a 320x568 screen
   * the parked pill sits at y316 and the header ends at y96), which is exactly why it has to
   * be written down rather than discovered later.
   *
   * MOBILE ONLY. Above 767px the footer is 179px tall and the pill clears it at its resting
   * 20px now that the lime dash has moved out of that corner, so there is nothing to solve
   * and no listener worth paying for.
   */
  useEffect( () => {
    // The dashboard is the one surface with a real BottomNav to clear, and the one with no
    // footer to park above. Detected once - a page does not change shell without remounting.


    let frame = 0;
    const visual = window.visualViewport;
    const compute = () => {
      setAppShell( !!document.querySelector( '.layout' ) );
      frame = 0;
      const bar = barRef.current;
      const pill = bar?.querySelector<HTMLElement>( '.wc-pill' );
      if ( !bar || !pill ) return;
      const footer = document.querySelector( 'footer.ft-footer' );
      const header = document.querySelector( 'header.hdr' );
      // Do not change the private Workspace BottomNav geometry.
      if ( !header || !footer ) {
        setParkedBottom( null );
        setPanelMax( Math.max( 132, Math.round( pill.getBoundingClientRect().top - HEADER_GAP - PANEL_GAP ) ) );
        return;
      }
      // CSS fixed offsets and DOMRects are in layout-viewport coordinates. The
      // VisualViewport offset locates the visible rectangle inside that space;
      // do not add it a second time to header/footer DOMRects. Use the root's
      // viewport height (excluding scrollbars) for the fixed bottom coordinate.
      const layoutHeight = document.documentElement.clientHeight || window.innerHeight;
      const viewportWidth = visual?.width || document.documentElement.clientWidth;
      const viewportHeight = visual?.height || layoutHeight;
      const viewportTop = visual?.offsetTop || 0;
      const viewportLeft = visual?.offsetLeft || 0;
      const safeBottom = Number.parseFloat( window.getComputedStyle( bar ).getPropertyValue( '--safe-bottom' ) ) || 0;
      const geometry = publicSupportGeometry( {
        layoutHeight, viewportTop, viewportHeight, viewportWidth,
        headerBottom: header.getBoundingClientRect().bottom,
        footerTop: footer.getBoundingClientRect().top,
        pillHeight: pill.getBoundingClientRect().height || 54, safeBottom, open,
      } );
      const inset = viewportWidth <= MOBILE_MAX ? 16 : 20;
      const style = window.getComputedStyle( bar );
      const leftGap = Math.max( inset, Number.parseFloat( style.getPropertyValue( '--safe-left' ) ) || 0 );
      const rightGap = Math.max( inset, Number.parseFloat( style.getPropertyValue( '--safe-right' ) ) || 0 );
      bar.style.setProperty( '--wc-visible-left', `${viewportLeft}px` );
      bar.style.setProperty( '--wc-visible-right', `${Math.max( 0, document.documentElement.clientWidth - viewportLeft - viewportWidth )}px` );
      bar.style.setProperty( '--wc-panel-width', `${Math.max( 1, viewportWidth - leftGap - rightGap )}px` );
      // Allow the closed mobile pill to settle below Everyday Bharat with a
      // 12px gap, retaining the safe inset and the existing footer stop.
      const closing = !open && viewportWidth <= MOBILE_MAX
        ? document.querySelector( '.home-shell .home-close-panel' ) : null;
      let bottom = geometry.bottom;
      if ( closing ) {
        const edge = closing.getBoundingClientRect().bottom;
        const pillHeight = pill.getBoundingClientRect().height;
        const available = layoutHeight - edge - pillHeight - 12;
        const minimum = Math.max( 0, layoutHeight - viewportTop - viewportHeight ) + safeBottom + 8;
        if ( available >= minimum && edge + 12 + pillHeight <= footer.getBoundingClientRect().top - 16 ) {
          bottom = Math.min( bottom, available );
        }
      }
      setParkedBottom( bottom );
      setPanelMax( geometry.panelMax );
    };
    const onScroll = () => { if ( !frame ) frame = requestAnimationFrame( compute ); };
    onScroll();
    window.addEventListener( 'scroll', onScroll, { passive: true } );
    window.addEventListener( 'resize', onScroll );
    visual?.addEventListener( 'resize', onScroll );
    visual?.addEventListener( 'scroll', onScroll );
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver( onScroll ) : null;
    for ( const node of [ barRef.current?.querySelector( '.wc-pill' ), document.querySelector( 'footer.ft-footer' ), document.querySelector( 'header.hdr' ) ] ) {
      if ( node ) observer?.observe( node );
    }
    return () => {
      if ( frame ) cancelAnimationFrame( frame );
      window.removeEventListener( 'scroll', onScroll );
      window.removeEventListener( 'resize', onScroll );
      visual?.removeEventListener( 'resize', onScroll );
      visual?.removeEventListener( 'scroll', onScroll );
      observer?.disconnect();
    };
  }, [ open ] );

  // Keep the picker visible before its first request, and offer retry on reopen.
  const hits = searchLanguages( langs, query );
  // The combobox owns keyboard focus; keep its active option visible in the
  // list's own scrollport without scrolling the document or raising the keyboard.
  useEffect( () => {
    if ( !open ) return;
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>( '.wc-row.is-active' );
    if ( !list || !row ) return;
    const listBox = list.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    if ( rowBox.top < listBox.top ) list.scrollTop -= listBox.top - rowBox.top;
    else if ( rowBox.bottom > listBox.bottom ) list.scrollTop += rowBox.bottom - listBox.bottom;
  }, [ open, active, query, panelMax, langs ] );
  // Keep the established uppercase base language code in the compact pill.
  const chipLabel = ( current.split( '-' )[ 0 ] || 'en' ).toUpperCase();
  const chipName = langs.find( lang => lang.code === current )?.name || ( current === 'en' ? 'English' : chipLabel );

  return (
    <div
      ref={ barRef }
      role="complementary"
      data-wc-no-translate="true"
      onBlur={ event => {
        if ( open && event.relatedTarget instanceof Node && !event.currentTarget.contains( event.relatedTarget ) ) closePanel( false );
      } }
      className={ `wc-langbar ${appShell ? 'is-appshell' : ''}`.trim() }
      /* The parked offset has to be inline: it is a measured pixel value that changes on
         every scroll frame, so there is no stylesheet form of it. null leaves the CSS
         resting value in charge, which is what keeps desktop and the un-scrolled state
         entirely declarative. */
      style={ parkedBottom === null ? undefined : { bottom: `${parkedBottom}px` } }
    >
      <style jsx>{`
        /* WE OWN THE STACKING CONTEXT. The WhatsApp button used to be injected by an
           external script at z-index 2147483647 - the maximum 32-bit integer - which
           nothing could be stacked above, so this component had to derive its geometry
           from that button's and shove its panel sideways to avoid being punched through.
           That script is retired and the button is the left half of the pill below, so
           z-index only has to clear the mobile BottomNav (1200) and the header menu
           (1002). 1300 does both. */
        /* THE INSET IS A CUSTOM PROPERTY, AND THAT IS THE WHOLE POINT OF THIS SHAPE.
           With right:20px the widget stayed pinned right in Arabic, on the side a
           right-to-left reader's eye leaves last, sitting over the end of every line.
           Two repairs were tried and measured before this one. inset-inline-end does not
           survive the build: Lightning CSS rewrites any direction-conditional rule - a
           logical inset OR a [dir='rtl'] override - into a matched pair of :lang() rules,
           one negated with :not(:is(...)) and one positive. :lang() is a pseudo-class, so
           the compiled base selector gains a specificity class and scores (0,3,0), while the
           mobile override below stays plain at (0,2,0). The base rule then WINS INSIDE THE
           MEDIA QUERY and the phone pill renders at 20px where the media query asks for
           16px. uicheck caught it twice; it is invisible in the source, which reads
           correctly in both places.
           Declaring the distance ONCE as --wc-inset removes the conflict instead of trying
           to out-specify it: the media query overrides only the variable, and the two
           direction rules below are the sole place left/right are ever set. Custom
           properties cascade on their own, so specificity never enters into it.
           NOTE FOR ANYONE EDITING THESE COMMENTS: no backticks. This block is inside a
           styled-jsx template literal, and a backtick closes it - which turns the rest of
           the stylesheet into JSX and fails the build with an unrelated-looking
           "Unexpected token" several hundred lines further down. */
        .wc-langbar{--wc-inset:20px;position:fixed;right:calc(var(--wc-visible-right,0px) + max(var(--wc-inset),var(--safe-right,0px)));left:auto;bottom:20px;top:auto;z-index:1300;display:flex;flex-direction:column;align-items:flex-end;gap:10px;max-inline-size:var(--wc-panel-width,calc(100vw - var(--wc-inset) - var(--wc-inset)));font-family:var(--font-sans)}
        :global([dir='rtl']) .wc-langbar{right:auto;left:calc(var(--wc-visible-left,0px) + max(var(--wc-inset),var(--safe-left,0px)))}

        /* THE PILL. One container, two actions, reading as a single object rather than the
           two unrelated circles this replaced. 4px of padding around 44px controls makes
           it 52px tall.
           position:relative so the progress sweep below can pin to its bottom edge, and
           overflow:hidden so that sweep is clipped to the pill's rounded shape. */
         .wc-pill{position:relative;overflow:hidden;display:inline-flex;align-items:center;gap:2px;box-sizing:border-box;max-inline-size:100%;min-inline-size:0;padding:4px;background:var(--public-bg);border:1.5px solid var(--public-brand-lime);border-radius:9999px;box-shadow:0 6px 22px rgba(16,32,24,.14)}
        /* Full-strength lime with #1a3a2a type: the palette's own-surface pairing, correct
           here because contacting us is the primary action. Deliberately NOT WhatsApp
           green - that is their brand, not ours, and it was the one off-palette colour on
           every public page. */
        /* min-width/min-height ARE LOAD-BEARING, not belt-and-braces. Two global rules
           fight over every <a> on this site and the widget loses the fight silently:
           tokens.css raises min-width AND min-height to 44px below 768px (a fair
           touch-target floor), then Layout.css:94 resets min-height to 32px for the same
           selector list with no media query - later in the cascade, same specificity, so
           it wins - and never touches min-width. The floor thus applied to width only,
           and this 40px circle rendered as a 44x40 OVAL on every phone, because
           border-radius:50% follows the box. Pinning both axes here (two classes, so it
           outranks the bare element selector) is what keeps it round. uicheck.js asserts
           width === height at 4 widths so it cannot come back.
           NOTE for future edits in this block: no backticks in these comments. This file
           is a template literal, so a backtick ends the CSS early and the build fails with
           "Expected '</', got 'ident'" pointing at the comment rather than the cause. */
        .wc-wa{flex:0 0 44px;width:44px;height:44px;min-width:44px;min-height:44px;border-radius:50%;background:#d1f470;color:var(--public-text,#1a1a1a);display:grid;place-items:center;text-decoration:none;transition:background-color .2s}
        .wc-wa:hover{background:#c5e866}
        /* OPAQUE #1a3a2a. This was rgba(26,58,42,.22), which over the lime pill behind it
           composites to rgb(169,203,97) and measures 1.48:1 - under the 3:1 WCAG 1.4.11
           asks of a focus indicator. Opaque dark green on lime #d1f470 is 10.04:1, and it
           is the pair this design language already uses for type on lime, so the focused
           state looks like the rest of the system rather than like a new treatment. */
        .wc-wa:focus-visible{outline:3px solid var(--public-control-focus);outline-offset:2px}
        .wc-wa svg{width:23px;height:23px;display:block}
        .wc-sep{width:1px;height:24px;background:var(--public-brand-lime);flex:0 0 auto}

        /* THE CHIP IS A BUTTON THAT OPENS THE SEARCH PANEL.
           It was a transparent <select> stretched over the chip, which bought keyboard
           navigation, screen-reader announcement and the phone's OS picker for nothing. That
           is a real loss and it was traded deliberately: the picker showed the provider's
           raw 76-entry list, two-thirds of it irrelevant, with no way to search on desktop.
           What replaces it is in .wc-panel below, and the keyboard and ARIA work the select
           used to do for free is in the component.

           NO HOVER TINT. The chip used to fill with rgba(209,244,112,.38) on hover. It is
           removed on instruction, and it is the right call for a reason worth recording: the
           same tint marks the ACTIVE ROW inside the panel, so using it on the trigger as well
           meant one colour saying two different things a few pixels apart. The chip now
           signals only real state - focus, and busy. */
        .wc-chip{position:relative;display:inline-flex;align-items:center;flex:1 1 auto;box-sizing:border-box;height:auto;min-height:44px;min-width:56px;max-inline-size:100%;justify-content:center;padding:5px 9px 5px 11px;border:0;border-radius:9999px;background:transparent;color:var(--public-text,#1a1a1a);font-family:inherit;font-size:16px;font-weight:700;letter-spacing:.02em;cursor:pointer;transition:background-color .2s} :global([data-wcs="components-supportwidget"].wc-chip){position:relative;display:inline-flex;align-items:center;flex:1 1 auto;box-sizing:border-box;height:auto;min-height:44px;min-width:56px;max-inline-size:100%;justify-content:center;padding:5px 9px 5px 11px;border:0;border-radius:9999px;background:transparent;color:var(--public-text,#1a1a1a);font-family:inherit;font-size:16px;font-weight:700;letter-spacing:.02em;cursor:pointer;transition:background-color .2s}
        .wc-chip-label{flex:0 0 auto;white-space:nowrap;line-height:1.25;text-align:center}
        .wc-chip[aria-disabled='true']{cursor:progress} :global([data-wcs="components-supportwidget"].wc-chip[aria-disabled='true']){cursor:progress}
        /* FOCUS IS A RING, NEVER A FILL, and that is a cross-browser correctness fix rather
           than a preference.
           This rule used to add background:rgba(209,244,112,.38) as well. On Windows Chrome
           the chip kept that pale lime fill indefinitely after a language was chosen with
           the mouse - reported from a photograph of a real screen, with the pointer nowhere
           near the widget - so the control looked permanently switched on. Headless Chromium
           did not reproduce it: there, :focus-visible correctly did not match.
           The cause is a documented difference in how browsers resolve :focus-visible for
           PROGRAMMATIC focus. Choosing a language calls chip.focus() so a keyboard user is
           not stranded, and at that moment the previously focused element is the search
           input - and a text input always matches :focus-visible. Chrome carries that
           modality across the programmatic focus, so the chip matched too.
           Two changes make it robust rather than dependent on that resolution: the fill is
           gone, so the worst case is a legible focus ring instead of a state that reads as
           "selected", and focus is only returned when the panel was closed by keyboard. */
        .wc-chip:focus-visible{outline:3px solid var(--public-control-focus);outline-offset:2px} :global([data-wcs="components-supportwidget"].wc-chip:focus-visible){outline:3px solid var(--public-control-focus);outline-offset:2px}
        /* margin-inline-start, so the chevron sits after the label in either direction. The
           two borders are NOT logical on purpose: rotated 45deg they form a chevron pointing
           DOWN, which is an orientation rather than a side, and mirroring it would point it
           down-left for no reason. */
        .wc-arw{flex:0 0 6px;width:6px;height:6px;box-sizing:border-box;border-right:2px solid var(--public-nav-arrow);border-bottom:2px solid var(--public-nav-arrow);transform:translateY(-2px) rotate(45deg);margin-inline-start:7px;transition:transform .2s}
        .wc-chip[aria-expanded='true'] .wc-arw{transform:translateY(1px) rotate(225deg)} :global([data-wcs="components-supportwidget"].wc-chip[aria-expanded='true']) .wc-arw{transform:translateY(1px) rotate(225deg)}

        /* ===== THE SEARCH PANEL =====
           210px, and the width is the point: it is narrow enough to sit inside a 280px folded
           phone with the pill's own 16px inset and still leave room, and it never has to grow
           because every row is a single word.
           The 3px lime top edge is the same device the header dropdown and the sign-in card
           use, so a floating surface reads as ours without a lime outline on all four sides -
           which the contract reserves for interactive state and which made inputs look
           permanently focused when it was tried. */
        /* order:-1 puts the panel ABOVE the pill visually while leaving it after the pill in
           the DOM. Both halves matter: the pill sits at the bottom of the screen so the panel
           has nowhere to go but up, and DOM order is what decides tab order and the order a
           screen reader reads - the trigger should come before the thing it opens. */
         .wc-panel{order:-1;display:flex;flex-direction:column;width:min(232px,var(--wc-panel-width,calc(100vw - 32px)));min-width:0;box-sizing:border-box;background:var(--public-bg);border:1px solid var(--public-hairline);border-top:3px solid var(--public-brand-lime);border-radius:var(--public-search-shell-radius);box-shadow:var(--public-picker-panel-shadow);overflow-y:auto;overflow-x:hidden}

        /* The search is part of the panel, not a second outlined card.
           Own these radii and the single focus underline locally, on Home and
           every other route. Allow the 44px clear button to wrap at stress widths. */
        .wc-search{flex-shrink:0}
        @media (forced-colors: active){.wc-search{background:Canvas;border-bottom-color:ButtonText}.wc-search:focus-within{border-bottom-color:Highlight;outline:2px solid Highlight;outline-offset:-2px}}

        /* THIS RULE IS MOSTLY UNDOING OTHER RULES, and each reset is here because the global
           stylesheet was measurably reaching into the panel:
             box-shadow  tokens.css gives every focused input a 3px lime glow. With the input
                         permanently focused that drew a heavy lime rounded box around the
                         search field - the single most visible thing in the panel, and not
                         designed.
             min-height  tokens.css sets 44px on every input. It made the field 44px, the
                         search row 65px and the whole panel 302px instead of ~230.
             radius      var(--radius-md) rounded the field inside an already-rounded panel.
           None of these needed !important to beat - the styled-jsx class pair simply has to
           name the property. Anything NOT named here silently keeps the global value, which
           is exactly how all three arrived.
           font-size:16px stays for iOS Safari, which zooms the viewport when a focused form
           control is under 16px and does not zoom back out on blur. Layout.css happens to
           force 16px on every input anyway, but this must not depend on that. */
        .wc-search input{flex:1 1 68px;width:auto;min-width:0;min-height:42px;height:auto;border:0;border-radius:var(--public-search-field-radius);outline:0;box-shadow:none;padding:0;margin:0;background:transparent;font-family:inherit;font-size:16px;font-weight:600;color:var(--public-text,#1a1a1a)}
        .wc-search > :global(.public-search-clear){margin-inline-start:auto}
        .wc-search input:focus{border:0;box-shadow:none;outline:0}
        .wc-search input::placeholder{color:var(--public-muted);font-weight:400}

        /* FIXED HEIGHT, NO SCROLLING. Five rows is the measured worst case for a two-letter
           query across the whole catalogue - the 'ma' cluster of Macedonian, Malay,
           Malayalam, Maltese, Marathi - so the panel never scrolls and never changes height
           once two characters are in. overflow is hidden rather than auto for that reason: an
           auto scroller here would be dead weight that occasionally flickers a scrollbar. */
        /* min-height:0 is load-bearing in a flex column: without it a flex item refuses to
           shrink below its content size, so max-height on the panel would be ignored and the
           rows would push straight through the header on a short screen. */
        /* scrollbar-width STAYS; the colour was deleted. It was a 15%-alpha dark green on a
           transparent track, which composites to #e8ecea over white - 1.16:1 on the lime track,
           effectively invisible - and being Gecko-only it made Firefox disagree with every
           other engine on a widget that mounts on every public page. The single declaration
           lives in src/styles/inner-ux.css and reads the --scrollbar-* tokens. This line
           stays because Gecko does not inherit scrollbar-width and that block sets it on
           html only. */
        .wc-rows{box-sizing:border-box;overflow-y:auto;min-height:0;padding:4px 6px;overscroll-behavior:contain;scrollbar-width:thin}
        /* min-height is DECLARED, not inherited. Measured at 46px before this line, which
           came from a global min-height rule on every button in the shared stylesheet - the
           row happened to clear the touch-target floor by luck. Accidentally correct is how
           the WhatsApp circle ended up a 44x40 oval, so the floor is stated here: 44px,
           which also makes the panel's height predictable at 5 rows plus the search field. */
        /* text-align:start, not left: a language row holds a native name, and in Arabic or
           Urdu that name has to begin at the reader's starting edge. */
        .wc-row{display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;width:100%;min-height:var(--public-picker-option-height);padding:10px 8px;border:0;border-radius:var(--public-picker-option-radius);background:transparent;font-family:inherit;font-size:16px;font-weight:600;color:var(--public-text,#1a1a1a);text-align:start;cursor:pointer;transition:background-color .12s} :global([data-wcs="components-supportwidget"].wc-row){display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;width:100%;min-height:var(--public-picker-option-height);padding:10px 8px;border:0;border-radius:var(--public-picker-option-radius);background:transparent;font-family:inherit;font-size:16px;font-weight:600;color:var(--public-text,#1a1a1a);text-align:start;cursor:pointer;transition:background-color .12s}
        /* is-active is the keyboard/pointer highlight; is-on is the language currently
           showing. Solid lime for the current one, tint for the highlight - the same pairing
           as the header menu, where active==hover was itself a defect that had to be fixed. */
        .wc-row.is-active{background:var(--public-brand-lime);outline:1px solid var(--public-control-focus);outline-offset:-2px} :global([data-wcs="components-supportwidget"].wc-row.is-active){background:var(--public-brand-lime);outline:1px solid var(--public-control-focus);outline-offset:-2px}
        .wc-row.is-on{background:var(--public-brand-lime)} :global([data-wcs="components-supportwidget"].wc-row.is-on){background:var(--public-brand-lime)}
        .wc-row:focus-visible{outline:3px solid var(--public-control-focus);outline-offset:-3px} :global([data-wcs="components-supportwidget"].wc-row:focus-visible){outline:3px solid var(--public-control-focus);outline-offset:-3px}
        .wc-row-name{min-width:0;overflow-wrap:anywhere;white-space:normal}
        .wc-row-code{flex:0 0 auto;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:700;letter-spacing:.03em;color:var(--public-brand-green);opacity:.8}
        .wc-row.is-on .wc-row-code{color:var(--public-brand-green);opacity:1} :global([data-wcs="components-supportwidget"].wc-row.is-on) .wc-row-code{color:var(--public-brand-green);opacity:1}

        .wc-empty,.wc-more{margin:0;padding:8px 12px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600;color:var(--public-muted);background:var(--public-bg);overflow-wrap:anywhere}
        .wc-more{flex-shrink:0;border-top:1px solid var(--public-hairline)}

        /* Keep the busy control focusable, and distinguish real translation
           from completion. No opacity pulse, shadow animation, or fake percentage. */
        .wc-chip.is-busy{background:var(--public-form-active-surface);cursor:progress} :global([data-wcs="components-supportwidget"].wc-chip.is-busy){background:var(--public-form-active-surface);cursor:progress}
        .wc-sweep{position:absolute;bottom:2px;left:calc(50% - 12px);width:24px;height:2px;background:var(--public-forest-ink);transform-origin:center;pointer-events:none;animation:wc-sweep 1.1s ease-in-out infinite}
        @keyframes wc-sweep{0%,100%{transform:scaleX(.35)}50%{transform:scaleX(1)}}
        @media(prefers-reduced-motion:no-preference){.wc-panel{animation:wc-panel-in var(--public-form-motion) both}}
        @keyframes wc-panel-in{from{transform:translateY(4px)}to{transform:translateY(0)}}

        .wc-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

        /* ===== MOBILE =====
           TWO THINGS CHANGE BELOW 768px, AND THE OLD NOTE HERE WAS WRONG ON BOTH.
           It read: "the pill keeps its size - shrinking a support control on the device most
           likely to need it is the wrong trade... What changes is the bottom offset: the
           phone BottomNav is 60px plus the safe-area inset, so the pill sits above it."

           1. THE SIZE. The established short code stays visible even while translation
              is busy. The pill uses only the needed width. Mobile hides the chevron
              and keeps both targets at least 44px.

           2. THE BOTTOM OFFSET WAS CLEARING A BAR THAT IS NOT THERE. 72px existed for the
              dashboard BottomNav, and BottomNav is rendered by Layout.tsx, which no public
              page uses. Checked at fourteen widths: absent at every one. So every public
              phone page floated the pill 72px above empty space while desktop sat at 20px.
              Public pages now match desktop at 20px; .is-appshell keeps the 72px for the
              dashboard, where the bar is real. */
        @media(max-width:767px){
          /* Only the VARIABLE changes here. Setting right/left directly loses to the
             compiled base selector, which carries a :lang() specificity class - see the
             note on the base rule. */
          .wc-langbar{--wc-inset:16px;top:auto;bottom:calc(20px + env(safe-area-inset-bottom))}
          .wc-langbar.is-appshell{bottom:calc(72px + env(safe-area-inset-bottom))}
          /* R6: the phone pill is 44px tall (the controls are 44px, so no padding or border adds to it)
             and the lime ring is drawn inside as a shadow. */
          .wc-pill{padding:0;gap:0;border:0;box-shadow:inset 0 0 0 1.5px var(--public-brand-lime),0 6px 22px rgba(16,32,24,.14)}
          /* Keep the compact code and the 44px touch target. */
          .wc-chip{min-width:44px;padding:5px 14px;font-size:16px} /* Keep the compact code and the 44px touch target. */ :global([data-wcs="components-supportwidget"].wc-chip){min-width:44px;padding:5px 14px;font-size:16px} :global([data-wcs="components-supportwidget"].wc-chip){min-width:44px;padding:5px 14px;font-size:16px}
          .wc-arw{display:none}
          .wc-sep{height:22px}
        }
        @media(max-width:560px){.wc-langbar{bottom:calc(8px + env(safe-area-inset-bottom))}.wc-langbar.is-appshell{bottom:calc(72px + env(safe-area-inset-bottom))}}
        @media print{.wc-langbar{display:none}}
        @media(prefers-reduced-motion:reduce){
          .wc-chip,.wc-wa,.wc-arw,.wc-row{transition:none} :global([data-wcs="components-supportwidget"].wc-chip), :global([data-wcs="components-supportwidget"].wc-row){transition:none}
          .wc-panel,.wc-sweep{animation:none;transform:none}
        }
        @media(forced-colors:active){.wc-chip.is-busy{outline:2px solid Highlight;outline-offset:-2px} :global([data-wcs="components-supportwidget"].wc-chip.is-busy){outline:2px solid Highlight;outline-offset:-2px}.wc-sweep{background:ButtonText}}
      `}</style>

      <div className="wc-pill">
        {/* Direct WhatsApp contact link. Keep native anchor navigation and accessibility. */}
        <a
          className="wc-wa"
          href={ WHATSAPP_CONTACT_URL }
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with us on WhatsApp"
          title="Chat with us on WhatsApp"
        >
          {/* Official WhatsApp glyph, inlined. Inlined rather than loaded from the asset
              host because a remote SVG carries its own hardcoded fill, which CSS cannot
              reach - so it could not follow currentColor - and it adds a request that can
              leave the button empty while in flight. */}
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{glyphs.whatsapp}</svg>
        </a>

        <span className="wc-sep" aria-hidden="true" />

        {/* THE CHIP USES aria-disabled, NOT disabled, and that was a real bug caught by
            driving the keyboard rather than looking at it. The disabled attribute was
            correct-looking and wrong: choosing a language sets busy, React re-renders, the
            chip becomes disabled - and a disabled element CANNOT HOLD FOCUS, so the browser
            drops focus to the body. A keyboard user who picked a language was thrown back to
            the top of the document, every time, silently. Escape kept focus correctly and
            Enter did not, which is exactly how it surfaced.
            aria-disabled announces the same state to a screen reader while leaving the
            element focusable; the click handler does the actual refusing.

            Note for future edits: this comment lives HERE, outside the parentheses, because
            a JSX comment placed inside `cond && ( ... )` is a second expression where only
            one is allowed, and Turbopack reports it as a parse error on the line after it. */}
          <Button data-wcs="components-supportwidget" variant="bare"
            ref={ chipRef }
            className={ `wc-chip ${busy ? 'is-busy' : ''}`.trim() }
            aria-disabled={ busy }
            aria-busy={ busy || undefined }
            aria-expanded={ open }
            aria-controls={ open ? 'wc-lang-panel' : undefined }
            aria-label={ busy ? `Translation in progress — ${chipName}` : `${chipLabel} — Language: ${chipName}. Choose another.` }
            title={ busy ? 'Translating…' : undefined }
            onClick={ () => {
              // The refusal that `disabled` used to do for us, minus the focus loss.
              if ( busy ) return;
              if ( open ) closePanel( true );
              else { setQuery( '' ); setActive( 0 ); setOpen( true ); }
            } }
          >
            <span className="wc-chip-label" dir="auto">{ chipLabel }</span>
            <span className="wc-arw" aria-hidden="true" />
            { busy && <span className="wc-sweep" aria-hidden="true" /> }
          </Button>
      </div>

      { open && (
        <div
          className="wc-panel" data-public-picker-panel=""
          id="wc-lang-panel"
          style={ panelMax === null ? undefined : { maxHeight: `${panelMax}px` } }
        >
          {/* The search row. A real <input>, so the platform still supplies text selection,
              dictation, paste and a mobile keyboard - the parts of the native control that
              were never worth reimplementing.
              The keyboard handler lives here rather than on the list because focus stays in
              the input the whole time: arrows move the highlight, they do not move focus.
              That is what aria-activedescendant is for, and it is why a screen reader can
              announce the highlighted row while the user is still typing. */}
          <div className="wc-search" data-public-picker-search="">
                <PublicSearchLabel>{ 'Search language' }</PublicSearchLabel>
            <input
              ref={ inputRef }
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="wc-lang-list"
              aria-autocomplete="list"
              aria-activedescendant={ hits.length ? `wc-lang-${hits[ Math.min( active, hits.length - 1, MAX_ROWS - 1 ) ].code}` : undefined }
              aria-label="Search language"
              placeholder="Search language"
              value={ query }
              autoComplete="off"
              spellCheck={ false }
              onChange={ event => { setQuery( event.target.value ); setActive( 0 ); } }
              onKeyDown={ event => {
                if ( event.nativeEvent.isComposing ) return;
                if ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) {
                  // preventDefault so the caret does not jump to either end of the input,
                  // which is what the browser does with an arrow key in a text field.
                  event.preventDefault();
                  const shown = Math.min( hits.length, MAX_ROWS );
                  if ( !shown ) return;
                  setActive( prev => ( event.key === 'ArrowDown'
                    ? ( prev + 1 ) % shown
                    : ( prev - 1 + shown ) % shown ) );
                } else if ( event.key === 'Enter' ) {
                  event.preventDefault();
                  const pick = hits[ Math.min( active, hits.length - 1 ) ];
                  if ( pick ) { closePanel( true ); void applyLanguage( pick.code ); }
                } else if ( event.key === 'Escape' ) {
                  event.preventDefault();
                  if ( query ) { setQuery( '' ); setActive( 0 ); }
                  else closePanel( true );
                }
                // Normal Tab navigation is preserved; leaving the dock closes it on blur.
              } }
            />
            <PublicSearchAccessories query={ query } inline onClear={ () => { setQuery( '' ); setActive( 0 ); } } onTranscript={ value => { setQuery( value.slice( 0, 120 ) ); setActive( 0 ); } } />
          </div>

          <div className="wc-sr" role="status" aria-live="polite" aria-atomic="true">{ catalogueState === 'unavailable' ? 'Languages unavailable. Close and reopen to retry.' : langs.length < 2 ? 'Loading languages' : `${hits.length} ${hits.length === 1 ? 'language' : 'languages'} found` }</div>
          <div className="wc-rows" id="wc-lang-list" role="listbox" aria-label="Languages" ref={ listRef }>
            { hits.slice( 0, MAX_ROWS ).map( ( lang, index ) => (
              <Button data-wcs="components-supportwidget" variant="bare"
                key={ lang.code }
                id={ `wc-lang-${lang.code}` }
                role="option" data-public-picker-option=""
                aria-selected={ lang.code === current }
                className={ `wc-row ${lang.code === current ? 'is-on' : ''} ${index === Math.min( active, hits.length - 1 ) ? 'is-active' : ''}`.trim() }
                tabIndex={ -1 }
                // Preserve combobox focus on pointer-down, but activate on click so
                // touch taps and assistive-technology synthesized clicks work, too.
                // A scroll gesture must never start a translation on pointer-down.
                onMouseDown={ event => event.preventDefault() }
                onClick={ event => { closePanel( event.detail === 0 ); void applyLanguage( lang.code ); } }
                onMouseEnter={ () => setActive( index ) }
              >
                {/* ONE WORD PER ROW, IN ENGLISH, FOR ALL 71.
                    This rendered the native script where we had it - தமிழ், हिन्दी, বাংলা for
                    eleven languages - and the English name for the other sixty. Changed on
                    instruction to one uniform list.
                    The native names are NOT deleted, only unrendered: searchLanguages still
                    matches them, so a reader on an Indic keyboard typing தம still finds Tamil.
                    Dropping the data as well would have removed that route in with no
                    visible saving. */}
                <span className="wc-row-name">{ lang.name }</span>
                <span className="wc-row-code">{ lang.code.toUpperCase() }</span><PublicResultCheck selected={ lang.code === current } />
              </Button>
            ) ) }
            { !hits.length && <p className="wc-empty">{ catalogueState === 'unavailable' ? 'Languages unavailable. Close and reopen to retry.' : langs.length < 2 ? 'Loading languages…' : 'No language matches that.' }</p> }
          </div>

          {/* Only reachable on a one-letter or empty query: two letters never return more
              than five. Worth keeping for exactly that reason - the panel should say how
              much it is not showing rather than imply the list is complete. */}
          { hits.length > MAX_ROWS && (
            <p className="wc-more">{ hits.length - MAX_ROWS } more — keep typing</p>
          ) }
        </div>
      ) }

      <div className="wc-sr" role="status" aria-live="polite">{ status }</div>
    </div>
  );
};

export default SupportWidget;
