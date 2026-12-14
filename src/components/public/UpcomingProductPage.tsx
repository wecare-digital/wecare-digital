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

// An indexable public information page for an upcoming, not yet operational product.
// Keep the unavailable status; no offers, checkout, financial data, tender feeds or launch-date claims.
export default function UpcomingProductPage( { name, path, description }: UpcomingProductPageProps ) {
  return (
    <>
      <PageShell title={ name } canonical={ path } description={ description } />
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
