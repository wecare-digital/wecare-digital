import React from 'react';
import PageMeta from '../../components/PageMeta';
import Breadcrumbs from '../../components/Breadcrumbs';
import RotatingHero from '../../components/RotatingHero';
import { homeHeroWords } from '../../lib/publicHeroRotation';
import PolicyDetails from '../../components/public/PolicyDetails';
import HospitalAssistanceKnowledge from '../../components/public/HospitalAssistanceKnowledge';
import { productPolicyCopy } from '../../content/productCommerce';

const CYCLE_WORDS = homeHeroWords( ['information', 'records', 'support'] );
const AROGYA_YATRA_POLICY = productPolicyCopy( 'elsewhere-arogya-yatra', 'Arogya Yatra' );

export default function ArogyaYatraPage (): React.ReactElement {
  return <>
    <PageMeta title="Arogya Yatra — previous requests"
      description="Arogya Yatra booking has closed. Find guidance for previous requests."
      path="/elsewhere/arogya-yatra/" />
    <RotatingHero mobileFoundation ariaLabel="Arogya Yatra" badgeLabel="Arogya Yatra by WECARE.DIGITAL"
      frame="Arogya Yatra" words={ CYCLE_WORDS }
      sub="Information for people who submitted a request">
      <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: 'Arogya Yatra' } ] } />
      <section className="ay-layout" aria-label="Previous requests">
        <div className="ay-notice"><p role="status">Arogya Yatra booking has closed. We no longer accept new appointment requests.</p></div>
        <HospitalAssistanceKnowledge />
      </section>
      <div className="ay-policies"><PolicyDetails shipping={ AROGYA_YATRA_POLICY.shipping } returns={ AROGYA_YATRA_POLICY.returns }
        refunds={ AROGYA_YATRA_POLICY.refunds } disclaimer={ AROGYA_YATRA_POLICY.disclaimer } /></div>
      <style jsx>{`
        .ay-layout{display:grid;grid-template-columns:minmax(0,var(--public-task-measure)) minmax(0,340px);gap:48px;align-items:start;max-width:100%;min-width:0}
        .ay-notice{min-width:0}
        .ay-policies{width:min(100%,var(--public-task-measure));min-width:0;margin-top:28px}
        @media(max-width:899px){.ay-layout{grid-template-columns:minmax(0,1fr);gap:12px}}
      `}</style>
    </RotatingHero>
  </>;
}
