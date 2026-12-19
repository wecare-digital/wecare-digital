import type { ProductDef } from './products';
import { cycle } from './products';
import { MATTERCOUNT_TOOLS } from './mattercountTools';
import { whatsappKeywordLink } from '../config/whatsappServiceEntries';

interface ProductChildPage {
  path: string;
  parent: string;
  product: ProductDef;
}

/**
 * Product-family children shown in the public menu.
 *
 * These are real public pages under non-clickable family labels. The family names themselves
 * have no route; only these destinations render. Each child uses the shared ProductPage /
 * RotatingHero detail-page contract.
 */
const PRODUCT_CHILDREN: readonly ProductChildPage[] = [
  {
    path: '/atmos/mattercount/',
    parent: 'Atmos',
    product: {
      "slug": "atmos-mattercount",
      "name": "MatterCount",
      "blurb": "Environmental records and sustainability tracking.",
      "title": "MatterCount — environmental records | WECARE.DIGITAL",
      "description": "MatterCount by Atmos — Every resource. Every record. Environmental records and sustainability support as a paid service. The MatterCount tools stay free to use.",
      "frame": "MatterCount",
      "sub": "Every resource. Every record.",
      "sectionHeading": "Environmental records",
      "lead": "MatterCount is part of Atmos. It offers environmental records and sustainability support as a paid service, alongside free tools that stay free to use.",
      "points": [
        {
          "heading": "Environmental information",
          "body": "Tell us what environmental information you need to organise."
        },
        {
          "heading": "Tracking requirements",
          "body": "Share the records and reporting context that matter to you."
        },
        {
          "heading": "Scope before commitment",
          "body": "Contact us before you buy if you want to confirm whether your requirements can be supported."
        }
      ],
      "note": "No carbon accounting, credits, certification or regulated reporting capability is offered or guaranteed on this page.",
      "words": cycle( 'records', 'resources', 'impact', 'progress' ),
      "ctaLabel": "Contact us",
      "ctaHref": "/contact/",
      "detailTools": MATTERCOUNT_TOOLS
    },
  },
  {
    path: '/elsewhere/visa/',
    parent: 'Elsewhere',
    product: {
      slug: 'elsewhere-visa',
      name: 'Visa',
      blurb: 'Visa paperwork, preparation and tracking for a planned trip.',
      title: 'Visa — travel document assistance | WECARE.DIGITAL',
      description: 'Visa assistance from WECARE.DIGITAL — understand the document list, prepare the application and keep track of what is still needed.',
      frame: 'Visa work, kept',
      words: cycle( 'clear', 'ready', 'tracked', 'orderly' ),
      sub: 'Know what is needed, what is still missing and what happens next before an application is submitted.',
      sectionHeading: 'What Visa does',
      lead: 'Visa helps organise the application side of a trip: document requirements, preparation, submission readiness and follow-up in one place.',
      points: [
        { heading: 'A clear document list', body: 'We set out the documents the stated route requires and flag what is missing before the application moves forward.' },
        { heading: 'Prepared before submission', body: 'Forms and supporting material are checked for completeness and consistency so avoidable gaps are found early.' },
        { heading: 'Tracked after hand-off', body: 'You can see what has been submitted, what is pending and whether another document or action has been requested.' },
      ],
      note: 'Visa decisions, entry permission and processing times are controlled by the relevant government, mission or authorised provider. WECARE.DIGITAL can prepare and track an application but cannot guarantee approval or a decision date.',
      ctaLabel: 'Start visa assistance',
      ctaHref: whatsappKeywordLink( 'Elsewhere Visa' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/elsewhere/trip/',
    parent: 'Elsewhere',
    product: {
      slug: 'elsewhere-trip',
      name: 'Trip',
      blurb: 'A trip planned around the people actually taking it.',
      title: 'Trip — travel planning and coordination | WECARE.DIGITAL',
      description: 'Trip planning from WECARE.DIGITAL — itinerary, stays, transfers and practical coordination organised around the journey you actually want to take.',
      frame: 'Plan the',
      words: cycle( 'route', 'stay', 'journey', 'details' ),
      sub: 'One practical itinerary for the trip, the people taking it and the changes that happen along the way.',
      sectionHeading: 'What Trip does',
      lead: 'Trip brings the moving parts of a journey into one plan so flights, stays, transfers and timing are considered together instead of as separate bookings.',
      points: [
        { heading: 'Built around the traveller', body: 'The starting point is who is travelling, why, when and what matters to them — not a pre-built package that has to be forced to fit.' },
        { heading: 'One working itinerary', body: 'Transport, stays, transfers and key timings are kept in one plan so a change in one place can be reflected everywhere else.' },
        { heading: 'A single point of coordination', body: 'Questions and changes stay in one conversation rather than being spread across several suppliers and confirmation threads.' },
      ],
      note: 'Prices, availability, entry rules and supplier conditions can change until a booking is confirmed. WECARE.DIGITAL coordinates the trip but does not control airlines, hotels, transport operators or government entry decisions.',
      ctaLabel: 'Plan a trip',
      ctaHref: whatsappKeywordLink( 'Elsewhere Trip' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/elsewhere/flight/',
    parent: 'Elsewhere',
    product: {
      slug: 'elsewhere-flight',
      name: 'Flight',
      blurb: 'Search live airline fares and book on the airline\'s site. Planning help is a separate paid service.',
      title: 'Flight — live fare search and flight planning | WECARE.DIGITAL',
      description: 'Elsewhere Flight by WECARE.DIGITAL — search live airline fares and book on the airline\'s own site, or use the paid planning service for routes, timings, baggage and traveller requirements. The fee excludes fares and third-party bookings.',
      frame: 'Plan the',
      words: cycle( 'route', 'flight', 'journey', 'details' ),
      sub: 'Live airline fares to compare, and flight planning organised around the traveller, timing and airline conditions.',
      sectionHeading: 'What Flight does',
      lead: 'Flight search shows live fares from airlines and links to the airline\'s own site to book. WECARE.DIGITAL does not sell the ticket. The paid Flight service is planning help: routes, timings, baggage, traveller requirements and airline conditions. Its fee excludes the fare and third-party bookings.',
      points: [
        { heading: 'Built around the traveller', body: 'Start with the route, dates, people travelling and any practical requirements.' },
        { heading: 'Flight options and timings', body: 'Consider flight timings, connections, baggage and fare conditions together before confirming a journey.' },
        { heading: 'One point of coordination', body: 'Keep questions and changes in one conversation. Fares change and are set by airlines, so confirm availability, the fare and airline terms on the airline\'s site before you book.' },
      ],
      note: 'Fares shown are live from airlines, change often and are set by the airlines. Bookings are made on the airline\'s own site, not with WECARE.DIGITAL. The Flight service fee is for planning only and excludes fares and third-party bookings. WECARE.DIGITAL does not guarantee any ticket, fare or seat. Airlines and other independent providers determine availability, conditions and schedules.',
      ctaLabel: 'Contact us',
      ctaHref: '/contact/',
    },
  },
  {
    path: '/elsewhere/activities/',
    parent: 'Elsewhere',
    product: {
      slug: 'elsewhere-activities',
      name: 'Activities',
      blurb: 'Things to do that fit the place, time and people on the trip.',
      title: 'Activities — travel experiences and day planning | WECARE.DIGITAL',
      description: 'Activities by WECARE.DIGITAL — shortlist and coordinate things to do around the location, timing and people already in your trip plan.',
      frame: 'Make room for',
      words: cycle( 'culture', 'nature', 'food', 'time' ),
      sub: 'A practical shortlist of things to do that fits the route instead of competing with it.',
      sectionHeading: 'What Activities does',
      lead: 'Activities helps turn free time in an itinerary into a workable plan, with options chosen around location, timing, pace and who is travelling.',
      points: [
        { heading: 'Shortlists, not endless lists', body: 'Options are narrowed to the places and experiences that make sense for the route, available time and group.' },
        { heading: 'Timed around the rest of the trip', body: 'Travel time, opening hours and the commitments already in the itinerary are considered before an activity is suggested.' },
        { heading: 'Flexible when plans move', body: 'Where an activity can be changed or replaced, the alternatives are kept close enough to the original plan that the day still works.' },
      ],
      note: 'Activities may be operated by independent third parties. Availability, weather, local rules, safety restrictions and operator terms remain outside WECARE.DIGITAL control and should be checked before confirmation.',
      ctaLabel: 'Plan activities',
      ctaHref: whatsappKeywordLink( 'Elsewhere Activities' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/elsewhere/rail/',
    parent: 'Elsewhere',
    product: {
      "slug": "elsewhere-rail",
      "name": "Rail",
      "blurb": "Rail journey planning service. Tickets are excluded.",
      "title": "Rail — rail journey planning service | WECARE.DIGITAL",
      "description": "Rail by Elsewhere — a paid rail journey planning service covering routes and timing. The fee excludes tickets. Availability and booking depend on the provider.",
      "frame": "Explore rail",
      "sub": "Rail journey planning around where and when you want to travel.",
      "sectionHeading": "Plan a rail journey",
      "lead": "Rail is part of Elsewhere. It is a planning service: share your intended journey and we plan it with you. The service fee excludes tickets.",
      "points": [
        {
          "heading": "Route and destination",
          "body": "Identify where you want to begin and end the journey."
        },
        {
          "heading": "Travel dates",
          "body": "Consider preferred dates, traveller needs and connection time."
        },
        {
          "heading": "Confirm before booking",
          "body": "Check the applicable operator timetable, fare, availability and booking terms."
        }
      ],
      "note": "The fee is for rail planning only and excludes tickets. This page does not issue tickets or confirm reservations. Fares, schedules, availability and travel conditions remain with the relevant rail operator.",
      "words": cycle( 'routes', 'stations', 'journeys', 'timings' ),
      "ctaLabel": "Contact us",
      "ctaHref": "/contact/"
    },
  },
  {
    path: '/elsewhere/cruise/',
    parent: 'Elsewhere',
    product: {
      "slug": "elsewhere-cruise",
      "name": "Cruise",
      "blurb": "Cruise planning service. Fares are excluded.",
      "title": "Cruise — cruise planning service | WECARE.DIGITAL",
      "description": "Cruise by Elsewhere — a paid cruise planning service covering itineraries, sailing dates and travel requirements. The fee excludes fares. Availability and booking depend on the provider.",
      "frame": "Explore cruise",
      "sub": "Cruise planning around your destination, dates and preferences.",
      "sectionHeading": "Plan a cruise journey",
      "lead": "Cruise is part of Elsewhere. It is a planning service: share your proposed trip and we plan it with you. The service fee excludes fares.",
      "points": [
        {
          "heading": "Choose the journey",
          "body": "Consider the destination, departure port and itinerary."
        },
        {
          "heading": "Travel requirements",
          "body": "Review traveller details, documentation and preferred sailing dates."
        },
        {
          "heading": "Confirm with the operator",
          "body": "Check availability, fares, inclusion and cancellation conditions before committing."
        }
      ],
      "note": "The fee is for cruise planning only and excludes fares. This page does not issue cruise tickets or confirm reservations. Itineraries, entry requirements and availability are subject to provider and authority decisions.",
      "words": cycle( 'voyages', 'routes', 'ports', 'journeys' ),
      "ctaLabel": "Contact us",
      "ctaHref": "/contact/"
    },
  },
  {
    path: '/dastavez/drafting/',
    parent: 'Dastavez',
    product: {
      slug: 'dastavez-drafting',
      name: 'Drafting',
      blurb: 'Structured business documents prepared from the facts you provide.',
      title: 'Drafting — business document preparation | WECARE.DIGITAL',
      description: 'Drafting by Dastavez — structured business document preparation from the facts and instructions you provide, with a clear review step before use.',
      frame: 'Draft with',
      words: cycle( 'structure', 'clarity', 'context', 'review' ),
      sub: 'Turn the facts and instructions you provide into a document that is organised, readable and ready for your review.',
      sectionHeading: 'What Drafting does',
      lead: 'Drafting turns a stated business need into a structured working document, with the assumptions and missing information made visible rather than guessed.',
      points: [
        { heading: 'Starts from your facts', body: 'Names, dates, commercial terms and the purpose of the document come from you; missing inputs are identified before they are silently filled in.' },
        { heading: 'Uses a clear structure', body: 'The document is arranged so the obligations, dates and practical steps can be read and checked without hunting through the text.' },
        { heading: 'Leaves room for review', body: 'You receive a draft to review before final use, including a clear prompt where professional legal advice may be appropriate.' },
      ],
      note: 'Dastavez provides document preparation and paralegal support, not legal representation or a lawyer\'s opinion. A document with legal consequences should be reviewed by a qualified advocate when the circumstances require legal advice.',
      ctaLabel: 'Start drafting',
      ctaHref: whatsappKeywordLink( 'Dastavez Drafting' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/dastavez/registration/',
    parent: 'Dastavez',
    product: {
      slug: 'dastavez-registration',
      name: 'Registration',
      blurb: 'Registration paperwork and filing steps organised end to end.',
      title: 'Registration — business registration support | WECARE.DIGITAL',
      description: 'Registration by Dastavez — understand the filing path, prepare the required documents and track the registration process in one place.',
      frame: 'Registration without',
      words: cycle( 'queues', 'guesswork', 'gaps', 'drift' ),
      sub: 'Know the filing path, the document list and the current status before the next step is due.',
      sectionHeading: 'What Registration does',
      lead: 'Registration organises the paperwork and filing steps around a stated business registration so requirements, fees and status are visible from the start.',
      points: [
        { heading: 'The filing path first', body: 'The applicable registration route and required information are set out before documents are prepared.' },
        { heading: 'Documents prepared together', body: 'Supporting documents and form inputs are checked as a set so names, addresses, identifiers and dates stay consistent.' },
        { heading: 'Status kept visible', body: 'Submission, authority queries and the next required action are tracked until the process reaches its available outcome.' },
      ],
      note: 'Registrations are decided and processed by the relevant authority. Dastavez can prepare and file documentation where supported, but cannot guarantee acceptance, processing time or an authority decision.',
      ctaLabel: 'Start a registration',
      ctaHref: whatsappKeywordLink( 'Dastavez Registration' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/dastavez/legal-reference/',
    parent: 'Dastavez',
    product: {
      slug: 'dastavez-legal-reference',
      name: 'Legal Reference',
      blurb: 'Find the source material behind a legal or compliance question.',
      title: 'Legal Reference — laws, judgments and source material | WECARE.DIGITAL',
      description: 'Legal Reference by Dastavez — locate relevant laws, rules, judgments and public source material so you can see what a requirement is based on.',
      frame: 'Find the',
      words: cycle( 'law', 'rule', 'source', 'reference' ),
      sub: 'Locate the source material behind a question without turning reference research into legal advice.',
      sectionHeading: 'What Legal Reference does',
      lead: 'Legal Reference helps locate and organise publicly available legal and regulatory source material around a stated question or topic.',
      points: [
        { heading: 'Source-first research', body: 'The result points back to the law, rule, judgment, notification or official material it relies on wherever that source is available.' },
        { heading: 'Relevant passages organised', body: 'Material is grouped around the question so you can see why a source may matter without reading an unrelated document end to end.' },
        { heading: 'Clear boundary on interpretation', body: 'Reference material is separated from legal opinion so research is not presented as personalised advice.' },
      ],
      note: 'Legal Reference is research and source-finding support, not legal advice, representation or an opinion on how a court or authority will decide a matter. Use a qualified advocate for legal advice about your circumstances.',
      ctaLabel: 'Start legal research',
      ctaHref: whatsappKeywordLink( 'Dastavez Legal Reference' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/aastha/panchang/',
    parent: 'Aastha',
    product: {
      slug: 'aastha-panchang',
      name: 'Panchang',
      blurb: 'Astrology, Vastu, Panchang and ritual-calendar guidance.',
      title: 'Panchang — astrology, Vastu & calendar | WECARE.DIGITAL',
      description: 'Panchang by Aastha — Astrology, Vastu, Panchang and ritual-calendar guidance for timing, space and traditional observances.',
      frame: 'Guidance for your',
      words: cycle( 'time', 'space', 'traditions', 'observances' ),
      sub: 'Time, space and tradition: astrology, Vastu, Panchang and ritual-calendar guidance.',
      sectionHeading: 'What Panchang covers',
      lead: 'Panchang brings traditional guidance about personal questions, spaces and auspicious timing into one place. Ask about astrology, Vastu, Panchang or ritual observances, including the calendar tradition and location relevant to you.',
      points: [
        { heading: 'Astrology', body: 'Explore traditional chart and timing interpretations, with their context and uncertainty explained in plain language.' },
        { heading: 'Vastu', body: 'Discuss your space and practical considerations within the relevant Vastu tradition.' },
        { heading: 'Panchang', body: 'Ask about tithi, nakshatra, yoga, karana and vara, including how location and calendar conventions affect timings.' },
        { heading: 'Ritual calendar', body: 'Ask about festivals, vrats and ritual observances for your tradition. A self-service live calendar and automated calculations are not available on this page yet.' },
      ],
      note: 'Astrology and Vastu are traditional interpretive practices, not guaranteed predictions. Panchang dates and timings vary by location and calendar tradition; confirm specific ritual timings with a trusted local source. This is not medical, legal, financial or other professional advice.',
      ctaLabel: 'Ask for Panchang guidance',
      ctaHref: whatsappKeywordLink( 'Aastha Panchang' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/aastha/vidhi/',
    parent: 'Aastha',
    product: {
      slug: 'aastha-vidhi',
      name: 'Vidhi',
      blurb: 'Clear step-by-step guidance for a puja you are doing yourself.',
      title: 'Vidhi — step-by-step ritual guidance | WECARE.DIGITAL',
      description: 'Vidhi by Aastha — a clear sequence, item list and practical explanation for a puja you are performing yourself.',
      frame: 'Puja with',
      words: cycle( 'sequence', 'meaning', 'care', 'clarity' ),
      sub: 'Know what comes next, what each item is for and what can be prepared before you begin.',
      sectionHeading: 'What Vidhi does',
      lead: 'Vidhi gives you a practical sequence for a ritual you are performing yourself, with preparation and item use explained in plain language.',
      points: [
        { heading: 'Preparation first', body: 'The item list and basic setup are explained before the sequence starts so you are not searching for something halfway through.' },
        { heading: 'A step-by-step sequence', body: 'The order is kept clear enough to follow at your own pace, including the points where traditions commonly differ.' },
        { heading: 'Meaning where it helps', body: 'Short context is included for important steps so the process is more than a list of instructions.' },
      ],
      note: 'Ritual practices vary by family, region, sampradaya and priestly tradition. Vidhi is practical guidance for self-led worship, not a claim that one sequence is the only correct form for every tradition.',
      ctaLabel: 'Ask for puja guidance',
      ctaHref: whatsappKeywordLink( 'Aastha Vidhi' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/aastha/samagri/',
    parent: 'Aastha',
    product: {
      slug: 'aastha-samagri',
      name: 'Samagri',
      blurb: 'A clearly labelled set of puja essentials for self-led worship.',
      title: 'Samagri — labelled puja essentials | WECARE.DIGITAL',
      description: 'Samagri by Aastha — a clearly labelled set of puja essentials with a checklist and simple use guidance for self-led worship.',
      frame: 'A kit that is',
      words: cycle( 'complete', 'labelled', 'simple', 'ready' ),
      sub: 'A practical set of puja essentials with a checklist so you know what is included and what each item is for.',
      sectionHeading: 'What Samagri does',
      lead: 'Samagri brings the essential items for a stated puja together in one clearly labelled set, with a simple checklist for preparation.',
      points: [
        { heading: 'Items clearly labelled', body: 'Each included item is named so you can identify it quickly instead of relying on packaging colour or memory.' },
        { heading: 'A checklist before you begin', body: 'The kit shows what is included and what common household items, if any, you still need to arrange separately.' },
        { heading: 'Packed for practical use', body: 'Quantities are prepared for the stated ritual format and kept together so the kit is easy to store and lay out.' },
      ],
      note: 'Exact contents can vary by puja, tradition and availability. The final item list should be checked before confirmation, especially where your family or priest follows a specific regional or sampradaya practice.',
      ctaLabel: 'Ask about a kit',
      ctaHref: whatsappKeywordLink( 'Aastha Samagri' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/hunar/kaushal/',
    parent: 'Hunar',
    product: {
      slug: 'hunar-kaushal',
      name: 'Kaushal',
      blurb: 'Skills and learning built around what you want to do next.',
      title: 'Kaushal — skills and learning | WECARE.DIGITAL',
      description: 'Kaushal by Hunar — identify the skills worth building, follow a focused learning path and turn progress into evidence you can use.',
      frame: 'Build skills with',
      words: cycle( 'focus', 'practice', 'proof', 'progress' ),
      sub: 'Know what to learn next, why it matters and how to turn learning into evidence you can use.',
      sectionHeading: 'What Kaushal does',
      lead: 'Kaushal turns a broad learning goal into a practical path: the skills to build, the order to build them in and the evidence that shows the learning is real.',
      points: [
        { heading: 'Find the skill gap', body: 'Start from the role, goal or work you want to do and separate what you already know from the capabilities that still need to be built.' },
        { heading: 'Build a focused learning path', body: 'Turn the gap into a practical sequence of learning, practice and useful resources instead of collecting courses without a clear next step.' },
        { heading: 'Turn learning into evidence', body: 'Use projects, examples and completed work to show what changed, so a new skill is supported by something another person can actually inspect.' },
      ],
      note: 'Kaushal can structure a learning path and help you present evidence of progress. It does not issue accredited qualifications, guarantee proficiency, interviews or employment, and it will not present unfinished learning as proven skill.',
      ctaLabel: 'Start Kaushal',
      ctaHref: whatsappKeywordLink( 'Kaushal' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },
  {
    path: '/hunar/prastuti/',
    parent: 'Hunar',
    product: {
      // Each Hunar child owns its own catalogue identity; the retired parent owns none.
      slug: 'hunar-prastuti',
      name: 'Prastuti',
      blurb: 'CV, professional profile and pitch deck built from the same evidence.',
      title: 'Prastuti — CV, profile and pitch deck | WECARE.DIGITAL',
      description: 'Prastuti by Hunar — turn real experience into a clearer CV, professional profile and concise pitch deck without inventing claims.',
      frame: 'Present your',
      words: cycle( 'experience', 'CV', 'profile', 'pitch' ),
      sub: 'Turn your work into a CV, professional profile and pitch deck that tell the same clear story.',
      sectionHeading: 'What Prastuti does',
      lead: 'Prastuti takes the experience you already have and makes it easier to understand quickly — first as evidence, then as a CV or profile, then as a concise pitch or deck.',
      points: [
        { heading: 'Find the strongest evidence', body: 'Pull out the work, responsibilities and results that actually support the story instead of leading with generic claims or a long list of adjectives.' },
        { heading: 'Build the CV and profile', body: 'Structure the experience for fast reading, with the important evidence easy to find and the same professional story carried into the profile.' },
        { heading: 'Build the pitch and deck', body: 'Turn that same evidence into a short spoken or written pitch and, where needed, a concise deck that does not contradict the CV.' },
      ],
      note: 'Prastuti improves how your experience is presented. It does not invent achievements or guarantee interviews, jobs, funding or other outcomes; every claim should remain true when checked.',
      ctaLabel: 'Build your Prastuti',
      ctaHref: whatsappKeywordLink( 'Prastuti' ),
      ctaNote: 'Checkout on WhatsApp →',
    },
  },

  {
    path: '/niji-setu/parichay/',
    parent: 'Niji Setu',
    product: {
      slug: 'niji-setu-parichay',
      name: 'Parichay',
      blurb: 'A digital profile service.',
      title: 'Parichay — digital bio and profile | WECARE.DIGITAL',
      description: 'Parichay by Niji Setu — a paid digital profile service for your digital bio, identity and links.',
      frame: 'Introduce your',
      words: cycle( 'identity', 'work', 'story', 'links' ),
      sub: 'A digital bio page that brings your introduction and important links together.',
      sectionHeading: 'Your digital introduction',
      lead: 'Parichay is part of Niji Setu. It is a digital profile service for your digital bio, personal introduction and important links.',
      points: [
        { heading: 'Introduce yourself', body: 'Organise your name, bio and personal or professional introduction in one place.' },
        { heading: 'Bring your links together', body: 'Plan which links and contact information you want to include in your profile.' },
        { heading: 'Choose what to share', body: 'Decide which information you want other people to see.' },
      ],
      ctaLabel: 'Contact us',
      ctaHref: '/contact/',
    },
  },
  {
    path: '/niji-setu/khata/',
    parent: 'Niji Setu',
    product: {
      slug: 'niji-setu-khata',
      name: 'Khata',
      blurb: 'An invoice creation service.',
      title: 'Khata — invoice creation | WECARE.DIGITAL',
      description: 'Khata by Niji Setu — a paid invoice creation service for preparing and sharing professional invoices.',
      frame: 'Prepare your',
      words: cycle( 'invoices', 'details', 'totals', 'records' ),
      sub: 'Create and share professional invoices.',
      sectionHeading: 'Invoicing made straightforward',
      lead: 'Khata is part of Niji Setu. It is an invoice creation service for preparing and sharing professional invoices.',
      points: [
        { heading: 'Business and customer details', body: 'Prepare the information that identifies the supplier and customer on an invoice.' },
        { heading: 'Line items and amounts', body: 'Organise the goods or services, quantities and prices that the invoice needs to show.' },
        { heading: 'Review before sharing', body: 'Check invoice numbers, dates, totals and applicable tax requirements before issuing an invoice.' },
      ],
      ctaLabel: 'Contact us',
      ctaHref: '/contact/',
    },
  },
  {
    path: '/udyam-bids/',
    parent: 'UdyamBids',
    product: {
      slug: 'udyam-bids',
      name: 'UdyamBids',
      blurb: 'A tender discovery service.',
      title: 'UdyamBids — tender discovery service | WECARE.DIGITAL',
      description: 'UdyamBids by WECARE.DIGITAL — a paid tender discovery service. Tender outcomes are not guaranteed.',
      frame: 'Discover',
      words: cycle( 'tenders', 'notices', 'bids', 'openings' ),
      sub: 'A tender discovery service for your business.',
      sectionHeading: 'Tender discovery',
      lead: 'UdyamBids is a tender discovery service. Eligibility and award decisions are determined by the issuing authority.',
      points: [
        { heading: 'Tender discovery', body: 'A paid service for finding tenders that are relevant to your business.' },
        { heading: 'Eligibility and awards', body: 'The issuing authority determines eligibility and awards, not WECARE.DIGITAL.' },
        { heading: 'No guaranteed outcome', body: 'WECARE.DIGITAL does not guarantee tender outcomes.' },
      ],
      ctaLabel: 'Contact us',
      ctaHref: '/contact/',
    },
  },
  {
    path: '/get-kosh/',
    parent: 'GetKosh',
    product: {
      slug: 'get-kosh',
      name: 'GetKosh',
      blurb: 'A paid service. The fee is not stored value.',
      title: 'GetKosh — service fee | WECARE.DIGITAL',
      description: 'GetKosh by WECARE.DIGITAL — a paid service. The fee is a service fee only, not stored value or a card balance.',
      frame: 'Understand the',
      words: cycle( 'service', 'fee', 'scope', 'terms' ),
      sub: 'A paid service. The fee is a service fee only.',
      sectionHeading: 'A service fee only',
      lead: 'GetKosh is a paid service. The fee is a service fee only. It is not stored value or a card balance.',
      points: [
        { heading: 'A service fee', body: 'The amount you pay is a service fee for GetKosh.' },
        { heading: 'Not stored value', body: 'The fee does not load a card or create a balance that you can spend.' },
        { heading: 'Card services', body: 'Card issuance, activation, loading and payment services are not part of this service fee.' },
      ],
      ctaLabel: 'Contact us',
      ctaHref: '/contact/',
    },
  },
];

export const productChildByPath = ( path: string ): ProductChildPage => {
  const found = PRODUCT_CHILDREN.find( child => child.path === path );
  if ( !found ) throw new Error( `Unknown product child path: ${path}` );
  return found;
};
