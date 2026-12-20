import PolicyDetails from '../../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../../content/productCommerce';
import Link from 'next/link';
import React from 'react';
import type { GetStaticPaths, GetStaticProps } from 'next';
import PageMeta from '../../../components/PageMeta';
import { guideReleased } from '../../../config/productCheckout';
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
    <h1>{name}</h1>
    <small>SKU {p.sku} · PDF via WhatsApp</small>
    <p>{p.description}</p>
    <section className={styles.panel}>
      <h2>Check your trip first</h2>
      <p>{p.question}</p>
      <a href={whatsappKeywordLink(message)}>Check availability on WhatsApp →</a>
    </section>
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
