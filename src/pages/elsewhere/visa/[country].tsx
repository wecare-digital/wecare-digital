import DateField from '../../../components/ui/DateField';
import PolicyDetails from '../../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../../content/productCommerce';
import Link from 'next/link';
import React, {useState} from 'react';
import Select from '../../../components/ui/Select';
import BrandLockup from '../../../components/BrandLockup';
import { PUBLIC_SHELF_CARD_PALETTE } from '../../../lib/publicHeroRotation';
import type { GetStaticPaths, GetStaticProps } from 'next';
import PageMeta from '../../../components/PageMeta';
import { PRODUCT_CHECKOUT, guideReleased } from '../../../config/productCheckout';
import ProductBuyBox from '../../../components/ProductBuyBox';
import { whatsappKeywordLink } from '../../../config/whatsappServiceEntries';
import products from '../../../content/visaProducts.json';
import styles from '../visa.module.css';

type Props = { product: typeof products[number] };
export const getStaticPaths:GetStaticPaths = async () => ({
  paths: products.map(p=>({params:{country:p.slug.slice(5)}})), fallback:false,
});
export const getStaticProps:GetStaticProps<Props> = async ({params}) => {
  const product=products.find(p=>p.slug==='visa-'+params?.country);
  return product ? {props:{product}} : {notFound:true};
};
export default function VisaGuide({product:p}:Props) {
  const name=p.name+' DIY Visa Guide';
  const [passport,setPassport]=useState('India');
  const [residence,setResidence]=useState('India');
  const [purpose,setPurpose]=useState('Tourism');
  const [date,setDate]=useState('');
  const countries=products.map(({name:value})=>({label:value,value}));
  const released=guideReleased(p.sku);
  const singapore=p.code==='SG' && passport==='India' && residence==='India' && ['Tourism','Business visit'].includes(purpose);
  const context=name+' ('+p.sku+'). Passport: '+passport+'. Residence: '+residence+'. Purpose: '+purpose+(date?'. Travel date: '+date:'');
  const message='Please check availability for '+context;
  const amber=PUBLIC_SHELF_CARD_PALETTE[0];
  return <main className={styles.page}>
    <div className={styles.flow}>
    <PageMeta title={p.title} description={p.meta} path={p.path} jsonLd={[{
      '@context':'https://schema.org','@type':'Service',name,description:p.description,
      url:'https://wecare.digital'+p.path,identifier:p.sku,provider:{'@type':'Organization',name:'WECARE.DIGITAL'},
    },{
      '@context':'https://schema.org','@type':'BreadcrumbList',
      itemListElement:[
        {'@type':'ListItem',position:1,name:'Home',item:'https://wecare.digital/'},
        {'@type':'ListItem',position:2,name:'All destinations',item:'https://wecare.digital/elsewhere/visa/'},
        {'@type':'ListItem',position:3,name:p.name,item:'https://wecare.digital'+p.path},
      ],
    }]} />
    <nav aria-label="Breadcrumb" className={styles.trail}>
      <Link href="/">Home</Link><span aria-hidden="true">/</span>
      <Link href="/elsewhere/visa/">All destinations</Link><span aria-hidden="true">/</span>
      <span aria-current="page">{p.name}</span>
    </nav>
    <div><h1>{p.name} <mark style={{background:PUBLIC_SHELF_CARD_PALETTE[3].fill}}>Visa</mark></h1>
      <p>{residence} → {p.name}</p></div>
    <div className={styles.overview}>
    <section className={styles.offer} style={{background:amber.fill,borderColor:amber.accent,'--wc-action-fill':amber.accent,'--wc-action-glyph-fill':amber.fill} as React.CSSProperties}>
      <div className={styles.row}><BrandLockup compact iconOnly />
        <div><h2>DIY Visa Kit</h2><small data-wc-no-translate="true">SKU {p.sku}</small></div>
        <strong>{PRODUCT_CHECKOUT[p.slug].formattedPrice}</strong>
      </div>
      <p>Personalised PDF via WhatsApp</p>
      <div>✓ Document checklist and filing steps<br/>✓ Official fee and timing guidance</div>
      <small>Base price excludes taxes, charges, official fees and filing help.</small>
      {released ? <a data-wc-action="primary" data-wc-action-arrow="" style={{'--wc-action-fill':amber.accent,'--wc-action-glyph-fill':amber.fill} as React.CSSProperties} href="#guide-order">Review total</a> : <strong>Enquiries only · Online orders are closed.</strong>}
      <a data-wc-action={released?"secondary":"primary"} data-wc-action-arrow="" aria-label="Check availability on WhatsApp" href={whatsappKeywordLink(message)}>Check availability</a>
      <details className={styles.fold}><summary>Preview kit</summary><p>{p.description}</p></details>
    </section>
    <div className={styles.flow}>
    <section className={styles.group}>
      <h2>Need form filling help?</h2>
      <p>Quoted separately.</p>
      <a href={whatsappKeywordLink('Please quote separately for form filling for '+context)}>Request a quote →</a>
    </section>
    <section className={styles.group}>
      <h2>Before you apply</h2>
      
      <details className={styles.fold}><summary>Change trip details</summary>
        <p>{residence} → {p.name} · {passport} passport · {purpose}{date?' · '+date:''}</p>
        <div className={styles.group}>
          <Select label="Passport country" options={countries} value={passport} onChange={setPassport}/>
          <Select label="Country of residence" options={countries} value={residence} onChange={setResidence}/>
          <Select label="Purpose" options={['Tourism','Business visit','Transit','Study','Work','Other'].map(value=>({label:value,value}))} value={purpose} onChange={setPurpose}/>
          <DateField label="Travel date (optional)" value={date} onChange={setDate}/>
          <small>These trip details appear in your WhatsApp enquiry. Review them before sending.</small>
        </div>
      </details>
      <details className={styles.fold}><summary>Documents to prepare</summary>
        <p>{p.question}</p>
        <ul>
          <li>Check passport validity and residence details for your route.</li>
          <li>{purpose==='Transit'?'Confirm onward flights and baggage transfer.':purpose==='Business visit'?'Prepare meeting dates and host information.':purpose==='Tourism'?'Prepare your itinerary and accommodation details.':'Gather supporting documents for your stated purpose.'}</li>
          {singapore && <li>Prepare signed Form 14A, a colour passport photo taken within three months and a copy of the passport biodata page. Additional documents may be requested.</li>}
        </ul>
      </details>
      <details className={styles.fold}><summary>Fees and processing time</summary>
        <p>{singapore?'Singapore ICA lists a non-refundable S$30 processing fee and normally three working days excluding submission day. Some cases take longer. Agent charges may apply.':'Ask us to verify current official fees and published timelines for this route before making travel commitments.'}</p>
      </details>
      <details className={styles.fold}><summary>Where to submit</summary>
        <p>{singapore?'Check with the nearest Singapore overseas mission or its authorised visa agent.':'Confirm the authorised filing channel for your passport, residence and travel purpose before submitting documents.'}</p>
        <a href={whatsappKeywordLink('Please check the filing route, fees and timing for '+context)}>Check my route →</a>
      </details>
      {singapore && <a href="https://www.ica.gov.sg/enter-transit-depart/entering-singapore/visa_requirements/visa-detail-page/india">Verify current requirements with Singapore ICA →</a>}
      {p.code==='SG' && <details className={styles.fold} style={{background:PUBLIC_SHELF_CARD_PALETTE[2].fill,paddingInline:12,borderRadius:12}}><summary>Transiting through Changi?</summary>
        <p>Ask your airline whether you must clear immigration to collect baggage or check in again. If so, check entry requirements.</p>
        <a href="https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/transit-through-singapore">ICA transit guidance →</a>
      </details>}
    </section>
    </div>
    </div>
    {released && <section id="guide-order" className={styles.group}>
      <h2>Order your guide</h2>
      <p>The guide price excludes GST, Express, Delight and payment convenience charges. Review the full total before paying. Government fees, application centre costs and assisted filing are separate. Only the issuing authority decides approval and timing.</p>
    <ProductBuyBox slug={p.slug} offerNote="One personalised guide and an optional filing quote" />
    {guideReleased(p.sku) && <p><a href={whatsappKeywordLink('I ordered '+name+' ('+p.sku+'). Please send my guide and assisted filing quote here on WhatsApp. My order number is ')}>Already paid? Share your order number on WhatsApp</a></p>}
      <details className={styles.fold}><summary>How it works</summary>
      <ol>
      <li><b>Share your plans.</b> After payment, send your order number, passport nationality, residence, travel dates and purpose in the WhatsApp chat. Use the number on your order. No passport scan is needed for this step.</li>
      <li><b>Receive your PDF.</b> We check the applicable route, document list, official links, latest fees and published processing estimates. We send the guide and a separate assisted filing quote to the WhatsApp number on your order.</li>
      <li><b>Choose how to file.</b> Follow the steps yourself or review the optional quote for form filling and filing help. No assisted service is purchased automatically.</li>
    </ol>
      </details>
      <a href={whatsappKeywordLink('Please check the delivery status of my '+name+' ('+p.sku+'). My order number is ')}>Check guide delivery on WhatsApp →</a>
    </section>}
    <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your personalised guide and optional assisted filing quote are delivered digitally via WhatsApp." />
    </div>
  </main>;
}
