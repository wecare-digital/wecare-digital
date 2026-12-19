import React from 'react';
import FlightSearch from '../../components/FlightSearch';
import { PLAN_TRIP_ANCHOR } from '../../components/flight/PlanTripCard';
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
    belowCta={ <div id={ PLAN_TRIP_ANCHOR }><ProductBuyBox slug={ child.product.slug } /></div> }
    crumbs={ breadcrumbTrail( '/elsewhere/flight' ) }
  />
);
export default FlightPage;
