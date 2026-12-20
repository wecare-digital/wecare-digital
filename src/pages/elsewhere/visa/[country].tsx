import PolicyDetails from '../../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../../content/productCommerce';
import Link from 'next/link';
import React from 'react';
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
  const message='I would like help with the '+name+' ('+p.sku+'). Please confirm the route and tell me what details you need.';
  return <main className={styles.page}>
    <PageMeta title={p.title} description={p.meta} path={p.path} jsonLd={[{
      '@context':'https://schema.org','@type':'Service',name,description:p.description,
      url:'https://wecare.digital'+p.path,identifier:p.sku,provider:{'@type':'Organization',name:'WECARE.DIGITAL'},
    }]} />
    <nav aria-label="Breadcrumb"><Link href="/shop/">Shop</Link> / <Link href="/elsewhere/visa/">Visa</Link> / {p.name}</nav>
    <h1>{p.name} <mark className={styles.blue}>Visa</mark></h1>
    <p>Applying from India → {p.name}</p>
    <small>SKU {p.sku} · PDF via WhatsApp</small>
    <h2>Before you apply</h2>
    <details><summary>Documents to prepare</summary>
      <p>Have your passport details, travel dates and trip purpose ready. {p.question}</p>
    </details>
    <details><summary>Fees and processing time</summary>
      <p>Your guide covers current official fees and published processing estimates. The kit price covers guidance only.</p>
    </details>
    <details><summary>Where to submit</summary>
      <p>Submission depends on your passport and residence. Your PDF includes the applicable route and official links.</p>
      <a href={whatsappKeywordLink(message)}>Check availability on WhatsApp →</a>
    </details>
    <section className={styles.panel}>
      <h2>DIY Visa Kit · {PRODUCT_CHECKOUT[p.slug]?.formattedPrice}</h2>
      <p>Personalised PDF via WhatsApp. Official fees and filing help cost extra.</p>
      <details><summary>Preview kit</summary><p>{p.description}</p></details>
    </section>
    <h2>Form filling help</h2>
    <a href={whatsappKeywordLink('Please quote separately for form filling for '+name+' ('+p.sku+').')}>Request a separate quote →</a>
    <h2>How it works</h2>
    <ol>
      <li><b>Share your plans.</b> After payment, send your order number, passport nationality, residence, travel dates and purpose in the WhatsApp chat. Use the number on your order. No passport scan is needed for this step.</li>
      <li><b>Receive your PDF.</b> We check the applicable route, document list, official links, latest fees and published processing estimates. We send the guide and a separate assisted filing quote to the WhatsApp number on your order.</li>
      <li><b>Choose how to file.</b> Follow the steps yourself or review the optional quote for form filling and filing help. No assisted service is purchased automatically.</li>
    </ol>
    <h2>{guideReleased(p.sku) ? 'Order your guide' : 'Guide availability'}</h2>
    {!guideReleased(p.sku) && <p>Under review · Online orders are closed.</p>}
    <p>The guide price excludes GST, Express, Delight and payment convenience charges. Review the full total before paying. Government fees, application centre costs and assisted filing are separate. Only the issuing authority decides approval and timing.</p>
    <ProductBuyBox slug={p.slug} offerNote="One personalised guide and an optional filing quote" />
    {guideReleased(p.sku) && <p><a href={whatsappKeywordLink('I ordered '+name+' ('+p.sku+'). Please send my guide and assisted filing quote here on WhatsApp. My order number is ')}>Already paid? Share your order number on WhatsApp</a></p>}
    <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your personalised guide and optional assisted filing quote are delivered digitally via WhatsApp." />
  </main>;
}
