import type { GetStaticProps } from 'next';
import ShopListingView from '../../components/ShopListingView';
import { SHOP_LISTINGS, type ShopListing } from '../../content/shopProducts';
/**
 * /shop/ - the whole catalogue on one page, with search.
 *
 * It keeps both a default export and getStaticProps: output: 'export' builds the page from
 * that pair. _app.tsx mounts the public chrome, so this page adds no Header or Footer.
 */
export interface ShopListingPageProps {
  allListings: ShopListing[];
}
const ShopIndex = ( props: ShopListingPageProps ) => <ShopListingView { ...props } />;
export const getStaticProps: GetStaticProps<ShopListingPageProps> = async () => ( {
  props: { allListings: SHOP_LISTINGS },
} );
export default ShopIndex;
