import React, { useEffect, useRef, useState } from 'react';
import RotatingHero from '../components/RotatingHero';
import PageShell from '../components/public/PageShell';
import ActionLink from '../components/ui/ActionLink';
import Button from '../components/ui/Button';
import Select from '../components/ui/Select';
import TextField from '../components/ui/TextField';
import { whatsappKeywordLink } from '../config/whatsappServiceEntries';
import { EMPTY_STUDIO_BRIEF, formatBharatStudioBrief, STUDIO_SERVICES, STUDIO_BUDGETS, STUDIO_TIMELINES, type StudioBrief } from '../lib/bharatStudioBrief';

const OPTIONS = (values: readonly string[]) => values.map(value => ({ value, label: value }));
const SERVICES = [
  { title: 'Branding & design', description: 'Brand identity, visual systems and digital experiences.' },
  { title: 'Custom software', description: 'Websites, apps, portals and business tools.' },
  { title: 'AI & automation', description: 'Workflows, integrations and intelligent assistants.' },
  { title: 'Cloud & integrations', description: 'Connected systems and deployment support.' },
];

export default function BharatStudioPage() {
  const [brief, setBrief] = useState<StudioBrief>(EMPTY_STUDIO_BRIEF);
  const [review, setReview] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const inquiryHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);
  const change = (key: keyof StudioBrief, value: string) => setBrief(current => ({ ...current, [key]: value }));
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAttempted(true);
    const message = formatBharatStudioBrief(brief);
    if (message) setReview(message);
  };
  const edit = () => { setReview(null); inquiryHeading.current?.focus(); };
  return (
    <RotatingHero ariaLabel="Bharat Studio" badgeLabel="Bharat Studio by WECARE.DIGITAL"
      frame="Build what your business needs." words={[]}
      sub="Branding, custom software and AI-enabled workflows, designed around your business."
      mobileFoundation>
      <div className="studio-content">
        <PageShell title="Bharat Studio — Branding & custom software" description="Branding, custom software development, AI automation and cloud integrations, tailored to your business." canonical="/bharat-studio/"
          crumbs={[{ name: 'Home', href: '/' }, { name: 'Shop', href: '/shop/' }, { name: 'Bharat Studio' }]} />
        <ActionLink href="#studio-inquiry" variant="primary" arrow={false}>Start a project</ActionLink>
        <section aria-labelledby="studio-services">
          <h2 id="studio-services">What we build</h2>
          <ul className="studio-services">
            {SERVICES.map(service => <li key={service.title}><h3>{service.title}</h3><p>{service.description}</p></li>)}
          </ul>
        </section>
        <section aria-labelledby="studio-process">
          <h2 id="studio-process">How it works</h2>
          <ol className="studio-steps">
            <li>Share your requirements.</li>
            <li>Discuss scope and receive a proposal.</li>
            <li>Approve scope, price and timeline before work starts.</li>
            <li>Build, review and hand over.</li>
          </ol>
        </section>
        <section id="studio-inquiry" className="studio-inquiry" aria-labelledby="studio-inquiry-title" data-public-task-frame="idle">
          <h2 id="studio-inquiry-title" ref={inquiryHeading} tabIndex={-1}>Tell us about your project</h2>
          <p>Share your requirements; pricing is confirmed after scope review.</p>
          {review === null ? (
            <form onSubmit={submit} className="studio-form">
              <Select label="What do you need?" value={brief.service} options={OPTIONS(STUDIO_SERVICES)} onChange={value => change('service', value)}
                placeholder="Choose a service" required invalid={attempted && !brief.service} />
              <TextField label="Business or project name" value={brief.business} onChange={value => change('business', value)}
                required maxLength={100} autoComplete="organization" error={attempted && !brief.business.trim() ? 'Enter a business or project name.' : undefined} />
              <div className="public-outlined-field" data-public-integrated-field="">
                <label htmlFor="studio-brief">Project requirements</label>
                <textarea id="studio-brief" data-public-form-field="" value={brief.brief} onChange={event => change('brief', event.currentTarget.value)}
                  required maxLength={500} rows={4} placeholder="What do you want to build?" aria-invalid={attempted && !brief.brief.trim() ? true : undefined} aria-describedby="studio-privacy" />
              </div>
              <Select label="Budget range (optional)" value={brief.budget} options={OPTIONS(STUDIO_BUDGETS)} onChange={value => change('budget', value)} />
              <Select label="Preferred timeline (optional)" value={brief.timeline} options={OPTIONS(STUDIO_TIMELINES)} onChange={value => change('timeline', value)} />
              <p id="studio-privacy">Do not include passwords, payment details or confidential documents.</p>
              {attempted && !formatBharatStudioBrief(brief) && <p role="alert">Choose a service and enter a valid business name and project brief.</p>}
              <Button type="submit" variant="primary" glyph={false}>Review project brief</Button>
            </form>
          ) : (
            <div className="studio-review" aria-live="polite">
              <h3 ref={reviewHeading} tabIndex={-1}>Review your project brief</h3>
              <p className="studio-summary">{review}</p>
              <p>Continue to the WECARE.DIGITAL WhatsApp conversation to send your brief. Nothing is sent until you choose to send the message there.</p>
              <div className="studio-actions">
                <ActionLink href={whatsappKeywordLink(review)} target="_blank" variant="primary" arrow={false}>Continue on WhatsApp</ActionLink>
                <Button type="button" variant="secondary" glyph={false} onClick={edit}>Edit brief</Button>
              </div>
            </div>
          )}
        </section>
      </div>
      <style jsx>{`
        .studio-content{display:grid;gap:var(--public-section-gap,32px);width:100%;max-width:var(--public-reading-max,720px);min-width:0;color:var(--public-body);overflow-wrap:anywhere}
        .studio-content h2{font-size:var(--public-section-title-size,24px);color:var(--public-heading);line-height:1.2;margin:0 0 12px}
        .studio-content h3{font-size:var(--public-feature-heading-size,20px);line-height:1.3;color:var(--public-heading);margin:0 0 6px}
        .studio-content p,.studio-steps{font-size:var(--public-body-size,16px);line-height:var(--public-body-leading,1.5);margin:0}
        .studio-services{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px}
        .studio-services li{border:1px solid var(--public-border,#e5e7eb);border-radius:13px;padding:16px;min-width:0}
        .studio-steps{padding-inline-start:24px}.studio-steps li{padding-block:5px}
        .studio-inquiry{min-width:0;scroll-margin-top:96px}
        .studio-inquiry>p{margin-bottom:16px}
        .studio-form,.studio-review{display:grid;gap:14px;min-width:0}
        .studio-form :global(.ui-select),.studio-form :global(.public-outlined-field){min-width:0;max-width:100%}
        .studio-form textarea{box-sizing:border-box;inline-size:100%;min-inline-size:0;resize:vertical}
        .studio-summary{white-space:pre-wrap;overflow-wrap:anywhere}
        .studio-actions{display:flex;flex-wrap:wrap;gap:12px;min-width:0}
        .studio-content :global([data-wc-action]){max-width:100%;white-space:normal}
        .studio-content>:global([data-wc-action]){justify-self:start}
      `}</style>
    </RotatingHero>
  );
}
