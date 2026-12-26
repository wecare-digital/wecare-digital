/** Shared local, bounded, multilingual public website text search. */
export const normalizeNavigationText = ( value: string ): string =>
  value.normalize( 'NFKC' ).toLocaleLowerCase().replace( /[^\p{L}\p{N}\p{M}]+/gu, ' ' ).trim();
const words = ( value: string ) => normalizeNavigationText( value ).split( ' ' ).filter( Boolean );
// Ignore conversational scaffolding in longer queries, but never discard an entire query or an identifier.
const QUERY_FILLERS = new Set( ['how','what','where','when','which','who','why','can','could','would','should','do','does','did','is','are','was','were','the','a','an','i','we','you','my','our','your','me','us','to','for','of','in','on','with','please','tell','show','find','get','about'] );
function closeWord ( a: string, b: string ): boolean {
  if ( !/^[a-z]{4,32}$/.test( a ) || !/^[a-z]{3,32}$/.test( b ) ) return false;
  const limit = a.length >= 7 ? 2 : 1;
  if ( Math.abs( a.length - b.length ) > limit ) return false;
  const d = Array.from( { length: a.length + 1 }, () => Array<number>( b.length + 1 ).fill( 0 ) );
  for ( let i = 0; i <= a.length; i++ ) d[i][0] = i;
  for ( let j = 0; j <= b.length; j++ ) d[0][j] = j;
  for ( let i = 1; i <= a.length; i++ ) for ( let j = 1; j <= b.length; j++ ) {
    d[i][j] = Math.min( d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + ( a[i - 1] === b[j - 1] ? 0 : 1 ) );
    if ( i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ) d[i][j] = Math.min( d[i][j], d[i - 2][j - 2] + 1 );
  }
  return d[a.length][b.length] <= limit;
}
function queryTokens ( query: string ): string[] {
  const tokens = words( query.slice( 0, 120 ) );
  const meaningful = tokens.length > 1 ? tokens.filter( word => !QUERY_FILLERS.has( word ) ) : tokens;
  return Array.from( new Set( meaningful.length ? meaningful : tokens ) ).slice( 0, 12 );
}
export function rankNavigation<T extends { label: string; searchText: string }> (
  entries: readonly T[], query: string, localized: ( entry: T ) => string = () => '',
): T[] {
  const term = normalizeNavigationText( query.slice( 0, 120 ) );
  if ( !term ) return [];
  const tokens = queryTokens( term );
  const focusTerm = tokens.join( ' ' );
  const records = entries.map( ( entry, index ) => {
    const label = normalizeNavigationText( entry.label );
    const text = normalizeNavigationText( label + ' ' + entry.searchText + ' ' + localized( entry ) );
    return { entry, index, label, text, title: words( label ), candidates: Array.from( new Set( words( text ) ) ) };
  } );
  const cache = new Map<string, boolean>();
  const near = ( token: string, word: string ) => {
    if ( !/^[a-z]{4,32}$/.test( token ) || !/^[a-z]{3,32}$/.test( word ) ) return false;
    const key = token + ':' + word;
    const cached = cache.get( key );
    if ( cached !== undefined ) return cached;
    const match = closeWord( token, word );
    if ( cache.size < 20000 ) cache.set( key, match );
    return match;
  };
  const score = ( record: typeof records[number], allowTypo: boolean ) => {
    const { label, text, title, candidates } = record;
    const phrase = ' ' + focusTerm + ' ';
    let value = label === term ? 1200 : label === focusTerm ? 1000 : label.startsWith( focusTerm ) ? 650 : ( ' ' + label + ' ' ).includes( phrase ) ? 500 : ( ' ' + text + ' ' ).includes( phrase ) ? 180 : 0;
    let typos = 0;
    for ( const token of tokens ) {
      if ( title.includes( token ) ) value += 100;
      else if ( title.some( word => word.startsWith( token ) ) ) value += 70;
      else if ( candidates.includes( token ) ) value += 45;
      else if ( token.length >= 2 && candidates.some( word => word.startsWith( token ) ) ) value += 20;
      else if ( allowTypo && typos === 0 && ( title.some( word => near( token, word ) ) || ( token.length >= 5 && candidates.some( word => near( token, word ) ) ) ) ) { typos++; value += 5; }
      else return null;
    }
    return value;
  };
  const collect = ( allowTypo: boolean ) => records.flatMap( record => {
    const value = score( record, allowTypo );
    return value === null ? [] : [{ entry: record.entry, index: record.index, score: value }];
  } );
  const strong = collect( false );
  const hits = strong.length ? strong : collect( true );
  return hits.sort( ( a, b ) => b.score - a.score || a.index - b.index ).map( hit => hit.entry );
}
/** Local picker discovery: exact code first, preserve substring matches, then bounded typo/prefix ranking. */
export function rankPickerOptions<T> ( entries: readonly T[], query: string, label: ( entry: T ) => string, fields: ( entry: T ) => readonly string[], identifier: ( entry: T ) => string = () => '' ): T[] {
  const raw = query.normalize( 'NFKC' ).trim().toLocaleLowerCase().slice( 0, 120 );
  if ( !raw ) return [...entries];
  const tokens = raw.split( /\s+/ ).filter( Boolean );
  const rows = entries.map( entry => ( { entry, label: label( entry ), searchText: [ label( entry ), identifier( entry ), ...fields( entry ) ].join( ' ' ) } ) );
  const literal = rows.filter( row => tokens.every( token => row.searchText.normalize( 'NFKC' ).toLocaleLowerCase().includes( token ) ) );
  const ranked = rankNavigation( literal.length ? literal : rows, raw );
  const hits = literal.length ? [...ranked, ...literal.filter( row => !ranked.includes( row ) )] : ranked;
  const exact = hits.filter( row => identifier( row.entry ).normalize( 'NFKC' ).toLocaleLowerCase() === raw );
  return [...exact, ...hits.filter( row => !exact.includes( row ) )].map( row => row.entry );
}
/** Resolve only explicit, known navigation intentions; no invented pages or broad cross-domain substitutions. */
export function navigationIntentLabel ( query: string ): string | undefined {
  const text = normalizeNavigationText( query.slice( 0, 120 ) ).replace( /\btoday s\b/g, 'today' );
  const compact = text.split( ' ' ).filter( word => !QUERY_FILLERS.has( word ) ).join( ' ' );
  if ( /^(?:track|check|view|see) (?:order|orders)(?: status|history)?$/.test( compact ) || /^order status$/.test( compact ) ) return 'Orders';
  if ( /^(?:track|check) (?:parcel|package|shipment|shipments)(?: status)?$/.test( compact ) ) return 'Track';
  if ( /^(?:apply|application) (?:travel )?visa$/.test( compact ) ) return 'Visa';
  if ( /^(?:make|create|generate) (?:invoice|bill)$/.test( compact ) ) return 'Khata';
  if ( /^(?:money back|refund status)$/.test( compact ) ) return 'Terms';
  if ( /^(?:today|current) weather$/.test( compact ) || /^weather (?:today|forecast)$/.test( compact ) ) return 'Nano Climate';
  return undefined;
}
export function rankMenuNavigation<T extends { label: string; searchText: string }> (
  entries: readonly T[], query: string, localized: ( entry: T ) => string = () => '',
): T[] {
  const intent = navigationIntentLabel( query );
  if ( intent ) return entries.filter( entry => entry.label === intent );
  return rankNavigation( entries, query, localized );
}
export function groupNavigationResults<T extends { label: string; group: string }> ( results: readonly T[], query: string ): { key: string; heading: string; items: T[] }[] {
  const groups = new Map<string, { key: string; heading: string; items: T[] }>();
  const exact = normalizeNavigationText( navigationIntentLabel( query ) || query );
  const best = results[0] && normalizeNavigationText( results[0].label ) === exact ? results[0] : undefined;
  if ( best ) groups.set( 'best', { key: 'best', heading: 'Best match', items: [best] } );
  for ( const result of results ) {
    if ( result === best ) continue;
    const key = 'group:' + result.group;
    const group = groups.get( key );
    if ( group ) group.items.push( result );
    else groups.set( key, { key, heading: result.group, items: [result] } );
  }
  return [...groups.values()];
}
/** Match whole visible words or their prefixes, preserving source text and Unicode. */
export function searchHighlightParts ( text: string, query: string ): { text: string; match: boolean }[] {
  const tokens = queryTokens( query );
  const pieces = text.split( /([\p{L}\p{N}\p{M}]+)/gu ).filter( Boolean );
  return pieces.map( piece => {
    const word = normalizeNavigationText( piece );
    return { text: piece, match: !!word && tokens.some( token => word === token || ( token.length >= 2 && word.startsWith( token ) ) ) };
  } );
}
/** Curated topical synonyms and Hindi/Bengali terms. Expand only documents
 * that already contain the corresponding English topic, never invent content.
 * This is local text discovery, not an AI answer generator or translation API. */
