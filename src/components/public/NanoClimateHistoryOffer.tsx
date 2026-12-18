import React, {useState, useSyncExternalStore} from 'react';
import DateField from '../ui/DateField';
import catalogue from '../../content/cataloguePricing20261207.json';
import ActionLink from '../ui/ActionLink';
import ActionDisclosure from '../ui/ActionDisclosure';
import Table from '../ui/Table';

const price = catalogue.find(item=>item.slug==='atmos-nano-climate')!;
const subscribeNever=()=>()=>{};
const serverLastCompleteDay=()=>'';
const clientLastCompleteDay=()=>new Date(Date.now()-86400000).toISOString().slice(0,10);
const rupees = (paise:number)=>'₹'+(paise/100).toFixed(2);

/** Existing Nano Climate SKU, with a customer-selected historical period. Payment remains disabled until fulfilment and the coordinated pricing release are verified. */
export default function NanoClimateHistoryOffer({placeName}:{placeName:string}) {
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  // Empty on the server and during hydration, the client's date afterwards.
  const lastCompleteDay=useSyncExternalStore(subscribeNever,clientLastCompleteDay,serverLastCompleteDay);
  const days=from&&to&&from<=to?Math.round((Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000)+1:0;
  return <section className="nc-history-offer" aria-labelledby="nc-historical-title">
    <p className="nc-history-kicker">Nano Climate</p>
    <h2 id="nc-historical-title">Historical Climate Report</h2>
    <p>Explore historical weather and air-quality data for your selected location and dates, subject to availability.</p>
    <div className="nc-history-price"><strong>{rupees(price.basePaise)}</strong><span>Price per report</span></div>
    <p role="status">Historical report purchasing is not available yet.</p>
    <Table appearance="public" ariaLabel="Report details" hideHeader keyField="label" data={[{label:"Location",value:placeName},{label:"Product code",value:price.sku},{label:"Format",value:"PDF and daily data, where available"}]} columns={[{key:"label",header:"Detail",rowHeader:true,render:row=>row.label},{key:"value",header:"Value",render:row=>row.value}]} />
    <div className="nc-history-period">
      <DateField label="From date (UTC)" value={from} onChange={setFrom} max={to||lastCompleteDay||undefined} disabled={!lastCompleteDay} />
      <DateField label="To date (UTC)" value={to} onChange={setTo} min={from||undefined} max={lastCompleteDay||undefined} disabled={!lastCompleteDay} />
    </div>
    <p aria-live="polite">{days?days+' historical day'+(days===1?'':'s')+' selected.':'Select both dates to define the report period.'}</p>
    <ActionDisclosure summary="Price breakdown" size="sm">
      <Table appearance="public" ariaLabel="Price breakdown" keyField="label" hideHeader data={[['Price',price.basePaise],['GST (18%)',price.supplyGstPaise],['Delight',-price.delightPaise],['Express',price.expressPaise],['Convenience',price.convenienceFeePaise],['GST on convenience',price.convenienceGstPaise],['Total for one report',price.totalPayablePaise]].map(([label,value])=>({label:String(label),value:Number(value)}))} columns={[{key:"label",header:"Charge",rowHeader:true,render:row=>row.label},{key:"value",header:"Amount",render:row=><span>{row.value<0?'−':''}{rupees(Math.abs(row.value))}</span>}]} />
    </ActionDisclosure>
    <ActionLink href="https://wecare.digital/get/secure/d/public/nano-climate/historical-report-sample.html" variant="secondary">View sample report</ActionLink>
    <ActionDisclosure summary="Report contents and availability" size="sm">
      <p>Daily and hourly temperature, humidity, dew point, precipitation, pressure, visibility, UV index, wind and cloud-cover data where available. Air-quality coverage varies by location. Modelled estimates are distinguished from observed data.</p>
    </ActionDisclosure>
    <style jsx>{`
      .nc-history-offer{min-width:0;box-sizing:border-box;padding:var(--public-card-padding);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);background:var(--public-bg);color:var(--public-heading);display:flex;flex-direction:column;gap:var(--space-3)}
      h2,p,dl,dd{margin:0}h2{font-size:var(--public-card-size);line-height:var(--public-card-leading)}
      p,dt,dd,.nc-history-price span{font-size:var(--public-supporting-size);line-height:1.5;overflow-wrap:anywhere}
      .nc-history-kicker{color:var(--public-muted);font-weight:600}
      .nc-history-price{background:var(--public-search-field-surface);border-radius:var(--public-cta-radius);padding:var(--space-3);display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--space-3)}
      .nc-history-price strong{font-size:var(--public-section-size);line-height:1.1}
      dl>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:var(--space-2);padding-block:var(--space-2);border-block-end:1px solid var(--public-card-hairline)}
      .nc-history-period{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:var(--space-3);min-width:0}
      dt{color:var(--public-muted)}dd{font-weight:550}
    `}</style>
  </section>;
}
