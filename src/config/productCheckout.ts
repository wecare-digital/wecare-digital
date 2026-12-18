/** Fresh SKU-first product checkout mappings. */
interface ProductCheckoutLine {
  readonly productId: string;
  readonly variantId: string;
  readonly name: string;
  readonly slug: string;
  readonly formattedPrice: string;
}

const line = (
  productId: string, slug: string, sku: string, name: string, formattedPrice: string,
): ProductCheckoutLine => ( { productId, variantId: sku, name, slug, formattedPrice } );

/** Ordinary products. Request services and Contribute use their dedicated guarded checkout paths. */
export const PRODUCT_CHECKOUT: Readonly<Record<string, ProductCheckoutLine>> = {
  'hilos': line( '2d5dff1a-2542-5839-9c6e-e65d10fcc643', 'hilos', 'GOS7K4M2', 'Hilos', '₹899.00' ),
  // Arogya Yatra (elsewhere-arogya-yatra) requires a dedicated, owned appointment checkout; never add it as an ordinary line.
  'elsewhere-visa': line( 'f74ed861-5945-5893-a0cc-02024511687a', 'elsewhere-visa', 'EVS9P4L7', 'Elsewhere · Visa', '₹899.00' ),
  'elsewhere-trip': line( '619ac1ba-159e-5811-b1b7-98131020cd03', 'elsewhere-trip', 'ETR6M3K8', 'Elsewhere · Trip', '₹899.00' ),
  'expo-week': line( '331e83ee-384e-5f4e-b348-e205990ba546', 'expo-week', 'EXP4Q7N5', 'Expo Week', '₹899.00' ),
  'dastavez-drafting': line( '94af52d3-d91f-5a84-aab5-2033237aba46', 'dastavez-drafting', 'DDF8K5P2', 'Dastavez · Drafting', '₹1,499.00' ),
  'dastavez-registration': line( '3ddcc49c-86f4-59e0-b6ec-b5cffee7ea4d', 'dastavez-registration', 'DRG7M4Q9', 'Dastavez · Registration', '₹899.00' ),
  'dastavez-legal-reference': line( '7d7eda2f-943a-5131-852e-32483dda0259', 'dastavez-legal-reference', 'DLR5P8K3', 'Dastavez · Legal Reference', '₹599.00' ),
  'guided-resolution': line( 'c3921ac7-32d5-5852-96b8-434161bb53fd', 'guided-resolution', 'CGR9N6M4', 'Clear Closure · Guided Resolution', '₹1,999.00' ),
  'case-submission': line( '9e51eb4c-00f2-523e-91be-6c9d312adfa7', 'case-submission', 'CCS7K3P8', 'Clear Closure · Case Submission', '₹1,499.00' ),
  'paperwork': line( '78334b88-160f-5811-9827-d958e50dfcde', 'paperwork', 'CPW5M9Q2', 'Clear Closure · Paperwork', '₹899.00' ),
  'aastha-vidhi': line( '0e0cc8ea-036c-5b57-aec2-8f98e3c2df82', 'aastha-vidhi', 'RPG8N4K6', 'Aastha · Vidhi', '₹399.00' ),
  'aastha-samagri': line( '45af1dfb-fddb-53b0-950c-da703ade9264', 'aastha-samagri', 'RDK6P3M9', 'Aastha · Samagri', '₹899.00' ),
  'anew': line( '6794847f-303e-598e-bdfb-74db0a642fed', 'anew', 'ANW7Q5K2', 'Anew', '₹599.00' ),
  'hunar-kaushal': line( 'native:hunar-kaushal', 'hunar-kaushal', 'KSL9M2Q4', 'Hunar · Kaushal', '₹99.00' ),
  'hunar-prastuti': line( 'native:hunar-prastuti', 'hunar-prastuti', 'PST7K4N2', 'Hunar · Prastuti', '₹299.00' ),
  'niji-setu': line( 'abe4870e-fae3-59cc-b1a7-9bd28eff048a', 'niji-setu', 'NJS5K8Q3', 'Niji Setu', '₹299.00' ),
  // Owner decision 2026-12-18: the former draft products are paid products at their registered prices.
  'atmos-mattercount': line( 'native:atmos-mattercount', 'atmos-mattercount', 'MCT7Q4K2', 'MatterCount', '₹299.00' ),
  'elsewhere-flight': line( 'native:elsewhere-flight', 'elsewhere-flight', 'EFL8M3Q7', 'Elsewhere · Flight', '₹899.00' ),
  'elsewhere-rail': line( 'native:elsewhere-rail', 'elsewhere-rail', 'ERL5K8Q2', 'Elsewhere · Rail', '₹499.00' ),
  'elsewhere-cruise': line( 'native:elsewhere-cruise', 'elsewhere-cruise', 'ECR9Q4M6', 'Elsewhere · Cruise', '₹899.00' ),
  'niji-setu-parichay': line( 'native:niji-setu-parichay', 'niji-setu-parichay', 'NJP7M4Q2', 'Niji Setu · Parichay', '₹99.00' ),
  'niji-setu-khata': line( 'native:niji-setu-khata', 'niji-setu-khata', 'NJK6Q8M3', 'Niji Setu · Khata', '₹299.00' ),
  'udyam-bids': line( 'native:udyam-bids', 'udyam-bids', 'UDB7K4Q9', 'UdyamBids', '₹299.00' ),
  'get-kosh': line( 'native:get-kosh', 'get-kosh', 'GTK8M5Q2', 'GetKosh', '₹299.00' ),
  'bharat-search-economy': line( 'native:bharat-search-economy', 'bharat-search-economy', 'BSE7K5M3', 'Bharat Search · Economy', '₹49.00' ),
  'bharat-search-geography': line( 'native:bharat-search-geography', 'bharat-search-geography', 'BSG8M5Q3', 'Bharat Search · Geography', '₹49.00' ),
  'bharat-search-indices': line( 'native:bharat-search-indices', 'bharat-search-indices', 'BSI8K4M2', 'Bharat Search · Indices', '₹49.00' ),
  'bharat-search-ip': line( 'native:bharat-search-ip', 'bharat-search-ip', 'BIP7Q4M6', 'Bharat Search · IP', '₹49.00' ),
  'bharat-search-jan-suvidha': line( 'native:bharat-search-jan-suvidha', 'bharat-search-jan-suvidha', 'BSJ6Q8K4', 'Bharat Search · Jan Suvidha', '₹49.00' ),
  'bharat-search-registry': line( 'native:bharat-search-registry', 'bharat-search-registry', 'BSR9M2K5', 'Bharat Search · Registry', '₹49.00' ),
  'bharat-search-statistics': line( 'native:bharat-search-statistics', 'bharat-search-statistics', 'BSS6K7P4', 'Bharat Search · Statistics', '₹49.00' ),
  'bharat-search-yojana': line( 'native:bharat-search-yojana', 'bharat-search-yojana', 'BSY5K8Q2', 'Bharat Search · Yojana', '₹49.00' ),
  // Shipment Track is a free order action, not a purchasable cart line.
  'merchandise': line( '884281fd-e6e3-537a-b58e-9c6e1342597d', 'merchandise', 'PMD9Q3P6', 'Partner · Merchandise', '₹1,999.00' ),
  'kiosk': line( '84eb1e0c-0d07-5a64-8cf4-cff09e8ee5be', 'kiosk', 'PKS7K5M4', 'Partner · Kiosk', '₹26,999.00' ),
};

export const productCheckoutLine = ( slug: string ): ProductCheckoutLine | null =>
  PRODUCT_CHECKOUT[ slug ] ?? null;

/** Quick checkout is limited to reviewed fixed-price services whose short card
 * can describe the purchased scope. Specialist journeys, goods and unreviewed
 * offers keep their full detail/selection page. Always match the live projection. */
const QUICK_CHECKOUT_SLUGS = new Set( ['hilos','anew','aastha-vidhi','hunar-kaushal','hunar-prastuti'] );
export function quickCheckoutLine ( listing: { slug: string; sku?: string; formattedPrice?: string; name: string } ): ProductCheckoutLine | null {
  if ( !QUICK_CHECKOUT_SLUGS.has( listing.slug ) ) return null;
  const candidate = productCheckoutLine( listing.slug );
  return candidate && candidate.variantId === listing.sku && listing.formattedPrice && candidate.name === listing.name ? { ...candidate, formattedPrice: listing.formattedPrice } : null;
}
