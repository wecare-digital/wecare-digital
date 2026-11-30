/**
 * Green Ledger Scope 1 and 2 inventory (GL-S06, Scope 1 and 2 part), public page.
 *
 * Browser only: no login, no server call, no storage. The data model, derivations and exports live in
 * src/lib/greenLedger/scope12.ts and the form and report in src/components/greenLedger/Scope12Inventory.tsx.
 * This file is only the page shell.
 *
 * ROUTING: _app.tsx keeps an EXACT-MATCH public route allowlist. '/atmos/green-ledger/scope-1-2-inventory'
 * is registered in PUBLIC_PAGE_META there, in scripts/generate-public-pages.js (which writes
 * config/public-pages.json), in scripts/generate-sitemap.js and in src/content/breadcrumbTrails.ts.
 * Without the _app.tsx entry this page would render an empty body with HTTP 200.
 *
 * WORDING: this is the user's own record. No emission factor is registered, so every emission figure is UNKNOWN with
 * a reason. The page makes no claim of reporting readiness, offsetting or net results, and supplies no factor or GWP value.
 */
import React from 'react';
import PageMeta from '../../../components/PageMeta';
import Breadcrumbs from '../../../components/Breadcrumbs';
import RotatingHero from '../../../components/RotatingHero';
import Scope12Inventory from '../../../components/greenLedger/Scope12Inventory';
import { PRODUCT_NAME } from '../../../lib/greenLedger/productName';

const WORDS = [
  { word: 'Fuel', tint: '#e0f7c8', dot: '#3da35a' },
  { word: 'Electricity', tint: '#dbeafe', dot: '#2563eb' },
  { word: 'Coverage', tint: '#ede9fe', dot: '#9849e8' },
  { word: 'Gaps', tint: '#fef9c3', dot: '#ca8a04' },
];

const TITLE = `${ PRODUCT_NAME } Scope 1 and 2 inventory | WECARE.DIGITAL`;
const DESCRIPTION = `Free inventory of your fuel and purchased energy data. See what is missing and which days are not covered. Emission figures show UNKNOWN until a reviewed factor is registered. Runs in your browser, no login.`;

const jsonLd = (): Record<string, unknown>[] => [
  {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': 'https://wecare.digital/atmos/green-ledger/scope-1-2-inventory/#webapp',
    name: `${ PRODUCT_NAME } Scope 1 and 2 inventory`,
    url: 'https://wecare.digital/atmos/green-ledger/scope-1-2-inventory/',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web Browser',
    description: DESCRIPTION,
    inLanguage: 'en-IN',
    isAccessibleForFree: true,
    provider: { '@id': 'https://wecare.digital/#organization' },
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
  },
];

const Scope12InventoryPage: React.FC = () => (
  <>
    <PageMeta title={ TITLE } description={ DESCRIPTION } path="/atmos/green-ledger/scope-1-2-inventory/" jsonLd={ jsonLd() } />
    <main className="gl-page">
      <RotatingHero
        insideMain
        mobileFoundation
        ariaLabel={ `${ PRODUCT_NAME } Scope 1 and 2 inventory` }
        badgeLabel={ `${ PRODUCT_NAME } by WECARE.DIGITAL` }
        frame="Your Scope 1 and 2 activity data"
        words={ WORDS }
        sub="A free inventory built from the quantities and dates you enter. It runs in your browser, with no login."
      >
        <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: PRODUCT_NAME, href: '/atmos/green-ledger/' }, { label: 'Scope 1 and 2 inventory' } ] } />
      </RotatingHero>
      <Scope12Inventory />
    </main>
  </>
);

export default Scope12InventoryPage;
