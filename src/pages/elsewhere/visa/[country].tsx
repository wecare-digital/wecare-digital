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
  const description='Choose a tourist or work guide for '+p.name+'. Get a WhatsApp link to your reviewed checklist and filing instructions in Vault.';
  const released=guideReleased(p.sku);
  const transit=TRANSIT_HUBS[p.code];
  const tone=palette.get(p.code) ?? PUBLIC_SHELF_CARD_PALETTE[0];
  const official=(officialSources as Record<string,{sources:{label:string;url:string}[];lastReviewed:string}>)[p.slug];
  return <main className={styles.page}>
    <div className={`${styles.flow} ${styles.country}`}>
    <Head><meta name="robots" content="index, follow" /></Head>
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
      <p className={styles.route}>India → {p.name}</p></div>
    <div className={styles.columns}>
    <div className={styles.overview}>
      <section className={styles.offer} style={{'--visa-kit-fill':tone.fill,background:tone.fill,borderColor:tone.accent,'--wc-action-fill':tone.accent} as React.CSSProperties}>
        <div className={styles.row}><BrandLockup compact iconOnly />
          <div><h2>DIY Visa Kit</h2><small data-wc-no-translate="true">SKU {p.sku}</small></div>
        </div>
        <p>We’ll send you a WhatsApp link to your reviewed PDF in Vault.</p>
        <ul className={styles.benefits}><li>{type==='Work'?'Work visa document checklist':type==='Tourist'?'Tourist visa document checklist':'Document checklist'}</li><li>Step-by-step filing instructions</li></ul>
      </section>
      <section style={{'--visa-accent':tone.accent,'--visa-fill':tone.fill} as React.CSSProperties} key={p.sku} className={styles.group} aria-label="Order your guide">
        {released ? <>
        <h2>Choose visa type</h2>
        <Tabs ariaLabel="Visa type" className={styles.visaTabs} activeTab={type}
          items={['Tourist','Work'].map(id=>({id,label:id,tabId:'visa-'+id,panelId:'visa-order'}))}
          onChange={id=>{if(id==='Tourist'||id==='Work')setType(id)}} />
        <div className={styles.payment} id="visa-order" role="tabpanel" aria-labelledby={type?'visa-'+type:undefined} aria-label={type?undefined:'Choose visa type'}>
        <small>Checkout shows taxes and charges before you pay. Official fees and filing help are separate.</small>
        <ProductBuyBox slug={p.slug} visaType={type} displayPrice="₹899" />
        </div></> : <p>Ordering is temporarily unavailable.</p>}
      </section>
    </div>
    <div className={styles.guidance}>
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
        {official&&<section className={`${styles.group} ${styles.sources}`} aria-label="Official sources">
          <h2>Official sources</h2>
          <ul>{official.sources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}<span className={styles.hidden}> (opens in a new tab)</span></a></li>)}</ul>
          <small>{`Last reviewed ${official.lastReviewed}. Check the official source for current rules.`}</small>
        </section>}
      </details>
      <details className={styles.fold}>
        <summary>{p.question}</summary>
        <p>{transit ? "If you plan to leave the transit area, check Singapore’s entry requirements. Use the Changi link below for official transit guidance." : "Include these details when you share your travel plans so your checklist reflects your trip."}</p>
      </details>
    </section>
    <p className={styles.notice}>Confirm current entry requirements with the official immigration authority for {p.name} before you pay.</p>
    {transit && <a className={styles.transit} href="https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/transit-through-singapore">
      Transiting through {transit.hub}?<span aria-hidden="true">›</span>
    </a>}
    </div>
    </div>
    </div>
  </main>;
}
