export interface PublicPolicyCopy {
  shipping: string;
  returns: string;
  refunds: string;
  disclaimer: string;
}

/**
 * Routes that already render PolicyDetails inside their own product transaction block.
 * The shared public tail must not add a second copy on those pages.
 */
export const EMBEDDED_POLICY_ROUTES = new Set<string>( [
  '/relay-os',
  '/elsewhere/arogya-yatra',
  '/elsewhere/visa',
  '/elsewhere/trip',
  '/expo-week',
  '/dastavez/drafting',
  '/dastavez/registration',
  '/dastavez/legal-reference',
  '/aastha/vidhi',
  '/aastha/samagri',
  '/anew',
  '/hunar/kaushal',
  '/hunar/prastuti',
  '/orders',
] );

/** Orders renders its disclosure beneath the history inside the page. Keep the
 * same four canonical policy statements without a second global tail. */
export const ORDERS_POLICY_DETAILS: PublicPolicyCopy = {
  shipping: 'Delivery, collection or service fulfilment follows your confirmed order, booking or request.',
  returns: 'Request a return or replacement under the conditions disclosed for your purchase. Statutory remedies remain available for faulty, misdescribed or deficient goods and services.',
  refunds: 'Eligible voluntary cancellations and discretionary adjustments may be resolved through WECARE.DIGITAL store credit valid for 30 calendar days. Monetary refunds are provided where required by law.',
  disclaimer: 'Keep your order reference for enquiries. If an order, payment or delivery status appears incorrect, contact customer care.',
};

/**
 * Public policy copy stays on the Grahak pattern: four short, specific concepts.
 * The page itself already explains the product or journey, so Policy Details does not
 * repeat page context or append a generic legal footer.
 */
const MATTERCOUNT_TOOL_POLICY: Omit<PublicPolicyCopy, 'disclaimer'> = {
  shipping: 'Local calculations are performed in your browser. Save a copy of your results if you want to keep them.',
  returns: 'There is no purchased item to return. Check your inputs and regenerate the output if needed.',
  refunds: 'Any applicable charges are disclosed before you authorise a purchase. Refund and cancellation conditions for purchased services remain governed by their disclosed terms and applicable law.',
};

/** Public source discovery; no external-service transactions or private record lookups. */
const BHARAT_SEARCH_POLICY: PublicPolicyCopy = {
  shipping: 'Public information and published results are supplied digitally. No external service transaction is offered here.',
  returns: 'Report suspected published data errors to WECARE.DIGITAL. Remedies for purchased services remain available under applicable law.',
  refunds: 'Any applicable charges are disclosed before you authorise a purchase. Purchased services remain subject to their disclosed terms and applicable refund rights.',
  disclaimer: 'Bharat Search is an independent WECARE.DIGITAL information platform, not a government portal. Data integration is pending. Only authorized public data may be published; no personal identifiers, eligibility decisions or investment recommendations are provided.',
};

