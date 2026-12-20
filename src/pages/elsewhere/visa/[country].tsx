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
type Reference = { sources: { label: string; url: string }[]; lastReviewed: string };
type Props = { product: typeof products[number]; official: Reference };
export const getStaticPaths:GetStaticPaths = async () => ({
  paths: products.map(p=>({params:{country:p.slug.slice(5)}})), fallback:false,
});
export const getStaticProps:GetStaticProps<Props> = async ({params}) => {
  const product=products.find(p=>p.slug==='visa-'+params?.country);
  if (!product) return {notFound:true};
  // Ship only this guide's references in its page props.
  const official=(officialSources as Record<string, Reference>)[product.slug];
  if (!official?.sources.length) throw new Error('Missing source for '+product.slug);
  return {props:{product,official}};
};
export default function VisaGuide({product,official}:Props) {
  return <Guide key={product.sku} product={product} official={official}/>;
}
function Guide({product:p,official}:Props) {
  const name=p.name+' DIY Visa Guide';
  const [type,setType]=useState<'Tourist'|'Work'>('Tourist');
  const description='Choose a tourist or work guide for '+p.name+'. Get a WhatsApp link to your reviewed checklist and filing instructions in Vault.';
  const released=guideReleased(p.sku);
  const tone=palette.get(p.code) ?? PUBLIC_SHELF_CARD_PALETTE[0];
  return <main data-visa-hero="" className={styles.page}>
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
        <p>Get your reviewed guide in Vault via a WhatsApp link.</p>
        <ul className={styles.benefits}><li>Document checklist</li><li>Filing instructions</li></ul>
      </section>
      <section style={{'--visa-accent':tone.accent,'--visa-fill':tone.accent==='var(--public-brand-lime)'?'var(--public-action-primary-glyph-fill)':tone.fill} as React.CSSProperties} key={p.sku} className={styles.group} aria-label="Order your guide">
        {released ? <>
        <h2>Choose visa type</h2>
        <Tabs ariaLabel="Visa type" className={styles.visaTabs} activeTab={type}
          items={['Tourist','Work'].map(id=>({id,label:id,tabId:'visa-'+id,panelId:'visa-order'}))}
          onChange={id=>{if(id==='Tourist'||id==='Work')setType(id)}} />
        <div className={styles.payment} id="visa-order" role="tabpanel" aria-labelledby={'visa-'+type}>
        <small>Taxes and charges appear at checkout. Official fees and filing help are separate.</small>
        <ProductBuyBox slug={p.slug} visaType={type} displayPrice="₹899" />
        </div></> : <p>Ordering is temporarily unavailable.</p>}
      </section>
    </div>
    <div className={styles.guidance}>
    <section className={styles.apply} aria-labelledby="before-you-apply">
      <h2 id="before-you-apply">Before you apply</h2>
      <details className={styles.fold} style={questionTone(0)}>
        <summary>Documents to prepare</summary>
        <ul><li>A passport valid for your whole stay. Check the validity rule for {p.name}.</li><li>Recent photographs and proof of your travel dates.</li><li>Proof of funds and accommodation or an invitation, where requested.</li></ul>
        {p.code!=='SG' && p.question && <p>{p.question}</p>}
        <p>Confirm the passport validity period and required documents with the responsible authority before applying.</p>
      </details>
      <details className={styles.fold} style={questionTone(1)}>
        <summary>Fees and processing time</summary>
        <p>Official fees and processing times for {p.name} vary by visa type, nationality and season. They are set by the authority and are not included in the guide price. Your guide confirms the current fee and timing guidance.</p>
      </details>
      <details className={styles.fold} style={questionTone(2)}>
        <summary>Where to submit</summary>
        <p>Your guide names the official channel to apply for {p.name}, such as an online portal, an embassy or consulate, or a visa centre, and walks you through the filing steps.</p>
        {official&&<section className={`${styles.group} ${styles.sources}`} aria-label="Official sources">
          <h2>Official sources</h2>
          <p>Confirm entry and work conditions for your passport, travel dates and route. A diplomatic contact can help identify the issuing authority. Territories may have separate rules.</p>
          {official.sources.some(s=>s.url.includes('/foreign-travel-advice/'))&&<p>UK travel advice is for British passport holders. It does not establish eligibility for Indian passport holders.</p>}
          <ul>{official.sources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}<span className={styles.hidden}> (opens in a new tab)</span></a></li>)}</ul>
          <small>{`Reference links checked ${official.lastReviewed}. Check the official source for current rules.`}</small>
        </section>}
      </details>
      <details className={styles.fold} style={questionTone(3)}>
        <summary>Does the kit include filing?</summary>
        <p>You file the application yourself. The kit includes a checklist and filing instructions. Assisted filing costs extra.</p>
      </details>
      <details className={styles.fold} style={questionTone(4)}>
        <summary>How do I get my guide?</summary>
        <p>After review, we’ll send you a WhatsApp link to open your {p.name} {type.toLowerCase()} guide in Vault.</p>
      </details>
    </section>
    </div>
    </div>
    </div>
  </main>;
}
