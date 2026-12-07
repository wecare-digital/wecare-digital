import Head from 'next/head';
import React from 'react';
import PageShell from './PageShell';
import RotatingHero from '../RotatingHero';
import { PUBLIC_TASK_HERO_WORDS } from '../../lib/publicHeroRotation';

interface UpcomingProductPageProps {
  name: string;
  path: '/udyam-bids/' | '/get-kosh/';
  description: string;
  subject: string;
}

// A holding destination, not an advertised or operational product. Use the existing public
// hero and shell; no offers, checkout, financial data, tender feeds or launch-date claims.
export default function UpcomingProductPage( { name, path, description }: UpcomingProductPageProps ) {
  return (
    <>
      <PageShell title={ name } canonical={ path } description={ description } />
      <Head><meta name="robots" content="noindex, follow" /></Head>
      <RotatingHero
        badgeLabel={ `${name} by WECARE.DIGITAL` }
        ariaLabel={ name }
        frame={ `${name} — Not launched` }
        decorativeRotation
        words={ PUBLIC_TASK_HERO_WORDS[path] }
        sub={ description }
        mobileFoundation
      />
    </>
  );
}
