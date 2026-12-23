import React from 'react';
import PageMeta from '../../components/PageMeta';
import Breadcrumbs from '../../components/Breadcrumbs';
import RotatingHero from '../../components/RotatingHero';
import { homeHeroWords } from '../../lib/publicHeroRotation';
import PolicyDetails from '../../components/public/PolicyDetails';
import ActionLink from '../../components/ui/ActionLink';
import { WHATSAPP_CONTACT_URL } from '../../config/share';
import HospitalAssistanceKnowledge from '../../components/public/HospitalAssistanceKnowledge';
import { productPolicyCopy } from '../../content/productCommerce';

const CYCLE_WORDS = homeHeroWords( ['appointments', 'coordination', 'journeys', 'care'] );
const AROGYA_YATRA_POLICY = productPolicyCopy( 'elsewhere-arogya-yatra', 'Arogya Yatra' );

/** Hospital assistance information. Requests go to the team on WhatsApp; hospital acceptance follows team review. */
export default function ArogyaYatraPage (): React.ReactElement {
  return <>
    <PageMeta title="Arogya Yatra — hospital requests and medical travel"
      description="Request hospital appointment assistance with Arogya Yatra by WECARE.DIGITAL. Name your preferred hospital or ask for help choosing, with medical travel coordination subject to confirmation."
      path="/elsewhere/arogya-yatra/" />
    <RotatingHero mobileFoundation ariaLabel="Arogya Yatra" badgeLabel="Arogya Yatra by WECARE.DIGITAL"
      frame="Arogya Yatra" words={ CYCLE_WORDS }
      sub="Hospital appointment assistance and related medical travel, wherever you need care">
      <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: 'Arogya Yatra' } ] } />
      <section className="ay-layout" aria-label="Hospital assistance request and service information">
        <div className="ay-form">
          <h2>Ask about hospital assistance</h2>
          <p>Message the WECARE team on WhatsApp with the hospital, city and preferred date. The team reviews the request and replies with next steps.</p>
          <ActionLink variant="primary" href={ WHATSAPP_CONTACT_URL } target="_blank">Message us on WhatsApp</ActionLink>
        </div>
        <HospitalAssistanceKnowledge />
      </section>
      <div className="ay-policies"><PolicyDetails shipping={ AROGYA_YATRA_POLICY.shipping } returns={ AROGYA_YATRA_POLICY.returns }
        refunds={ AROGYA_YATRA_POLICY.refunds } disclaimer={ AROGYA_YATRA_POLICY.disclaimer } /></div>
      <style jsx>{`
        .ay-layout{display:grid;grid-template-columns:minmax(0,var(--public-task-measure)) minmax(0,340px);gap:48px;align-items:start;max-width:100%;min-width:0}
        .ay-form{min-width:0}
        .ay-policies{width:min(100%,var(--public-task-measure));min-width:0;margin-top:28px}
        @media(max-width:899px){.ay-layout{grid-template-columns:minmax(0,1fr);gap:12px}}
      `}</style>
    </RotatingHero>
  </>;
}
