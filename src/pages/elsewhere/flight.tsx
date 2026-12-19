import React from 'react';
import FlightSearch from '../../components/FlightSearch';
import ProductBuyBox from '../../components/ProductBuyBox';
import ProductPage from '../../components/ProductPage';
import { breadcrumbTrail } from '../../content/breadcrumbTrails';
import { productChildByPath } from '../../content/productChildren';
const child = productChildByPath( '/elsewhere/flight/' );
const FlightPage: React.FC = () => (
  <ProductPage
    mobileFoundation
    product={ child.product }
    canonicalPath={ child.path }
    afterHero={ <FlightSearch /> }
    wideAfterHero
    hideExplainer
    belowCta={ <ProductBuyBox slug={ child.product.slug } /> }
    crumbs={ breadcrumbTrail( '/elsewhere/flight' ) }
  />
);
export default FlightPage;
