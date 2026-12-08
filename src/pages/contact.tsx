import React from 'react';
import PageShell from '../components/public/PageShell';
import RotatingHero from '../components/RotatingHero';
import { homeHeroWords } from '../lib/publicHeroRotation';
import ContactLocation from '../components/ContactLocation';

/**
 * /contact — the request entry point.
 *
 * "CUSTOMERSERVICE" NAMING REMOVED 2026-09-27 (owner instruction). The word named a portal
 * with no page at any address: the in-repo [retired public path] route went in PR #47 on
 * 2026-09-24 and nothing replaced it. The only [retired public path] route left in the codebase
 * is the ADMIN flow dashboard under /workspace/forms/, which is not a customer
 * destination. This page is where a customer actually starts a request.
 *
 * ROUTING: _app.tsx keeps an EXACT-MATCH public route allowlist. '/contact' must be
 * registered there or this page renders an empty body with HTTP 200 - a 404 that does
 * not look like one. next.config.js also sets trailingSlash, so the URL is /contact/.
 *
 * Note the neighbouring routes this is NOT: [retired public path] is the authenticated CRM
 * contact list and /contact-test is an older public test page. Three similar names,
 * three different things - do not consolidate them without checking the allowlist and
 * the dashboard nav.
 *
 * Four existing request actions rotate using the Home reference; the full contact
 * description still includes review and all existing request capabilities.
 */

// Keep the existing verbs and four slots. Review remains in the page description.
const CYCLE_WORDS = homeHeroWords( ['submit a request', 'amend a request', 'track a request', 'drop documents'] );

const ContactPage: React.FC = () => (
  <>
    <RotatingHero
      ariaLabel="Contact WECARE.DIGITAL"
      badgeLabel="Requests by WECARE.DIGITAL"
      frame="You can"
      words={ CYCLE_WORDS }
      sub="For questions, changes, documents, and follow-ups."
    >
      {/* ContactLocation owns the map and postal address, including the configured
          browser-key path and the keyless fallback. Its styles stay in that component. */}
      {/* Keep the breadcrumb and location in ONE flex child of RotatingHero. If they are
          siblings, the hero's section gap is inserted between them and creates the large
          empty band seen on narrow screens. ContactLocation owns the internal spacing. */}
      <div className="contact-content">
        <PageShell title="Contact" description="Submit a request, amend or track an existing one, drop documents, or leave a review."
          canonical="/contact/" crumbs={ [ { name: 'Home', href: '/' }, { name: 'Contact' } ] } />
        <ContactLocation />
        <section id="accessibility" className="contact-accessibility" aria-labelledby="accessibility-heading">
          <h2 id="accessibility-heading">Accessibility</h2>
          <p>We aim to make our website usable by everyone and are working towards WCAG 2.2 Level AA. We are continuing to review keyboard access, screen-reader use, text resizing and mobile compatibility. We have not yet completed a full conformance assessment.</p>
          <p>If you have difficulty using our website or need information in an accessible format, email <a href="mailto:one@wecare.digital">one@wecare.digital</a>. Please describe the page and the difficulty you encountered, without sharing passwords or verification codes.</p>
        </section>
        <style jsx>{`
          .contact-accessibility{margin-block:32px 0;scroll-margin-block-start:128px;max-inline-size:72ch;color:var(--public-text);overflow-wrap:anywhere}
          .contact-accessibility h2{font-size:var(--public-section-size);line-height:1.3;font-weight:600;margin:0 0 12px}
          .contact-accessibility p{font-size:var(--public-body-size);line-height:var(--public-body-leading);margin:0 0 12px}
          .contact-accessibility a{color:var(--public-forest-ink);text-decoration:underline;text-underline-offset:3px}
          .contact-accessibility a:focus-visible{outline:2px solid var(--public-forest-ink);outline-offset:2px}
          @media(forced-colors:active){.contact-accessibility a:focus-visible{outline-color:Highlight}}
        `}</style>
      </div>

      {/* THE CAPABILITY STRIP LEFT THIS PAGE, at the owner's request. It used to sit here as
          <ContactCapabilities /> - the seven things the arrival map can do - and moved to the
          home page as PlatformCapabilities, which has since been removed as well (there is no
          src/components/PlatformCapabilities.tsx any more).
          This page is better for it: /contact/ is where someone goes to reach us, and a
          seven-item platform showcase underneath the address competed with that job. */}
    </RotatingHero>
  </>
);

export default ContactPage;