const PAGE_POLICY: Readonly<Record<string, PublicPolicyCopy>> = {
  '/bharat-search/indices': BHARAT_SEARCH_POLICY,
  '/bharat-search/economy': BHARAT_SEARCH_POLICY,
  '/bharat-search/jan-suvidha': BHARAT_SEARCH_POLICY,
  '/bharat-search/registry': BHARAT_SEARCH_POLICY,
  '/bharat-search/yojana': BHARAT_SEARCH_POLICY,
  '/bharat-search/ip': BHARAT_SEARCH_POLICY,
  '/bharat-search/geography': BHARAT_SEARCH_POLICY,
  '/bharat-search/statistics': BHARAT_SEARCH_POLICY,
  '/get-kosh': {
    shipping: 'Prepaid card services are not yet available. Any future fulfilment arrangements will be disclosed before purchase.',
    returns: 'If a service is offered, its disclosed return and replacement conditions and applicable consumer remedies will apply.',
    refunds: 'When the service becomes available, its scope and applicable charges will be disclosed before you authorise a purchase. If a paid service is launched, its disclosed cancellation conditions and applicable refund rights will apply.',
    disclaimer: 'Card issuance, activation and payment services are not currently available through GetKosh.',
  },
  '/udyam-bids': {
    shipping: 'Tender discovery and tracking services are not yet available. Any future service delivery arrangements will be disclosed before purchase.',
    returns: 'If a service is offered, its disclosed return or correction conditions and applicable consumer remedies will apply.',
    refunds: 'When the service becomes available, its scope and applicable charges will be disclosed before you authorise a purchase. If a paid service is launched, its disclosed cancellation conditions and applicable refund rights will apply.',
    disclaimer: 'Tender discovery and tracking are not currently available through UdyamBids. Tender outcomes are not guaranteed.',
  },
  '/niji-setu/parichay': {
    shipping: 'Any profile service, when available, will be supplied digitally under the terms disclosed before purchase.',
    returns: 'Digital profile deliverables may have change-of-mind return restrictions; remedies for deficient services remain available under applicable law.',
    refunds: 'When the service becomes available, its scope and applicable charges will be disclosed before you authorise a purchase. If a paid profile service is launched, its disclosed cancellation conditions and applicable refund rights will apply.',
    disclaimer: 'Parichay digital profile services are not currently available. Share personal information only with intended recipients.',
  },
  '/niji-setu/khata': {
    shipping: 'Any invoice creation service, when available, will be supplied digitally under the terms disclosed before purchase.',
    returns: 'Digital invoice services may have change-of-mind return restrictions; remedies for deficient services remain available under applicable law.',
    refunds: 'When the service becomes available, its scope and applicable charges will be disclosed before you authorise a purchase. If a paid invoice service is launched, its disclosed cancellation conditions and applicable refund rights will apply.',
    disclaimer: 'Khata invoice creation services are not currently available. Invoice tools do not provide tax or accounting advice. Verify invoice details and applicable tax requirements.',
  },
  '/atmos/mattercount': {
    ...MATTERCOUNT_TOOL_POLICY,
    disclaimer: 'MatterCount runs in your browser. Save your own files to keep them. Blank values stay unknown. Reports are estimates or drafts and do not establish regulatory compliance or independent certification.',
  },
  '/elsewhere/air': {
    shipping: 'Flight planning and any confirmed travel documents follow the agreed arrangements and airline conditions.',
    returns: 'Ticket changes and cancellations depend on the airline fare rules and applicable passenger rights.',
    refunds: 'Any applicable charges are disclosed before you authorise a purchase. Refunds for any separately confirmed booking depend on the disclosed fare terms, recoverable charges and applicable law.',
    disclaimer: 'Air enquiries do not guarantee flights, fares, seats, schedules or booking availability. A separate confirmed service offer is required before purchase.',
  },
  '/elsewhere/rail': {
    shipping: 'Rail planning and any confirmed ticket or booking arrangements follow the relevant operator\'s delivery and travel conditions.',
    returns: 'Ticket changes and cancellations depend on the operator\'s fare rules and applicable passenger rights.',
    refunds: 'Any applicable charges are disclosed before you authorise a purchase. Refunds for any separately confirmed booking depend on the disclosed fare conditions, recoverable charges and applicable law.',
    disclaimer: 'Rail enquiries do not guarantee tickets, fares, seats or schedules. Confirm travel details with the operator before departure.',
  },
  '/elsewhere/cruise': {
    shipping: 'Cruise planning and any confirmed booking documents follow the agreed arrangements and relevant operator conditions.',
    returns: 'Booking changes or cancellations depend on the operator\'s fare conditions and applicable passenger rights.',
    refunds: 'Any applicable charges are disclosed before you authorise a purchase. Refunds for any separately confirmed booking depend on the disclosed cancellation charges and applicable law.',
    disclaimer: 'Cruise itineraries, availability, prices, entry requirements and sailing schedules are subject to operator confirmation.',
  },
  '/vault': {
    shipping: 'Authorised Vault files are supplied digitally, subject to the applicable access conditions.',
    returns: 'If a file is incorrect or incomplete, contact customer care. Change-of-mind restrictions do not affect statutory remedies for deficient services.',
    refunds: 'Any paid Vault service follows its disclosed cancellation conditions. Monetary refunds are provided where required by law.',
    disclaimer: 'File access requires verification. Keep links and verification codes private. Our Privacy Policy explains how long we retain information.',
  },
  '/auth': {
    shipping: 'Delivery and service arrangements apply to your confirmed orders and bookings.',
    returns: 'Purchased items and services follow their disclosed return or replacement conditions and applicable law.',
    refunds: 'Cancellation and refund rights apply to the relevant confirmed transaction; eligible discretionary credits follow our Terms of Service.',
    disclaimer: 'Keep your sign-in credentials and verification codes private. Sign-in does not confirm a purchase or payment.',
  },
  '/contact': {
    shipping: 'Delivery, collection or service fulfilment follows the arrangements confirmed for your request or order.',
    returns: 'Contact customer care about damaged, incorrect or deficient goods or services and any available return or replacement remedy.',
    refunds: 'Contact us to request a cancellation or refund. Eligibility follows the confirmed transaction and applicable law.',
    disclaimer: 'An enquiry is not a confirmed booking or order. Price, scope and timing are confirmed separately. For complaints, email one@wecare.digital.',
  },
  '/atmos/nano-climate': {
    shipping: 'Nano Climate provides air-quality and weather information online. Access and fulfilment follow the conditions of the selected offering.',
    returns: 'Statutory remedies for any purchased deficient service remain available.',
    refunds: 'Any applicable charges are disclosed before you authorise a purchase. Purchased services follow their disclosed cancellation conditions and applicable refund rights.',
    disclaimer: 'Air-quality and weather data may be delayed, estimated or supplied by third parties. Refer to official advisories for safety-critical decisions.',
  },
  '/elsewhere/activities': {
    shipping: 'Activity planning is supplied digitally. Tickets, bookings and other items follow their confirmed delivery arrangements.',
    returns: 'Changes or cancellations to third-party activities follow the disclosed operator terms and applicable passenger or consumer rights.',
    refunds: 'Refund eligibility depends on work performed, recoverable provider charges, disclosed conditions and applicable law.',
    disclaimer: 'Activity availability, local rules, weather, prices and safety conditions are subject to operator confirmation.',
  },
  '/aastha/panchang': {
    shipping: 'Panchang and traditional guidance are supplied digitally unless physical delivery is separately agreed.',
    returns: 'Change-of-mind returns may be limited after personalised guidance is prepared. Statutory remedies for deficient services remain available.',
    refunds: 'Cancellation and adjustment eligibility depends on preparation already performed and disclosed terms. Monetary refunds are provided where required by law.',
    disclaimer: 'Panchang, astrology and Vastu are traditional interpretive practices, not guaranteed predictions or medical, legal, financial or other regulated advice.',
  },
  '/privacy': {
    shipping: 'We share delivery details, including your name, address and phone number, with couriers, sellers and fulfilment partners as needed to complete delivery.',
    returns: 'We use relevant order and contact information to handle return and replacement requests and share information with the relevant providers as needed.',
    refunds: 'Payment providers may receive information needed to process refunds or resolve payment disputes. Transaction records may be retained for accounting, tax, fraud prevention and legal obligations.',
    disclaimer: 'Other providers may handle your data under their own privacy policies. Voice search may use your browser’s speech service; you can type instead or manage microphone access. To access, correct or delete your data, withdraw consent or raise a privacy concern, email one@wecare.digital. Your statutory rights remain unaffected.',
  },
  '/terms': {
    shipping: 'Delivery availability, charges and timelines depend on the product or service, destination and provider. Estimated dates do not affect your statutory rights for late or failed delivery.',
    returns: 'Eligibility depends on the product or service, reason for the request, fulfilment progress and disclosed conditions. Statutory remedies for defective or misdescribed goods, deficient services or late deliveries remain available in accordance with law.',
    refunds: 'Eligible voluntary cancellations and discretionary adjustments may be resolved through WECARE.DIGITAL store credit valid for 30 calendar days, subject to applicable law. Monetary refunds are provided where required by law.',
    disclaimer: 'Availability and service-specific terms apply. Search results do not replace our Terms of Service or Privacy Policy, and general information is not personalised professional advice. Your statutory consumer rights and remedies remain unaffected.',
  },
  '/shop': {
    shipping: 'Delivery or digital fulfilment depends on the selected product, confirmed destination and disclosed delivery charges or service arrangements.',
    returns: 'Return and replacement eligibility depends on the item, its condition, customisation and disclosed terms. Statutory remedies for defective, misdescribed or late goods and deficient services remain available.',
    refunds: 'Eligible voluntary cancellations and discretionary adjustments may be resolved through WECARE.DIGITAL store credit valid for 30 calendar days. Monetary refunds are provided where required by law.',
    disclaimer: 'Prices, availability and service scope are confirmed before purchase. Independent providers may have separate terms. Your statutory rights remain unaffected.',
  },
  '/checkout': {
    shipping: 'Delivery or service fulfilment follows the confirmed order, payment requirements and disclosed charges or schedule.',
    returns: 'Return and replacement eligibility depends on the purchased product or service and disclosed conditions. Statutory remedies remain available.',
    refunds: 'Eligible voluntary cancellations and discretionary adjustments may be resolved through WECARE.DIGITAL store credit valid for 30 calendar days. Monetary refunds are provided where required by law.',
    disclaimer: 'Review the item subtotal, discounts, service charges, convenience fees, applicable taxes and total before paying. If payment status is unclear, check your order or contact customer care before trying again.',
  },
  '/checkout/status': {
    shipping: 'Delivery or service arrangements follow your confirmed order and its applicable payment conditions.',
    returns: 'Return and replacement requests are handled against the relevant purchase, subject to its disclosed conditions and applicable law.',
    refunds: 'Cancellation and refund eligibility follows the confirmed transaction. Contact customer care for help with a delayed or disputed payment.',
    disclaimer: 'If payment status is unclear, check your order reference or contact customer care before paying again.',
  },
  '/checkout/success': {
    shipping: 'Your confirmed order sets out the applicable delivery or service arrangements.',
    returns: 'Return and replacement eligibility depends on the purchased item or service and disclosed conditions. Statutory remedies remain available.',
    refunds: 'Eligible voluntary cancellations and discretionary adjustments may be resolved through WECARE.DIGITAL store credit valid for 30 calendar days. Monetary refunds are provided where required by law.',
    disclaimer: 'Keep your order and payment reference for enquiries. Contact customer care if the confirmation differs from your purchase.',
  },
};

