import DocumentPrint from '../../../components/documents/DocumentPrint';
import { palette } from '../../../lib/visaPresentation';
import Head from 'next/head';
import Breadcrumbs from '../../../components/Breadcrumbs';
import React, {useState} from 'react';
import Tabs from '../../../components/ui/Tabs';
import BrandLockup from '../../../components/BrandLockup';
import { PUBLIC_SHELF_CARD_PALETTE } from '../../../lib/publicHeroRotation';
import type { GetStaticPaths, GetStaticProps } from 'next';
import PageMeta from '../../../components/PageMeta';
import { guideReleased } from '../../../config/productCheckout';
import ProductBuyBox from '../../../components/ProductBuyBox';
import products from '../../../content/visaProducts.json';
import officialSources from '../../../content/visaOfficialSources.json';
import styles from '../visa.module.css';

function questionTone(index:number) {
  const {fill,accent}=PUBLIC_SHELF_CARD_PALETTE[index % PUBLIC_SHELF_CARD_PALETTE.length];
  return {'--question-fill':fill,'--question-accent':accent} as React.CSSProperties;
}
type SourceEntry = {sources:{label:string;url:string}[];lastReviewed:string};
type Props = {
  product: typeof products[number];
  tone: typeof PUBLIC_SHELF_CARD_PALETTE[number];
  official: SourceEntry | null;
};
export const getStaticPaths:GetStaticPaths = async () => ({
  paths: products.map(p=>({params:{country:p.slug.slice(5)}})), fallback:false,
});
export const getStaticProps:GetStaticProps<Props> = async ({params}) => {
  const product=products.find(p=>p.slug==='visa-'+params?.country);
  if (!product) return {notFound:true};
  const tone=palette.get(product.code) ?? PUBLIC_SHELF_CARD_PALETTE[0];
  const official=(officialSources as Record<string,SourceEntry>)[product.slug] ?? null;
  if (!official?.sources.length) throw new Error('Missing source for '+product.slug);
  return {props:{product,tone,official}};
};
export default function VisaGuide(props:Props) {
  return <Guide key={props.product.sku} {...props}/>;
}
function Guide({product:p,tone,official}:Props) {
  const name=p.name+' DIY Visa Guide';
  const [type,setType]=useState<'Tourist'|'Work'>('Tourist');
  const description='Compare tourist and work guide options for '+p.name+'. Check official contacts before applying. Guide requirements are pending verification.';
  const released=guideReleased(p.sku);
  const directory='https://www.mea.gov.in/indian-mission-abroad';
  const needsDirectory=official?.sources.some(s=>s.url.startsWith('https://www.mea.gov.in/indian-mission?'))
    && !official.sources.some(s=>s.url===directory);
  return <main data-visa-hero="" className={styles.page}>
    <div className={`${styles.flow} ${styles.country}`}>
    <Head><meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" /></Head>
    <PageMeta title={p.title} description={description} path={p.path} jsonLd={[{
      '@context':'https://schema.org','@type':'Service',name,description,
      url:'https://wecare.digital'+p.path,identifier:p.sku,provider:{'@type':'Organization',name:'WECARE.DIGITAL'},
    },{
      '@context':'https://schema.org','@type':'BreadcrumbList',
      itemListElement:[
        {'@type':'ListItem',position:1,name:'Home',item:'https://wecare.digital/'},
        {'@type':'ListItem',position:2,name:'Visa',item:'https://wecare.digital/elsewhere/visa/'},
        {'@type':'ListItem',position:3,name:p.name,item:'https://wecare.digital'+p.path},
      ],
    }]} />

    <Breadcrumbs backLabel="All destinations" items={[
      {label:'Home',href:'/'},{label:'Visa',href:'/elsewhere/visa/'},{label:p.name}
    ]}/>
    <div><h1>{p.name} <mark style={{background:PUBLIC_SHELF_CARD_PALETTE[3].fill}}>Visa</mark></h1>
      <p data-hero-description="" className={styles.route}>India → {p.name}</p></div>
    <div className={styles.columns}>
    <div className={styles.overview}>
      <section className={styles.offer} style={{'--visa-kit-fill':tone.fill,background:tone.fill,borderColor:tone.accent,'--wc-action-fill':tone.accent} as React.CSSProperties}>
        <div className={styles.row}><BrandLockup compact iconOnly />
          <div><h2>DIY Visa Kit</h2><small data-wc-no-translate="true">SKU {p.sku}</small></div>
        </div>
        <p>Get your guide in Vault via a WhatsApp link after review.</p>
        <ul className={styles.benefits}><li>Document checklist</li><li>Filing instructions</li></ul>
        <p>Guide review pending. Buying the kit does not submit a visa application or guarantee approval.</p>
        <a href="#before-you-apply">Check requirements before ordering</a>
      </section>
      <section style={{'--visa-accent':tone.accent,'--visa-fill':tone.accent==='var(--public-brand-lime)'?'var(--public-action-primary-glyph-fill)':tone.fill} as React.CSSProperties} key={p.sku} className={styles.group} aria-label="Order your guide">
        {released ? <>
        <h2>Choose visa type</h2>
        <Tabs ariaLabel="Visa type" className={styles.visaTabs} activeTab={type}
          items={['Tourist','Work'].map(id=>({id,label:id,tabId:'visa-'+id,panelId:'visa-order'}))}
          onChange={id=>{if(id==='Tourist'||id==='Work')setType(id)}} />
        <div className={styles.payment} id="visa-order" role="tabpanel" aria-labelledby={'visa-'+type}>
        <p data-purpose-check={type}>
          {type==='Work'
            ? 'Before working in '+p.name+', ask which permission covers your duties, employer and dates. Check who must apply and whether you need approval before travel.'
            : 'For a visit to '+p.name+', check entry and transit rules for your passport, residence, route and length of stay.'}
        </p>
        <small>Taxes and charges appear at checkout. Official fees and filing help are separate.</small>
        <ProductBuyBox slug={p.slug} visaType={type} displayPrice="₹899" />
        </div></> : <p>Ordering is temporarily unavailable.</p>}
      </section>
    </div>
    <div className={styles.guidance}>
    <section className={styles.apply} aria-labelledby="before-you-apply">
      <h2 id="before-you-apply">Before you apply</h2>
      <p>Requirements for {p.name} are pending verification. No reviewer or review date is available for this guide. Confirm eligibility with the immigration authority for your nationality, residence, travel purpose and itinerary.</p>
      <details className={styles.fold} style={questionTone(0)}>
        <summary>Which documents may be required?</summary>
        <ul><li>Travel document and validity requirements depend on the rules for {p.name}.</li><li>The authority may request recent photographs and proof of travel dates.</li><li>Depending on the trip, it may also request proof of funds, accommodation details or an invitation.</li></ul>
        {p.code!=='SG' && p.question && <p><strong>Trip details to consider</strong> {p.question}</p>}
        <p>Your itinerary and circumstances may affect the document list. Confirm it with the relevant authority before applying.</p>
      </details>
      <details className={styles.fold} style={questionTone(1)}>
        <summary>What are the fees and processing times?</summary>
        <p>The guide price excludes official fees. Current fees and processing times for {p.name} are unverified. Check with the authority before paying or booking travel.</p>
      </details>
      <details className={styles.fold} style={questionTone(2)}>
        <summary>Where can an application be submitted?</summary>
        <p>The submission method for {p.name} is unverified. The relevant authority can confirm where to apply based on your place of residence and purpose of travel.</p>
        {official&&<section className={`${styles.group} ${styles.sources}`} aria-label="Official sources">
          <h2>Official sources</h2>
          {official.sources.some(s=>s.url.startsWith('https://home-affairs.ec.europa.eu/'))&&
            <p>For a short visit across several Schengen countries, compare the purpose and length of each stay. Check which consulate handles your itinerary. Confirm work permission separately.</p>}
          {official.sources.some(s=>s.label.includes('territorial enquiries'))&&
            <p>These contacts are for referrals. Ask about {p.name} by name, including any stop on the mainland.</p>}
          <p>Confirm entry and work conditions for your passport, travel dates and route. A diplomatic contact can help identify the issuing authority. Territories may have separate rules.</p>
          {official.sources.some(s=>s.url.includes('/foreign-travel-advice/'))&&<p>UK travel advice is for British passport holders. It does not establish eligibility for Indian passport holders.</p>}
          <ul>{official.sources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}<span className={styles.hidden}> (opens in a new tab)</span></a></li>)}</ul>
          {needsDirectory && <p>If the mission page does not open, search for {p.name} in the <a href={directory}>Indian missions directory</a>.</p>}
          {official.sources.some(s=>s.url.startsWith('https://idprotocolmea.gov.in/'))&&<p>If the directory asks for validation, use the separate Indian mission reference for contact help. Only the destination authority can confirm entry rules.</p>}
          <small>{`Official links only. Last reviewed ${official.lastReviewed}. Check the official source for current rules.`}</small>
        </section>}
      </details>
      <details className={styles.fold} style={questionTone(3)}>
        <summary>Is filing included in the kit?</summary>
        <p>No. The kit includes a checklist and instructions for self-filing. Assisted filing costs extra.</p>
      </details>
      <details className={styles.fold} style={questionTone(4)}>
        <summary>How is the guide delivered?</summary>
        <p>After review, you receive a WhatsApp link to open your {p.name} {type.toLowerCase()} guide in Vault.</p>
      </details>
      <DocumentPrint title={p.name+' · '+type.toLowerCase()+' visa'} category="TRAVEL PLANNING"
        action="Print visa questions" heading="Questions for the issuing authority"
        notice="Planning worksheet only. Confirm current requirements with the issuing authority before applying."
        questions={[
          {label:'Which '+type.toLowerCase()+' route applies to my passport, residence and travel dates?'},
          {label:type==='Work'?'What evidence must my employer and I provide?':'Which documents should I prepare for my itinerary?'},
          {label:'Where and how should I submit my application?'},
          {label:'What fees apply and how long does processing take?'},
          {label:type==='Work'?'When may I start work and what restrictions apply?':'What entry, stay and transit conditions should I check?'},
        ]}/>
    </section>
    </div>
    </div>
    </div>
  </main>;
}
