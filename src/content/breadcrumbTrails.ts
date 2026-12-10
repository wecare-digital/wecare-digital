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
  '/atmos/mattercount': [ HOME, here( 'MatterCount' ) ],
  '/atmos/mattercount/energy-calculator': [ HOME, { label: 'MatterCount', href: '/atmos/mattercount/' }, here( 'Energy calculator' ) ],
  '/atmos/mattercount/cbam-supplier-pack': [ HOME, { label: 'MatterCount', href: '/atmos/mattercount/' }, here( 'CBAM supplier pack' ) ],
  '/atmos/mattercount/permit-tracker': [ HOME, { label: 'MatterCount', href: '/atmos/mattercount/' }, here( 'Permit tracker' ) ],
  '/atmos/mattercount/scope-1-2-inventory': [ HOME, { label: 'MatterCount', href: '/atmos/mattercount/' }, here( 'Scope 1 and 2 inventory' ) ],
  '/atmos/mattercount/cases': [ HOME, { label: 'MatterCount', href: '/atmos/mattercount/' }, here( 'Cases' ) ],
  '/elsewhere/rail': [ HOME, here( 'Rail' ) ],
  '/elsewhere/cruise': [ HOME, here( 'Cruise' ) ],
  // Product pages: Home / Shop / <Product>, matching what /shop/<slug>/ renders, so the trail
  // from the listing into a product is unbroken.
  '/expo-week': [ HOME, SHOP, here( 'Expo Week' ) ],
  '/anew': [ HOME, SHOP, here( 'Anew' ) ],
  '/hunar/kaushal': [ HOME, SHOP, here( 'Kaushal' ) ],
  '/hunar/prastuti': [ HOME, SHOP, here( 'Prastuti' ) ],
  '/niji-setu/parichay': [ HOME, here( 'Parichay' ) ],
  '/niji-setu/khata': [ HOME, here( 'Khata' ) ],
  // Product families have no page of their own (Header renders each as a label), so their
  // children sit directly under Shop. A parent crumb would have to link a URL that 404s.
  '/elsewhere/visa': [ HOME, SHOP, here( 'Visa' ) ],
  '/elsewhere/trip': [ HOME, SHOP, here( 'Trip' ) ],
  '/elsewhere/air': [ HOME, SHOP, here( 'Air' ) ],
  '/elsewhere/activities': [ HOME, SHOP, here( 'Activities' ) ],
  '/dastavez/drafting': [ HOME, SHOP, here( 'Drafting' ) ],
  '/dastavez/registration': [ HOME, SHOP, here( 'Registration' ) ],
  '/dastavez/legal-reference': [ HOME, SHOP, here( 'Legal Reference' ) ],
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
