import React from 'react';
import PageMeta from '../components/PageMeta';
import Breadcrumbs from '../components/Breadcrumbs';
import RotatingHero, { type CycleWord } from '../components/RotatingHero';
import { homeHeroWords } from '../lib/publicHeroRotation';
import Button from '../components/ui/Button';
import { CONSENT_OPEN_EVENT } from '../lib/consent';
import LegalDocument from '../components/LegalDocument';
import { PRIVACY_SECTIONS, PRIVACY_INTRO } from '../content/legal/privacy';
const CYCLE_WORDS: CycleWord[] = homeHeroWords( ['choice', 'control', 'consent', 'rights'] );

const PrivacyPage: React.FC = () => (
  <>
    <PageMeta
      title="Privacy Policy"
      description="How WECARE.DIGITAL collects, uses, stores, shares and protects personal data — what we collect, why, who it is shared with, how long we keep it, and your rights."
      path="/privacy/"
    />
    <RotatingHero
      ariaLabel="Privacy policy"
      badgeLabel="Privacy Policy — WECARE.DIGITAL"
      frame="Your data, your"
      words={ CYCLE_WORDS }
      sub="What we collect, why we collect it, and how to ask us to change or delete it."
      mobileFoundation
    >
      
      <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: 'Privacy' } ] } />
      <LegalDocument
        sections={ PRIVACY_SECTIONS }
        intro={ PRIVACY_INTRO }
        notice={ <>
          For access, correction or erasure of your personal data, withdrawal of consent
          or a privacy grievance, contact{ ' ' }
          <a href="mailto:one@wecare.digital">one@wecare.digital</a>.
          We may verify your identity or authority before acting on a request.
          { ' ' }
          <Button variant="ghost" size="sm" onClick={ () => window.dispatchEvent( new Event( CONSENT_OPEN_EVENT ) ) }>Cookie settings</Button>
        </> }
      />
    </RotatingHero>
  </>
);

export default PrivacyPage;
