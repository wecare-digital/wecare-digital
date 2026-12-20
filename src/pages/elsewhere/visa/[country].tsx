import Head from 'next/head';
import DateField from '../../../components/ui/DateField';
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
import { guideReleased } from '../../../config/productCheckout';
import ProductBuyBox from '../../../components/ProductBuyBox';
import products from '../../../content/visaProducts.json';
import officialSources from '../../../content/visaOfficialSources.json';
import styles from '../visa.module.css';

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
  const countries=products.map(({name:value})=>({label:value,value})).sort((a,b)=>a.label.localeCompare(b.label));
  const tripPurpose=purpose || (type==='Work'?'Work':'Tourism');
  const enquiry=['Please quote for visa form filling for '+p.name+' ('+p.sku+').',
    'Passport country: '+passport,'Residence: '+residence,'Purpose: '+tripPurpose,
    date?'Travel date: '+date:''].filter(Boolean).join('\n');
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
        </div>
        <p>Your reviewed guide is delivered through Vault.</p>
        <ul className={styles.benefits}><li>Document checklist</li><li>Filing instructions</li></ul>
      </section>
      <section style={{'--visa-accent':amber.accent,'--visa-fill':amber.fill} as React.CSSProperties} key={p.sku} className={styles.group} aria-label="Order your guide">
        <h2>Choose visa type</h2>
        <Tabs ariaLabel="Visa type" className={styles.visaTabs} activeTab={type}
          items={['Tourist','Work'].map(id=>({id,label:id,tabId:'visa-'+id,panelId:'visa-order'}))}
          onChange={id=>{if(id==='Tourist'||id==='Work')setType(id)}} />
        <div className={styles.payment} id="visa-order" role="tabpanel" aria-labelledby={type?'visa-'+type:undefined} aria-label={type?undefined:'Choose visa type'}>
        <small>Base price only. Checkout shows the total with taxes and charges before payment. Official fees and filing help are separate.</small>
        {guideReleased(p.sku) ? <ProductBuyBox slug={p.slug} visaType={type} /> : <p>Online orders are closed.</p>}
        </div>
      </section>
    </div>
    <section className={styles.help} aria-labelledby="filing-help">
      <h2 id="filing-help">Need form filling help?</h2>
      <p>Quoted separately</p>
      <details className={styles.manual}>
        <summary>Request a quote</summary>
        <div className={styles.fields}>
          <Select label="Passport country" options={countries} value={passport} onChange={setPassport}/>
          <Select label="Country of residence" options={countries} value={residence} onChange={setResidence}/>
          <Select label="Purpose" options={['Tourism','Business visit','Transit','Study','Work','Other'].map(value=>({label:value,value}))} value={tripPurpose} onChange={setPurpose}/>
          <DateField label="Travel date (optional)" value={date} onChange={setDate}/>
          <p>Review your enquiry in WhatsApp before sending.</p>
          <a href={whatsappKeywordLink(enquiry)} target="_blank" rel="noopener noreferrer">Open WhatsApp →</a>
        </div>
      </details>
    </section>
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
