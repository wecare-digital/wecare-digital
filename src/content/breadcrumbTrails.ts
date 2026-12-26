import type { Crumb } from '../components/Breadcrumbs';

/** Shared product breadcrumb trails for visible navigation and BreadcrumbList JSON-LD.
 * Keys match PUBLIC_PAGE_META router paths; links include the configured trailing slash.
 * Keep labels aligned with products.ts and productChildren.ts. Routes absent from this
 * map retain their two-item schema default.
 */
const HOME: Crumb = { label: 'Home', href: '/' };
const SHOP: Crumb = { label: 'Shop', href: '/shop/' };

const here = ( label: string ): Crumb => ( { label } );

const BREADCRUMB_TRAILS: Readonly<Record<string, readonly Crumb[]>> = {
  '/bharat-search/indices': [ HOME, here( 'Indices' ) ],
  '/bharat-search/economy': [ HOME, here( 'Economy' ) ],
  '/bharat-search/jan-suvidha': [ HOME, here( 'Jan Suvidha' ) ],
  '/bharat-search/registry': [ HOME, here( 'Registry' ) ],
  '/bharat-search/yojana': [ HOME, here( 'Yojana' ) ],
  '/bharat-search/ip': [ HOME, here( 'IP' ) ],
  '/bharat-search/geography': [ HOME, here( 'Geography' ) ],
  '/bharat-search/statistics': [ HOME, here( 'Statistics' ) ],
  '/atmos/mattercount': [ HOME, here( 'MatterCount' ) ],
  '/elsewhere/rail': [ HOME, SHOP, here( 'Rail' ) ],
  '/elsewhere/cruise': [ HOME, SHOP, here( 'Cruise' ) ],
  // Product pages: Home / Shop / <Product>, matching what /shop/<slug>/ renders, so the trail
  // from the listing into a product is unbroken.
  '/bharat-studio': [ HOME, SHOP, here( 'Bharat Studio' ) ],
  '/expo-week': [ HOME, SHOP, here( 'Expo Week' ) ],
  '/anew': [ HOME, SHOP, here( 'Anew' ) ],
  '/hunar/kaushal': [ HOME, SHOP, here( 'Kaushal' ) ],
  '/hunar/prastuti': [ HOME, SHOP, here( 'Prastuti' ) ],
  '/niji-setu/parichay': [ HOME, SHOP, here( 'Parichay' ) ],
  '/get-kosh': [ HOME, SHOP, here( 'GetKosh' ) ],
  '/udyam-bids': [ HOME, SHOP, here( 'UdyamBids' ) ],
  '/niji-setu/khata': [ HOME, SHOP, here( 'Khata' ) ],
  // Product families have no page of their own (Header renders each as a label), so their
  // children sit directly under Shop. A parent crumb would have to link a URL that 404s.
  '/elsewhere/visa': [ HOME, SHOP, here( 'Visa' ) ],
  '/elsewhere/trip': [ HOME, SHOP, here( 'Trip' ) ],
  '/elsewhere/flight': [ HOME, SHOP, here( 'Flight' ) ],
  '/elsewhere/activities': [ HOME, SHOP, here( 'Activities' ) ],
  '/dastavez/registration': [ HOME, SHOP, here( 'Registration' ) ],
  '/dastavez/legal/drafting': [ HOME, here( 'Drafting' ) ],
  '/dastavez/legal/case-status': [ HOME, here( 'Case Status' ) ],
  '/dastavez/legal/case-law': [ HOME, here( 'Case Law' ) ],
  '/dastavez/legal/sections': [ HOME, here( 'Sections' ) ],
  '/dastavez/legal/legal-dictionary': [ HOME, here( 'Legal Dictionary' ) ],
  '/dastavez/legal/templates': [ HOME, here( 'Template' ) ],
  '/aastha/panchang': [ HOME, SHOP, here( 'Panchang' ) ],
  '/aastha/vidhi': [ HOME, SHOP, here( 'Vidhi' ) ],
  '/aastha/samagri': [ HOME, SHOP, here( 'Samagri' ) ],
};

/**
 * The trail for a route, or undefined when the route renders none. Accepts the route with or
 * without its trailing slash. Returns a fresh array, so a caller can never edit the shared one.
 */
export const breadcrumbTrail = ( route: string ): Crumb[] | undefined => {
  const key = route.length > 1 ? route.replace( /\/+$/, '' ) : route;
  const trail = BREADCRUMB_TRAILS[ key ];
  return trail ? trail.map( crumb => ( { ...crumb } ) ) : undefined;
};
