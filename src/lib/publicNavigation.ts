import { CUSTOMER_MENU_HREFS } from './customerMenuActions';
import { PLAY_STORE } from '../config/analytics';
import { WHATSAPP_CONTACT_URL } from '../config/share';
import { MATTERCOUNT_TOOL_SEARCH_TERMS } from '../content/mattercountTools';

export interface NavLink {
  label: string;
  /** Omitted only for a visible grouping label such as Elsewhere. */
  href?: string;
  /** router.pathname value that marks this link as the one current page. */
  match?: string;
  /** Extra menu words that should find this destination in navigation search. */
  searchTerms?: string[];
  /** Child destinations shown directly beneath this family item. */
  children?: NavLink[];
  /** Visible, unavailable submenu entry awaiting its provider integration. */
  pending?: boolean;
  /** True for absolute URLs off this app. Same tab either way. */
  external?: boolean;
}

export interface NavSection {
  /** '' renders the links with no structural heading above them. */
  heading: string;
  /** Some structural headings are also real destinations. */
  headingHref?: string;
  headingMatch?: string;
  /** Render this section's destinations with the standard nested-row treatment. */
  nestedLinks?: boolean;
  /** Non-link heading that can disclose its own destination list. */
  collapsible?: boolean;
  links: NavLink[];
}

/** One column of the mega menu. Columns may hold more than one section. */
export interface NavColumn {
  sections: NavSection[];
}

/**
 * PUBLIC MENU SOURCE OF TRUTH.
 *
 * Structural headings stay on the existing small uppercase rung.
 * Every interactive family, section disclosure and destination uses the shared menu row typography.
 * Product families are non-clickable labels; only their child destinations are pages.
 * Search is derived from this same graph.
 */