const BLOG_INDEX_POLICY: PublicPolicyCopy = {
  shipping: 'Articles are available online. Any separately purchased products or services follow their confirmed delivery terms.',
  returns: 'Return and replacement eligibility for a related purchase follows its disclosed conditions and applicable law.',
  refunds: 'Access conditions depend on the selected publication or offering. Any applicable charges are disclosed before you authorise a purchase. Optional contributions use the fixed total shown before payment and are generally non-refundable; erroneous, duplicate, unauthorised or fraudulent payments may be reviewed for reversal.',
  disclaimer: 'Articles provide general information, not personalised professional advice. Check current information with authoritative sources.',
};

const BLOG_POST_POLICY: PublicPolicyCopy = {
  shipping: 'Articles are published digitally; any separate purchase or service follows its confirmed delivery arrangements.',
  returns: 'Return and replacement rights apply to separately purchased goods or services under their disclosed terms and applicable law.',
  refunds: 'Optional contributions use the fixed total shown before payment and do not purchase goods or services. They are generally non-refundable; contact us about erroneous, duplicate, unauthorised or fraudulent payments.',
  disclaimer: 'Published information may become outdated. Verify material facts with authoritative sources and seek qualified advice where necessary. Contributions do not confer editorial influence or a financial return.',
};

const SHOP_PAGE_POLICY: PublicPolicyCopy = {
  shipping: 'Delivery or digital fulfilment depends on the selected product, confirmed destination and disclosed delivery charges or service arrangements.',
  returns: 'Return and replacement eligibility depends on the item, its condition, customisation and disclosed terms. Statutory remedies for defective, misdescribed or late goods and deficient services remain available.',
  refunds: 'Eligible voluntary cancellations and discretionary adjustments may be resolved through WECARE.DIGITAL store credit valid for 30 calendar days. Monetary refunds are provided where required by law.',
  disclaimer: 'Prices, availability and service scope are confirmed before purchase. Independent providers may have separate terms. Your statutory rights remain unaffected.',
};

export function publicPolicyDetailsForRoute( pathname: string ): PublicPolicyCopy | null {
  // The compact Home notice uses route-specific rows only. A redirect-only 404 has no content policy.
  if ( pathname === '/' ) return { shipping: '', returns: '', refunds: '', disclaimer: '' };
  if ( pathname === '/404' ) return null;
  if ( pathname === '/shop/[slug]' || EMBEDDED_POLICY_ROUTES.has( pathname ) ) return null;

  if (
    pathname === '/blog'
    || pathname === '/blog/page/[page]'
    || pathname === '/blog/topic/[topic]'
    || pathname === '/blog/topic/[topic]/page/[page]'
  ) return BLOG_INDEX_POLICY;

  if ( pathname === '/post/[slug]' ) return BLOG_POST_POLICY;
  if ( pathname === '/shop/page/[page]' ) return SHOP_PAGE_POLICY;
  if ( pathname === '/orders/request' ) return PAGE_POLICY[ '/checkout' ];

  return PAGE_POLICY[ pathname ] || null;
}