const CONTENT_TOPICS: readonly { triggers: readonly string[]; aliases: string }[] = [
  { triggers: ['refund', 'refunds', 'reimbursement'], aliases: 'refund refunds money back reimbursement repay refund status धन वापसी रिफंड টাকা ফেরত রিফান্ড' },
  { triggers: ['privacy', 'personal data', 'personal information'], aliases: 'privacy personal data गोपनीयता निजी जानकारी গোপনীয়তা ব্যক্তিগত তথ্য' },
  { triggers: ['payment', 'payments', 'billing'], aliases: 'payment billing भुगतान पेमेंट পেমেন্ট অর্থপ্রদান' },
  { triggers: ['invoice', 'invoices', 'invoicing'], aliases: 'invoice bill billing चालान इनवॉइस बिल ইনভয়েস চালান বিল' },
  { triggers: ['cancellation', 'cancel', 'cancellations'], aliases: 'cancellation cancel रद्द निरस्तीकरण বাতিল' },
  { triggers: ['delivery', 'shipping', 'shipment', 'shipments'], aliases: 'delivery shipping shipment डिलीवरी शिपमेंट पार्सल ডেলিভারি শিপমেন্ট পার্সেল' },
  { triggers: ['consent', 'permission', 'permissions'], aliases: 'consent permission सहमति अनुमति সম্মতি অনুমতি' },
  { triggers: ['deletion', 'delete', 'erasure'], aliases: 'delete deletion erasure remove removal erase हटाना मिटाना মুছে ফেলা' },
  { triggers: ['grievance', 'complaint', 'complaints', 'grievances'], aliases: 'complaint grievance dispute escalation शिकायत शिकायतकर्ता অভিযোগ' },
  { triggers: ['return', 'returns', 'replacement', 'replacements'], aliases: 'return returns replacement exchange defective damaged faulty वापस बदलना ফেরত বদল' },
  { triggers: ['retention', 'retain', 'retained'], aliases: 'retention retain stored storage keep how long संग्रह সংরক্ষণ' },
  { triggers: ['account', 'accounts'], aliases: 'account खाता अकाउंट অ্যাকাউন্ট হিসাব' },
  { triggers: ['cookies', 'cookie'], aliases: 'cookie cookies कुकी কুকি' },
  { triggers: ['liability', 'responsibility'], aliases: 'liability responsibility दायित्व जिम्मेदारी দায় দায়িত্ব' },
  { triggers: ['visa', 'visas'], aliases: 'visa वीज़ा वीजा ভিসা' },
  { triggers: ['travel', 'trip', 'journey'], aliases: 'travel trip journey यात्रा सफर ভ্রমণ যাত্রা' },
  { triggers: ['weather', 'climate', 'air quality'], aliases: 'weather climate air quality मौसम जलवायु আবহাওয়া জলবায়ু' },
  { triggers: ['astrology', 'panchang', 'panchanga'], aliases: 'astrology panchang पंचांग ज्योतिष পঞ্জিকা জ্যোতিষ' },
  { triggers: ['career', 'resume', 'cv'], aliases: 'career resume cv रिज्यूमे करियर জীবনবৃত্তান্ত সিভি' },
  { triggers: ['documents', 'document', 'paperwork'], aliases: 'documents paperwork दस्तावेज़ कागजात নথি কাগজপত্র' },
  { triggers: ['contact', 'support', 'help'], aliases: 'contact support help संपर्क सहायता যোগাযোগ সহায়তা' },
  { triggers: ['decision', 'decisions', 'choice', 'choices'], aliases: 'decision choice deciding choices निर्णय फैसला निर्णय लेना সিদ্ধান্ত পছন্দ' },
  { triggers: ['commitment', 'commitments', 'promise', 'promises'], aliases: 'commitment commitments promise promises वादा प्रतिबद्धता প্রতিশ্রুতি অঙ্গীকার' },
  { triggers: ['integrity', 'honesty'], aliases: 'integrity honesty ईमानदारी सत्यनिष्ठा সততা' },
  { triggers: ['communication', 'conversation', 'conversations'], aliases: 'communication conversation संवाद बातचीत যোগাযোগ কথোপকথন' },
  { triggers: ['leadership', 'leader', 'leaders'], aliases: 'leadership leader नेतृत्व নেতা নেতৃত্ব প্রদান' },
  { triggers: ['gastronomy', 'cooking', 'cuisine', 'recipe', 'recipes'], aliases: 'gastronomy cooking cuisine recipe पाक कला व्यंजन खाना पकाना রান্না রেসিপি' },
];
export function contentSearchText ( fields: readonly string[] ): string {
  const text = normalizeNavigationText( fields.join( ' ' ) );
  const padded = ' ' + text + ' ';
  const aliases = CONTENT_TOPICS.filter( topic => topic.triggers.some( trigger => padded.includes( ' ' + trigger + ' ' ) ) ).map( topic => topic.aliases );
  return [ text, ...aliases ].join( ' ' );
}
export function rankPublicContent<T> (
  entries: readonly T[], query: string, label: ( entry: T ) => string, fields: ( entry: T ) => readonly string[],
): T[] {
  if ( !query.trim() ) return [...entries];
  return rankNavigation( entries.map( entry => ( {
    entry, label: label( entry ), searchText: contentSearchText( [ label( entry ), ...fields( entry ) ] ),
  } ) ), query ).map( item => item.entry );
}
export function rankBlogContent<T extends { title: string; excerpt?: string | null; category?: string | null; tags?: readonly string[] | null }> (
  entries: readonly T[], query: string,
): T[] {
  return rankPublicContent( entries, query, post => post.title, post => [ post.excerpt || '', post.category || '', ...( post.tags || [] ) ] );
}
export const NAV_DISCOVERY: Readonly<Record<string, readonly [string, string]>> = {
  Home: [ 'WECARE.DIGITAL home', 'होम मुख्य पृष्ठ হোম প্রধান পাতা' ],
  Shop: [ 'Browse products and services', 'दुकान खरीदारी দোকান কেনাকাটা' ],
  'Hilos': [ 'Customer messaging across channels', 'संदेश मैसेजिंग মেসেজ বার্তা' ],
  'Nano Climate': [ 'Weather and air quality', 'मौसम हवा वायु प्रदूषण আবহাওয়া বায়ু দূষণ' ],
  'MatterCount': [ 'Environmental records', 'पर्यावरण लेखा পরিবেশ হিসাব' ],
  Visa: [ 'Visa guidance and travel documents', 'वीज़ा वीजा ভিসা' ],
  Trip: [ 'Travel planning and journeys', 'यात्रा सफर घूमना ভ্রমণ যাত্রা' ],
  Activities: [ 'Tours and experiences', 'गतिविधियाँ भ्रमण কার্যকলাপ ট্যুর' ],
  Rail: [ 'Railway travel', 'रेल ट्रेन रेलवे রেল ট্রেন' ],
  Cruise: [ 'Cruise journeys', 'क्रूज़ जहाज़ क्रूज ক্রুজ জাহাজ' ],
  'Arogya Yatra': [ 'Medical travel coordination', 'चिकित्सा यात्रा চিকিৎসা ভ্রমণ' ],
  'Expo Week': [ 'Exhibitions and events', 'प्रदर्शनी মেলা প্রদর্শনী' ],
  Drafting: [ 'Document drafting', 'दस्तावेज़ मसौदा দলিল খসড়া' ],
  Registration: [ 'Document registration guidance', 'पंजीकरण रजिस्ट्रेशन নিবন্ধন রেজিস্ট্রেশন' ],
  'Case Status': [ 'Check a CNR', 'मामले की स्थिति মামলার অবস্থা' ],
  Sections: [ 'Compare provisions', 'धारा ধারা' ],
  'Legal Dictionary': [ 'Legal terms', 'कानूनी शब्दकोश আইনি অভিধান' ],
  'Guided Resolution': [ 'Guidance on resolving a matter', 'समाधान सहायता সমাধান' ],
  'Case Submission': [ 'Prepare a case submission', 'मामला दाखिल মামলা জমা' ],
  Paperwork: [ 'Organise paperwork', 'कागजात कागज़ात কাগজপত্র' ],
  Vidhi: [ 'Puja guidance and ritual steps', 'पूजा विधि पूजा पद्धति পূজা পুজো বিধি' ],
  Samagri: [ 'DIY puja kits and essentials', 'पूजा सामग्री पूजा सामान পূজার সামগ্রী পুজোর উপকরণ' ],
  Panchang: [ 'Astrology, Vastu and ritual calendar guidance', 'पंचांग ज्योतिष वास्तु तिथि পঞ্জিকা পঞ্চাঙ্গ জ্যোতিষ বাস্তু তিথি' ],
  Anew: [ 'Start a conversation', 'नई शुरुआत बातचीत নতুন শুরু কথা' ],
  Kaushal: [ 'Skills and learning', 'कौशल सीखना দক্ষতা শিক্ষা' ],
  Prastuti: [ 'CV, professional profile and pitch deck', 'रिज्यूमे बायोडाटा सीवी জীবনবৃত্তান্ত সিভি' ],
  Parichay: [ 'Planned digital bio and profile tool', 'परिचय बायो प्रोफाइल পরিচয় বায়ো প্রোফাইল' ],
  Khata: [ 'Planned invoice creation tool', 'खाता बिल चालान इनवॉइस হিসাব বিল চালান ইনভয়েস' ],
  Orders: [ 'View your order history', 'ऑर्डर आदेश অর্ডার' ],
  'Submit Request': [ 'Raise an order-related request', 'अनुरोध आवेदन অনুরোধ আবেদন' ],
  'Request Amendment': [ 'Change a request', 'संशोधन बदलाव সংশোধন পরিবর্তন' ],
  'Drop Docs': [ 'Upload documents', 'दस्तावेज अपलोड নথি আপলোড' ],
  Vault: [ 'Secure file access', 'सुरक्षित फाइल সুরক্ষিত ফাইল' ],
  Track: [ 'Track a shipment', 'ट्रैक पार्सल ट्रैकिंग ট্র্যাক পার্সেল' ],
  'Pickup Request': [ 'Request collection or pickup', 'पिकअप संग्रह পিকআপ সংগ্রহ' ],
  'Leave Review': [ 'Share feedback', 'समीक्षा प्रतिक्रिया পর্যালোচনা মতামত' ],
  Referral: [ 'Refer and earn', 'रेफरल রেফারেল' ],
  Merchandise: [ 'Partner merchandise', 'सामान পণ্য' ],
  Kiosk: [ 'Partner kiosk', 'कियोस्क কিয়স্ক' ],
  Android: [ 'Android apps on Google Play', 'ऐप एंड्रॉइड অ্যাপ অ্যান্ড্রয়েড' ],
  iOS: [ '', 'आईओएस ऐप আইওএস অ্যাপ' ],
  ChatGPT: [ 'Open ChatGPT', 'एआई এআই' ],
  Claude: [ 'Open Claude', 'एआई এআই' ],
  Gemini: [ 'Open Gemini', 'एआई এআই' ],
  'Bharat Studio': [ 'Branding, custom software, AI automation and cloud integrations', 'ब्रांडिंग सॉफ्टवेयर স্বয়ংক্রিয় সফটওয়্যার' ],
  'Bharat Search': [ 'Public information and government services', 'भारत खोज ভারত অনুসন্ধান' ],
  'Jan Suvidha': [ 'UMANG citizen services government documents', 'जन सुविधा জনসুবিধা' ],
  Yojana: [ 'Government schemes benefits', 'योजना প্রকল্প' ],
  Indices: [ 'NSE BSE equity stock market IPO', 'शेयर बाजार শেয়ার বাজার' ],
  WhatsApp: [ 'Chat with us on WhatsApp', 'व्हाट्सऐप सहायता হোয়াটসঅ্যাপ সহায়তা' ],
  'Contact us': [ 'Contact and support', 'संपर्क सहायता যোগাযোগ সহায়তা' ],
  Terms: [ 'Terms of service refund cancellation returns consumer rights liability store credit', 'नियम शर्तें শর্তাবলী' ],
  Privacy: [ 'Privacy policy personal data consent deletion retention grievance', 'गोपनीयता निजता গোপনীয়তা' ],
};