export const PUBLIC_NAV_COLUMNS: NavColumn[] = [
  {
    sections: [
      {
        heading: '',
        links: [
          { label: 'Home', href: '/', match: '/' },
          { label: 'Shop', href: '/shop/', match: '/shop' },
          { label: 'Blog', href: '/blog/', match: '/blog', searchTerms: [ 'articles', 'news', 'insights' ] },
        ],
      },
      {
        heading: 'Products',
        links: [
          { label: 'Hilos', href: '/hilos/', match: '/hilos', searchTerms: [ 'messaging', 'customer engagement', 'WhatsApp', 'SMS', 'RCS', 'email', 'voice' ] },
          {
            label: 'Atmos',
            searchTerms: [ 'environment', 'climate', 'sustainability' ],
            children: [
              { label: 'Nano Climate', href: '/atmos/nano-climate/', match: '/atmos/nano-climate', searchTerms: [ 'air quality', 'weather', 'forecast', 'AQI' ] },
              {
                label: 'MatterCount', href: '/atmos/mattercount/', match: '/atmos/mattercount',
                searchTerms: [ 'environmental records', 'sustainability', ...MATTERCOUNT_TOOL_SEARCH_TERMS ],
              },
            ],
          },
          {
            label: 'Elsewhere',
            searchTerms: [ 'travel' ],
            children: [
              { label: 'Visa', href: '/elsewhere/visa/', match: '/elsewhere/visa', searchTerms: [ 'elsewhere' ] },
              { label: 'Trip', href: '/elsewhere/trip/', match: '/elsewhere/trip', searchTerms: [ 'elsewhere', 'travel' ] },
              { label: 'Flight', href: '/elsewhere/flight/', match: '/elsewhere/flight', searchTerms: [ 'elsewhere', 'flights', 'airline', 'air travel', 'flight tickets', 'flight planning' ] },
              { label: 'Activities', href: '/elsewhere/activities/', match: '/elsewhere/activities', searchTerms: [ 'elsewhere' ] },
              { label: 'Rail', searchTerms: [ 'train', 'railway', 'travel' ], children: [
                { label: 'PNR Status', href: '/elsewhere/rail/pnr-status/', match: '/elsewhere/rail/pnr-status' },
                { label: 'Live Train Status', href: '/elsewhere/rail/live-train-status/', match: '/elsewhere/rail/live-train-status' },
                { label: 'Seat Availability', href: '/elsewhere/rail/seat-availability/', match: '/elsewhere/rail/seat-availability' },
                { label: 'Trains Between Stations', href: '/elsewhere/rail/trains-between-stations/', match: '/elsewhere/rail/trains-between-stations' },
                { label: 'Train Schedule', href: '/elsewhere/rail/train-schedule/', match: '/elsewhere/rail/train-schedule' },
                { label: 'Train Fare', href: '/elsewhere/rail/train-fare/', match: '/elsewhere/rail/train-fare' },
                { label: 'Live Station Status', href: '/elsewhere/rail/live-station-status/', match: '/elsewhere/rail/live-station-status' },
                { label: 'Coach Position', href: '/elsewhere/rail/coach-position/', match: '/elsewhere/rail/coach-position' },
                { label: 'Journey Planner', href: '/elsewhere/rail/', match: '/elsewhere/rail', searchTerms: [ 'rail planning', 'train', 'railway', 'travel' ] },
              ] },
              { label: 'Cruise', href: '/elsewhere/cruise/', match: '/elsewhere/cruise', searchTerms: [ 'ship', 'voyage', 'travel' ] },
              { label: 'Arogya Yatra', href: '/elsewhere/arogya-yatra/', match: '/elsewhere/arogya-yatra', searchTerms: [ 'medical tourism', 'medical travel', 'health', 'appointment', 'booking' ] },
            ],
          },
          { label: 'Expo Week', href: '/expo-week/', match: '/expo-week' },
          {
            label: 'Dastavez',
            children: [
              { label: 'Registration', href: '/dastavez/registration/', match: '/dastavez/registration', searchTerms: [ 'dastavez' ] },
              { label: 'Legal', children: [
                { label: 'Drafting', href: '/dastavez/legal/drafting/', searchTerms: ['agreement', 'response', 'summary'] },
                { label: 'Case Status', href: '/dastavez/legal/case-status/', searchTerms: ['CNR', 'court'] },
                { label: 'Case Law', href: '/dastavez/legal/case-law/', searchTerms: ['judgment finder', 'judgement finder', 'judgment search', 'case repository', 'citation'] },
                { label: 'Sections', href: '/dastavez/legal/sections/', searchTerms: ['bare acts', 'section mapping', 'IPC', 'BNS', 'CrPC', 'BNSS', 'BSA'] },
                { label: 'Legal Dictionary', href: '/dastavez/legal/legal-dictionary/', searchTerms: ['meaning', 'term'] },
                { label: 'Template', href: '/dastavez/legal/templates/', searchTerms: ['templates', 'legal drafts bundle', 'notices', 'agreements'] },
              ] },
            ],
          },
          {
            label: 'Clear Closure',
            children: [
              { label: 'Guided Resolution', href: '/shop/guided-resolution/' },
              { label: 'Case Submission', href: '/shop/case-submission/' },
              { label: 'Paperwork', href: '/shop/paperwork/' },
            ],
          },
          {
            label: 'Aastha',
            searchTerms: [ 'rituals', 'spiritual guidance' ],
            children: [
              { label: 'Vidhi', href: '/aastha/vidhi/', match: '/aastha/vidhi', searchTerms: [ 'puja guidance', 'ritual sequence' ] },
              { label: 'Samagri', href: '/aastha/samagri/', match: '/aastha/samagri', searchTerms: [ 'diy puja kit', 'puja essentials' ] },
              { label: 'Panchang', href: '/aastha/panchang/', match: '/aastha/panchang', searchTerms: [ 'astrology', 'vastu', 'panchanga', 'panjika', 'ritual calendar', 'tithi', 'nakshatra' ] },
            ],
          },
          { label: 'Anew', href: '/anew/', match: '/anew' },
          {
            label: 'Hunar',
            searchTerms: [ 'skills', 'learning', 'cv', 'resume', 'profile', 'pitch deck' ],
            children: [
              { label: 'Kaushal', href: '/hunar/kaushal/', match: '/hunar/kaushal', searchTerms: [ 'hunar', 'skills', 'learning' ] },
              { label: 'Prastuti', href: '/hunar/prastuti/', match: '/hunar/prastuti', searchTerms: [ 'hunar', 'cv', 'resume', 'profile', 'pitch', 'deck' ] },
            ],
          },
          {
            label: 'Niji Setu',
            searchTerms: [ 'identity', 'bio', 'invoicing' ],
            children: [
              { label: 'Parichay', href: '/niji-setu/parichay/', match: '/niji-setu/parichay', searchTerms: [ 'bio', 'digital identity', 'profile', 'links' ] },
              { label: 'Khata', href: '/niji-setu/khata/', match: '/niji-setu/khata', searchTerms: [ 'invoice', 'billing', 'invoice creation' ] },
            ],
          },
          { label: 'UdyamBids', href: '/udyam-bids/', match: '/udyam-bids', searchTerms: [ 'tenders', 'bids', 'procurement', 'tender information' ] },
          { label: 'GetKosh', href: '/get-kosh/', match: '/get-kosh', searchTerms: [ 'prepaid cards', 'payment cards', 'stored value' ] },
          {
            label: 'Bharat Search',
            searchTerms: [ 'india', 'bharat', 'public information', 'government data', 'market search', 'government services' ],
            children: [
              { label: 'Indices', href: '/bharat-search/indices/', match: '/bharat-search/indices', searchTerms: [ "Discover Indian market information, securities and exchange disclosures through authoritative sources.", "Overview, Indices, Stocks, IPO, Sectors, ETFs, Mutual Funds, Bonds, Commodities, Currency, Financials, Filings, Corporate Actions, Screener" ] },
              { label: 'Economy', href: '/bharat-search/economy/', match: '/bharat-search/economy', searchTerms: [ "Find official Indian economic indicators, monetary policy and fiscal publications.", "Overview, GDP, Inflation, Interest Rates, Banking, Budget, Taxation, Trade, Employment, Industrial Output, Fiscal Indicators, State Economy" ] },
              { label: 'Jan Suvidha', href: '/bharat-search/jan-suvidha/', match: '/bharat-search/jan-suvidha', searchTerms: [ "Discover public services, government departments and official information portals across Bharat.", "All Services, Documents, Identity, Agriculture, Education, Health, Employment, Pension, Transport, Housing, Utilities, Taxation, Business, Justice, Citizenship, Welfare, Government, Datasets, APIs" ] },
              { label: 'Registry', href: '/bharat-search/registry/', match: '/bharat-search/registry', searchTerms: [ "Find official business, professional and institutional registers and verification services.", "Overview, Companies, LLP, GST, MSME, FSSAI, Startups, NGOs, Banks, Institutions, Professionals, Licences" ] },
              { label: 'Yojana', href: '/bharat-search/yojana/', match: '/bharat-search/yojana', searchTerms: [ "Discover government schemes by topic and use official portals to check eligibility, benefits and applications.", "All Schemes, Agriculture & Rural, Banking & Insurance, Business, Education, Health, Housing, Law & Safety, Science & Technology, Skills & Employment, Social Welfare, Sports & Culture, Transport, Travel & Tourism, Utilities, Women & Child, Eligibility" ] },
              { label: 'IP', href: '/bharat-search/ip/', match: '/bharat-search/ip', searchTerms: [ "Find patents, trademarks, designs and related intellectual property information at official sources.", "Overview, Patents, Trademarks, Designs, Copyright, GI Tags, Journals, Status, International", "IP IPR intellectual property" ] },
              { label: 'Geography', href: '/bharat-search/geography/', match: '/bharat-search/geography', searchTerms: [ "Explore places, population, public administration, representatives, district products and tourism across Bharat.", "My Area, India, States & UTs, Districts, Subdivisions, Subdistricts, Blocks, Cities & Towns, Villages, Panchayats, Municipal Bodies, Wards, Constituencies, MPs, MLAs, MLCs, Councillors, Panchayat Members, Government Offices, Government Officers, Public Facilities, Jurisdictions, Elections, PIN Codes, District Product, Tourism, Maps", 'population officers collector councillor MLA MP MLC panchayat wards government offices', 'ODOP One District One Product GI Products GI tags geographical indication handicrafts tourist destinations heritage festivals' ] },
              { label: 'Statistics', href: '/bharat-search/statistics/', match: '/bharat-search/statistics', searchTerms: [ "Find authoritative national, state and sectoral statistical datasets and survey resources.", "Overview, Population, Households, Education, Health, Agriculture, Industry, Labour, Energy, Environment, Infrastructure, Crime, Tourism, States, Surveys, Data Catalogue" ] },
            ],
          },
          { label: 'Bharat Studio', href: '/bharat-studio/', match: '/bharat-studio', searchTerms: [ 'branding', 'brand identity', 'custom software', 'web development', 'app development', 'AI automation', 'cloud integrations', 'bespoke solutions' ] },
        ],
      },
    ],
  },
  {
    sections: [
      {
        heading: 'Request',
        links: [
          // Service controls will live on the authenticated order history. Preserve
          // Old service URLs now fall through to Home. Explicit authenticated
          // menu actions still open the Orders hub; exact Vault file links stay intact.
          { label: 'Orders', href: '/orders/', match: '/orders' },
          { label: 'Submit Request', href: '/orders/', match: '/orders', searchTerms: [ 'submit request' ] },
          { label: 'Request Amendment', href: '/orders/', match: '/orders', searchTerms: [ 'amend request' ] },
          { label: 'Drop Docs', href: '/orders/', match: '/orders', searchTerms: [ 'upload documents' ] },
          { label: 'Vault', href: '/orders/', match: '/orders', searchTerms: [ 'files' ] },
          {
            label: 'Shipments',
            searchTerms: [ 'track', 'pickup' ],
            children: [
              { label: 'Track', href: '/orders/', match: '/orders', searchTerms: [ 'shipments', 'tracking' ] },
              { label: 'Pickup Request', href: '/orders/', match: '/orders', searchTerms: [ 'shipments', 'pickup' ] },
            ],
          },
          { label: 'Leave Review', href: CUSTOMER_MENU_HREFS['leave-review'], match: '/orders' },
        ],
      },
    ],
  },
  {
    sections: [
      {
        heading: 'Refer & Earn',
        links: [
          {
            label: 'Partner',
            searchTerms: [ 'refer', 'earn' ],
            children: [
              { label: 'Referral', href: CUSTOMER_MENU_HREFS.referral, match: '/orders', searchTerms: [ 'partner', 'refer', 'earn' ] },
              { label: 'Merchandise', href: '/shop/merchandise/', searchTerms: [ 'partner', 'refer', 'earn' ] },
              { label: 'Kiosk', href: '/shop/kiosk/', searchTerms: [ 'partner', 'refer', 'earn' ] },
              { label: 'Contribute', href: '/shop/contribute/', searchTerms: [ 'contribute', 'support' ] },
            ],
          },
        ],
      },
      {
        heading: 'Extras',
        links: [
          {
            label: 'App',
            searchTerms: [ 'mobile apps', 'app download' ],
            children: [
              { label: 'Android', href: PLAY_STORE.developerUrl, external: true, searchTerms: [ 'android', 'play store', 'google play store' ] },
              // Temporary destination explicitly requested by the owner. This is
              // not an App Store listing or a claim that an iOS app is available.
              { label: 'iOS', href: PLAY_STORE.developerUrl, external: true, searchTerms: [ 'ios', 'iphone', 'ipad', 'apple', 'app store' ] },
            ],
          },
          {
            label: 'AI',
            searchTerms: [ 'with ai', 'artificial intelligence', 'assistant' ],
            children: [
              { label: 'ChatGPT', href: 'https://chatgpt.com/', external: true, searchTerms: [ 'ai', 'assistant', 'plugin', 'connect', 'openai' ] },
              { label: 'Claude', href: 'https://claude.ai/', external: true, searchTerms: [ 'ai', 'assistant', 'plugin', 'connect', 'anthropic' ] },
              { label: 'Gemini', href: 'https://gemini.google.com/', external: true, searchTerms: [ 'ai', 'assistant', 'plugin', 'connect', 'google' ] },
              { label: 'WhatsApp', href: WHATSAPP_CONTACT_URL, external: true, searchTerms: [ 'ai', 'assistant', 'chat', 'support', 'contact', 'whatsapp' ] },
            ],
          },
        ],
      },
      {
        heading: 'Contact',
        nestedLinks: true,
        collapsible: true,
        links: [
          { label: 'Contact us', href: '/contact/', match: '/contact' },
        ],
      },
      {
        heading: 'Legal Stuff',
        nestedLinks: true,
        collapsible: true,
        links: [
          { label: 'Terms', href: '/terms/', match: '/terms' },
          { label: 'Privacy', href: '/privacy/', match: '/privacy' },
        ],
      },
    ],
  },
];

