/**
 * Green Ledger Permit and renewal tracker (GL-S03, GL-S04), public page.
 *
 * Browser only: no login, no server call, no storage. The data model, derivations and exports live in
 * src/lib/greenLedger/permits.ts and the form and report in src/components/greenLedger/PermitTracker.tsx.
 * This file is only the page shell.
 *
 * ROUTING: _app.tsx keeps an EXACT-MATCH public route allowlist. '/atmos/green-ledger/permit-tracker'
 * is registered in PUBLIC_PAGE_META there, in scripts/generate-public-pages.js (which writes
 * config/public-pages.json), in scripts/generate-sitemap.js and in src/content/breadcrumbTrails.ts.
 * Without the _app.tsx entry this page would render an empty body with HTTP 200.
 *
 * WORDING: this is the user's own record. The page never says a permit is valid, renewed or accepted by any
 * authority, and carries no limits, validity periods or renewal rules. Every figure comes from the user.
 */
import React from 'react';
import PageMeta from '../../../components/PageMeta';
import Breadcrumbs from '../../../components/Breadcrumbs';
import RotatingHero from '../../../components/RotatingHero';
import PermitTracker from '../../../components/greenLedger/PermitTracker';
import { PRODUCT_NAME } from '../../../lib/greenLedger/productName';

const WORDS = [
  { word: 'Permits', tint: '#e0f7c8', dot: '#3da35a' },
  { word: 'Renewals', tint: '#dbeafe', dot: '#2563eb' },
  { word: 'Limits', tint: '#ede9fe', dot: '#9849e8' },
  { word: 'Reminders', tint: '#fef9c3', dot: '#ca8a04' },
];

const TITLE = `${ PRODUCT_NAME } Permit tracker | WECARE.DIGITAL`;
const DESCRIPTION = `Free register for your permits, limits and renewal dates. Enter the dates and limits from your own permits and see what is due or unknown. Runs in your browser, no login, no limits supplied.`;

const jsonLd = (): Record<string, unknown>[] => [
  {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': 'https://wecare.digital/atmos/green-ledger/permit-tracker/#webapp',
    name: `${ PRODUCT_NAME } Permit tracker`,
    url: 'https://wecare.digital/atmos/green-ledger/permit-tracker/',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web Browser',
    description: DESCRIPTION,
    inLanguage: 'en-IN',
    isAccessibleForFree: true,
    provider: { '@id': 'https://wecare.digital/#organization' },
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
  },
];

const PermitTrackerPage: React.FC = () => (
  <>
    <PageMeta title={ TITLE } description={ DESCRIPTION } path="/atmos/green-ledger/permit-tracker/" jsonLd={ jsonLd() } />
    <main className="gl-page">
      <RotatingHero
        insideMain
        mobileFoundation
        ariaLabel={ `${ PRODUCT_NAME } Permit tracker` }
        badgeLabel={ `${ PRODUCT_NAME } by WECARE.DIGITAL` }
        frame="Your permits and renewal dates"
        words={ WORDS }
        sub="A free register built from the dates and limits you enter. It runs in your browser, with no login."
      >
        <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: PRODUCT_NAME, href: '/atmos/green-ledger/' }, { label: 'Permit tracker' } ] } />
      </RotatingHero>
      <PermitTracker />
    </main>
  </>
);

export default PermitTrackerPage;
