/**
 * Green Ledger CBAM supplier pack (GL-S02), public page.
 *
 * Browser only: no login, no server call, no storage. The data model, checklist and exports live in
 * src/lib/greenLedger/cbam.ts and the form and report in src/components/greenLedger/CbamPack.tsx.
 * This file is only the page shell.
 *
 * ROUTING: _app.tsx keeps an EXACT-MATCH public route allowlist. '/atmos/green-ledger/cbam-supplier-pack'
 * is registered in PUBLIC_PAGE_META there, in scripts/generate-public-pages.js (which writes
 * config/public-pages.json), in scripts/generate-sitemap.js and in src/content/breadcrumbTrails.ts.
 * Without the _app.tsx entry this page would render an empty body with HTTP 200.
 *
 * WORDING: this is preparation support for the exporter. The page never says the data is accepted, checked or
 * endorsed by the EU or anyone else, and carries no default values or emission factors.
 */
import React from 'react';
import PageMeta from '../../../components/PageMeta';
import Breadcrumbs from '../../../components/Breadcrumbs';
import RotatingHero from '../../../components/RotatingHero';
import CbamPack from '../../../components/greenLedger/CbamPack';
import { PRODUCT_NAME } from '../../../lib/greenLedger/productName';

const WORDS = [
  { word: 'Installation', tint: '#e0f7c8', dot: '#3da35a' },
  { word: 'Products', tint: '#dbeafe', dot: '#2563eb' },
  { word: 'Energy', tint: '#ede9fe', dot: '#9849e8' },
  { word: 'Checklist', tint: '#fef9c3', dot: '#ca8a04' },
];

const TITLE = `${ PRODUCT_NAME } CBAM supplier pack | WECARE.DIGITAL`;
const DESCRIPTION = `Free draft data list for exporters to EU buyers. Enter installation, product, energy and precursor data and see what is still missing. Runs in your browser, no login, no emission figures.`;

const jsonLd = (): Record<string, unknown>[] => [
  {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': 'https://wecare.digital/atmos/green-ledger/cbam-supplier-pack/#webapp',
    name: `${ PRODUCT_NAME } CBAM supplier pack`,
    url: 'https://wecare.digital/atmos/green-ledger/cbam-supplier-pack/',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web Browser',
    description: DESCRIPTION,
    inLanguage: 'en-IN',
    isAccessibleForFree: true,
    provider: { '@id': 'https://wecare.digital/#organization' },
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
  },
];

const CbamSupplierPackPage: React.FC = () => (
  <>
    <PageMeta title={ TITLE } description={ DESCRIPTION } path="/atmos/green-ledger/cbam-supplier-pack/" jsonLd={ jsonLd() } />
    <main className="gl-page">
      <RotatingHero
        insideMain
        mobileFoundation
        ariaLabel={ `${ PRODUCT_NAME } CBAM supplier pack` }
        badgeLabel={ `${ PRODUCT_NAME } by WECARE.DIGITAL` }
        frame="CBAM data for your EU buyer"
        words={ WORDS }
        sub="A free draft data list from the figures you enter. It runs in your browser, with no login."
      >
        <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: PRODUCT_NAME, href: '/atmos/green-ledger/' }, { label: 'CBAM supplier pack' } ] } />
      </RotatingHero>
      <CbamPack />
    </main>
  </>
);

export default CbamSupplierPackPage;
