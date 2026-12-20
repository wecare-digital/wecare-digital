import CatalogueEstimate from '../../components/CatalogueEstimate';
import React from 'react';
import ProductPage from '../../components/ProductPage';
import { breadcrumbTrail } from '../../content/breadcrumbTrails';
import { productChildByPath } from '../../content/productChildren';
import MetaCatalogView from '../../components/MetaCatalogView';

const child = productChildByPath( '/aastha/panchang/' );

const PanchangPage: React.FC = () => (
  <>
    <MetaCatalogView
      productId="native:aastha-panchang"
      variantId="2b1655cf-198a-438d-93b6-c57612b819b6"
      name="Panchang"
      value={ 99 }
    />
    <ProductPage
      mobileFoundation
      afterHero={ <CatalogueEstimate slug="aastha-panchang" sku="2b1655cf-198a-438d-93b6-c57612b819b6" label="Panchang service" /> }
    product={ child.product }
    canonicalPath={ child.path }
    crumbs={ breadcrumbTrail( '/aastha/panchang' ) }
    />
  </>
);

export default PanchangPage;
