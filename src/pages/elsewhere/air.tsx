import React from 'react';
import ProductPage from '../../components/ProductPage';
import { breadcrumbTrail } from '../../content/breadcrumbTrails';
import { productChildByPath } from '../../content/productChildren';

const child = productChildByPath( '/elsewhere/air/' );

// Same public ProductPage foundation as Trip. Air has no approved sale
// amount or checkout registration yet, so do not borrow Trip's paid identity.
const AirPage: React.FC = () => (
  <ProductPage
    mobileFoundation
    product={ child.product }
    canonicalPath={ child.path }
    crumbs={ breadcrumbTrail( child.path ) }
  />
);

export default AirPage;
