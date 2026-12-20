import Head from 'next/head';
import DateField from '../../../components/ui/DateField';
import Button from '../../../components/ui/Button';
import Select from '../../../components/ui/Select';
import { whatsappKeywordLink } from '../../../config/whatsappServiceEntries';
import PolicyDetails from '../../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../../content/productCommerce';
import Link from 'next/link';
import React, {useState} from 'react';
import Tabs from '../../../components/ui/Tabs';
import BrandLockup from '../../../components/BrandLockup';
import { PUBLIC_SHELF_CARD_PALETTE } from '../../../lib/publicHeroRotation';
import type { GetStaticPaths, GetStaticProps } from 'next';
import PageMeta from '../../../components/PageMeta';
import { guideReleased, PRODUCT_CHECKOUT } from '../../../config/productCheckout';
import ProductBuyBox from '../../../components/ProductBuyBox';
import products from '../../../content/visaProducts.json';
import officialSources from '../../../content/visaOfficialSources.json';
import styles from '../visa.module.css';

// Destinations with transit-hub content. Only Singapore has it today: its catalogue question covers Changi transit.
const TRANSIT_HUBS: Record<string,{hub:string}> = { SG:{hub:'Changi'} };
type Props = { product: typeof products[number] };
export const getStaticPaths:GetStaticPaths = async () => ({
  paths: products.map(p=>({params:{country:p.slug.slice(5)}})), fallback:false,
});
export const getStaticProps:GetStaticProps<Props> = async ({params}) => {
  const product=products.find(p=>p.slug==='visa-'+params?.country);
  return product ? {props:{product}} : {notFound:true};
};
export default function VisaGuide({product}:Props) {
  return <Guide key={product.sku} product={product}/>;
}
function Guide({product:p}:Props) {
  const name=p.name+' DIY Visa Guide';
  const [type,setType]=useState<'Tourist'|'Work'|''>('');
  const description='Choose a tourist or work guide for '+p.name+'. Receive your reviewed document checklist and filing instructions through Vault.';
  const [passport,setPassport]=useState('India');
  const [residence,setResidence]=useState('India');
  const [purpose,setPurpose]=useState('');
  const [date,setDate]=useState('');
  const [quoteOpen,setQuoteOpen]=useState(false);
  const countries=products.map(({name:value})=>({label:value,value})).sort((a,b)=>a.label.localeCompare(b.label));
  const tripPurpose=purpose || (type==='Work'?'Work':'Tourism');
  const enquiry=['Please quote for visa form filling for '+p.name+' ('+p.sku+').',
    'Passport country: '+passport,'Residence: '+residence,'Purpose: '+tripPurpose,
    date?'Travel date: '+date:''].filter(Boolean).join('\n');
  const released=guideReleased(p.sku);
  const price=PRODUCT_CHECKOUT[p.slug]?.formattedPrice;
  const transit=TRANSIT_HUBS[p.code];
  const availability=whatsappKeywordLink('Please confirm availability of the DIY visa guide for '+p.name+' ('+p.sku+').');
  const amber=PUBLIC_SHELF_CARD_PALETTE[0];
  const official=(officialSources as Record<string,{sources:{label:string;url:string}[];lastReviewed:string}>)[p.slug];
  return <main className={styles.page}>
    <div className={`${styles.flow} ${styles.country}`}>
    <Head><meta name="robots" content="noindex, follow" /></Head>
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

    <nav aria-label="Breadcrumb" className={styles.trail}><Link href="/elsewhere/visa/">← All destinations</Link></nav>
    <div><h1>{p.name} <mark style={{background:PUBLIC_SHELF_CARD_PALETTE[3].fill}}>Visa</mark></h1>
      <p>India → {p.name}</p></div>
    <div className={styles.overview}>
      <section className={styles.offer} style={{background:amber.fill,borderColor:amber.accent,'--wc-action-fill':amber.accent} as React.CSSProperties}>
        <div className={styles.row}><BrandLockup compact iconOnly />
          <div><h2>DIY Visa Kit</h2><small data-wc-no-translate="true">SKU {p.sku}</small></div>
          {price && <strong>{price}</strong>}
        </div>
        <p>Personalised PDF via WhatsApp</p>
        <ul className={styles.benefits}><li>Document checklist and filing steps</li><li>Official fee and timing guidance</li></ul>
      </section>
      <section style={{'--visa-accent':amber.accent,'--visa-fill':amber.fill} as React.CSSProperties} key={p.sku} className={styles.group} aria-label="Order your guide">
        {released ? <>
        <h2>Choose visa type</h2>
        <Tabs ariaLabel="Visa type" className={styles.visaTabs} activeTab={type}
          items={['Tourist','Work'].map(id=>({id,label:id,tabId:'visa-'+id,panelId:'visa-order'}))}
          onChange={id=>{if(id==='Tourist'||id==='Work')setType(id)}} />
        <div className={styles.payment} id="visa-order" role="tabpanel" aria-labelledby={type?'visa-'+type:undefined} aria-label={type?undefined:'Choose visa type'}>
        <small>Base price only. Checkout shows the total with taxes and charges before payment. Official fees and filing help are separate.</small>
        <ProductBuyBox slug={p.slug} visaType={type} />
        </div></> : <div className={styles.payment}>
          <small className={styles.taxNote}>Taxes, official fees and filing help are extra.</small>
          <p className={styles.status}><strong>Enquiries only</strong></p>
          <a className={styles.availability} data-wc-action="primary" data-wc-action-arrow="" href={availability} target="_blank" rel="noopener noreferrer">Check availability</a>
        </div>}
      </section>
    </div>
    <section className={styles.help} aria-labelledby="filing-help">
      <h2 id="filing-help">Need form filling help?</h2>
      <p>Quoted separately</p>
      <Button variant="bare" type="button" className={styles.linkAction} aria-expanded={quoteOpen} aria-controls="quote-fields" onClick={()=>setQuoteOpen(open=>!open)}>Request a quote →</Button>
      {quoteOpen && <div className={styles.fields} id="quote-fields">
        <Select label="Passport country" options={countries} value={passport} onChange={setPassport}/>
        <Select label="Country of residence" options={countries} value={residence} onChange={setResidence}/>
        <Select label="Purpose" options={['Tourism','Business visit','Transit','Study','Work','Other'].map(value=>({label:value,value}))} value={tripPurpose} onChange={setPurpose}/>
        <DateField label="Travel date (optional)" value={date} onChange={setDate}/>
        <p>Review your enquiry in WhatsApp before sending.</p>
        <a href={whatsappKeywordLink(enquiry)} target="_blank" rel="noopener noreferrer">Open WhatsApp →</a>
      </div>}
    </section>
    <section className={styles.apply} aria-labelledby="before-you-apply">
      <h2 id="before-you-apply">Before you apply</h2>
      <details className={styles.fold}>
        <summary>Documents to prepare</summary>
        <ul><li>A passport valid for your whole stay. Check the validity rule for {p.name}.</li><li>Recent photographs and proof of your travel dates.</li><li>Proof of funds and accommodation or an invitation, where requested.</li></ul>
        <p>Your guide lists exactly what applies to your passport and travel plans.</p>
      </details>
      <details className={styles.fold}>
        <summary>Fees and processing time</summary>
        <p>Official fees and processing times for {p.name} vary by visa type, nationality and season. They are set by the authority and are not included in the guide price. Your guide confirms the current fee and timing guidance.</p>
      </details>
      <details className={styles.fold}>
        <summary>Where to submit</summary>
        <p>Your guide names the official channel to apply for {p.name}, such as an online portal, an embassy or consulate, or a visa centre, and walks you through the filing steps.</p>
      </details>
    </section>
    {transit && <section className={styles.transit} aria-labelledby="transit-hub">
      <h2 id="transit-hub">Transiting through {transit.hub}?</h2>
      <p>{p.question}</p>
    </section>}
    {official&&<section className={`${styles.group} ${styles.sources}`} aria-label="Official sources">
      <h2>Official sources</h2>
      <ul>{official.sources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}<span className={styles.hidden}> (opens in a new tab)</span></a></li>)}</ul>
      <small>{`Last reviewed ${official.lastReviewed}. Check the official source for current rules.`}</small>
    </section>}
    {!official&&<details className={styles.manual}>
      <summary>Before travelling to {p.name}</summary>
      <p>This paid guide is for travellers planning a tourist or work trip from India. It does not submit an application or guarantee approval.</p>
      <p>Eligibility depends on your passport, residence, travel purpose, dates and transit stops. Keep passport details out of search fields.</p>
      <p>Local filing channel, required documents, processing time, government fees and official authority link for {p.name} are unverified. Confirm these with the destination authority before paying or booking.</p>
      <p>Reviewer and review date unavailable. <Link href="/elsewhere/visa/">Choose another destination</Link></p>
    </details>}
    <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your reviewed guide is delivered digitally through Vault." />
    </div>
  </main>;
}
