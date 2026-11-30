/**
 * Green Ledger free energy saving calculator (GL-S01), public page.
 *
 * Browser only: no login, no server call, no storage. The calculation, report and exports live in
 * src/lib/greenLedger and src/components/greenLedger. This file is only the page shell.
 *
 * ROUTING: _app.tsx keeps an EXACT-MATCH public route allowlist. '/atmos/green-ledger/energy-calculator'
 * is registered in PUBLIC_PAGE_META there, in scripts/generate-public-pages.js (which writes
 * config/public-pages.json) and in scripts/generate-sitemap.js. Without the _app.tsx entry this page
 * would render an empty body with HTTP 200. next.config.js sets trailingSlash, so the URL ends in a slash.
 *
 * PRODUCT NAME: pending owner decision (OQ-2). It comes from one constant, src/lib/greenLedger/productName.ts.
 *
 * Shell follows nano-climate.tsx: own <main>, shared RotatingHero (which owns the single h1 and
 * respects prefers-reduced-motion), PageMeta. Page classes are gl- prefixed. The rotating words reuse
 * existing tint and dot pairs from the Nano Climate page and name only what the tool does today.
 * Emissions are deliberately not named: they are UNKNOWN until a reviewed factor exists.
 */
import React from 'react';
import PageMeta from '../../../components/PageMeta';
import Breadcrumbs from '../../../components/Breadcrumbs';
import RotatingHero from '../../../components/RotatingHero';
import EnergyCalculator from '../../../components/greenLedger/EnergyCalculator';
import { PRODUCT_NAME } from '../../../lib/greenLedger/productName';

const WORDS = [
  { word: 'Saving', tint: '#e0f7c8', dot: '#3da35a' },
  { word: 'Cost', tint: '#dbeafe', dot: '#2563eb' },
  { word: 'Payback', tint: '#ede9fe', dot: '#9849e8' },
  { word: 'NPV', tint: '#fef9c3', dot: '#ca8a04' },
];

const TITLE = `${ PRODUCT_NAME } energy saving calculator | WECARE.DIGITAL`;
const DESCRIPTION = `Free energy saving estimate for a plant measure. Enter before and after energy use and price to see yearly saving, payback and NPV with every step shown. Runs in your browser, no login.`;

const jsonLd = (): Record<string, unknown>[] => [
  {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': 'https://wecare.digital/atmos/green-ledger/energy-calculator/#webapp',
    name: `${ PRODUCT_NAME } energy saving calculator`,
    url: 'https://wecare.digital/atmos/green-ledger/energy-calculator/',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web Browser',
    description: DESCRIPTION,
    inLanguage: 'en-IN',
    isAccessibleForFree: true,
    provider: { '@id': 'https://wecare.digital/#organization' },
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
  },
];

const EnergyCalculatorPage: React.FC = () => (
  <>
    <PageMeta title={ TITLE } description={ DESCRIPTION } path="/atmos/green-ledger/energy-calculator/" jsonLd={ jsonLd() } />
    <main className="gl-page">
      <RotatingHero
        insideMain
        mobileFoundation
        ariaLabel={ `${ PRODUCT_NAME } energy saving calculator` }
        badgeLabel={ `${ PRODUCT_NAME } by WECARE.DIGITAL` }
        frame="Factory energy"
        words={ WORDS }
        sub="A free estimate from the figures you enter. It runs in your browser, with no login."
      >
        <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: PRODUCT_NAME, href: '/atmos/green-ledger/' }, { label: 'Energy calculator' } ] } />
      </RotatingHero>
      <EnergyCalculator />
    </main>
  </>
);

export default EnergyCalculatorPage;
