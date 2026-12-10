/**
 * MatterCount cases (free), public page.
 *
 * Browser only: no login, no server call, no storage. The case is a JSON file the user downloads.
 * Logic lives in src/lib/mattercount and src/lib/greenLedger; this file is only the page shell.
 *
 * ROUTING: registered like the other MatterCount tools, in PUBLIC_PAGE_META (_app.tsx),
 * scripts/generate-public-pages.js, scripts/generate-sitemap.js, breadcrumbTrails.ts and
 * publicPolicyDetails.ts. next.config.js sets trailingSlash, so the URL ends in a slash.
 */
import React from 'react';
import PageMeta from '../../../components/PageMeta';
import Breadcrumbs from '../../../components/Breadcrumbs';
import RotatingHero from '../../../components/RotatingHero';
import { homeHeroWords } from '../../../lib/publicHeroRotation';
import CasesWorkspace from '../../../components/mattercount/CasesWorkspace';
import { PRODUCT_NAME } from '../../../lib/greenLedger/productName';

const WORDS = homeHeroWords( [ 'Cases', 'Evidence', 'Checks', 'Versions' ] );
const TITLE = `${ PRODUCT_NAME } cases | WECARE.DIGITAL`;
const DESCRIPTION = `Keep an energy assessment with the documents behind it, mark each figure you checked and save numbered versions. Free, browser-based, no login.`;

const jsonLd = (): Record<string, unknown>[] => [
  {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': 'https://wecare.digital/atmos/mattercount/cases/#webapp',
    name: `${ PRODUCT_NAME } cases`,
    url: 'https://wecare.digital/atmos/mattercount/cases/',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web Browser',
    description: DESCRIPTION,
    inLanguage: 'en-IN',
    isAccessibleForFree: true,
    provider: { '@id': 'https://wecare.digital/#organization' },
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
  },
];

const CasesPage: React.FC = () => (
  <>
    <PageMeta title={ TITLE } description={ DESCRIPTION } path="/atmos/mattercount/cases/" jsonLd={ jsonLd() } />
    <main className="gl-page">
      <RotatingHero
        insideMain
        mobileFoundation
        ariaLabel={ `${ PRODUCT_NAME } cases` }
        badgeLabel={ `${ PRODUCT_NAME } by WECARE.DIGITAL` }
        frame="Energy"
        words={ WORDS }
        sub="Your assessment, the documents behind it and the checks you made. It runs in your browser, with no login."
      >
        <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: PRODUCT_NAME, href: '/atmos/mattercount/' }, { label: 'Cases' } ] } />
      </RotatingHero>
      <CasesWorkspace />
    </main>
  </>
);

export default CasesPage;
