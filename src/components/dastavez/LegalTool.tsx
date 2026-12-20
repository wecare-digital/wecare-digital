import ReferenceBrowser from './ReferenceBrowser';
import React, { useRef, useState } from 'react';
import Button from '../ui/Button';
import FieldFeedbackFrame from '../ui/FieldFeedback';
import { PublicSegmentedControl } from '../PublicSelectionControls';
import PageShell from '../public/PageShell';
import RotatingHero from '../RotatingHero';
import { homeHeroWords } from '../../lib/publicHeroRotation';
import data from '../../../amplify/functions/shared/lambda_utils/legal_reference.json';

const tools = {
  sections: ['Sections', 'Compare IPC 420 and BNS', 'Acts and sections', 'Section or subsection', 'Compare sections', 'Compare selected provisions in either direction.'],
  'legal-dictionary': ['Legal Dictionary', 'Meaning of res judicata', 'Term details', 'Term or phrase', 'Find meaning', 'Look up a term and see how it is used.'],
  'case-status': ['Case Status', 'Check this CNR', 'Case details', 'CNR', 'Check status', 'Check a sample CNR before using the court portal.'],
} as const;
type Product = keyof typeof tools;
const options = (labels: string[]) => labels.map(label => ({key: label, label}));
const clean = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const editions = data.mappings.map(m => m.old + ' / ' + m.new);

export default function LegalTool({product}: {product: Product}) {
  const [title, example, details, field, action, subtitle] = tools[product];
  const sections = product === 'sections';
  const status = product === 'case-status';
  const [step, go] = useState(0);
  const [description, describe] = useState('');
  const [value, change] = useState('');
  const [pair, choose] = useState(editions[0]);
  const [direction, orient] = useState('Old to new');
  const [detail, select] = useState('Full');
  const [editing, edit] = useState(false);
  const [error, fail] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const map = data.mappings[editions.indexOf(pair)];
  const reverse = direction === 'New to old';
  const [from,to,source,target] = reverse ? [map.new,map.old,map.current,map.previous] : [map.old,map.new,map.previous,map.current];
  const normalized = status ? value.replace(/[ -]/g,'').toUpperCase() : sections ? value.trim().replace(/\s/g,'').toUpperCase() : value.trim();
  const entry = data.terms.find(t => [t.term,t.alias].some(s => clean(s) === clean(value)));
  const preference = status ? 'Hearing information' : sections ? 'Comparison detail' : 'Meaning detail';
  const titles = [title,details,'Preferences','Review your request','Confirm',status ? 'Check on the court portal' : sections ? 'Comparison' : 'Meaning'];
  const move = (n: number) => {
    fail(''); go(n);
    requestAnimationFrame(() => heading.current?.focus());
  };
  const next = () => {
    if (step===0 && !value) {
      const phrase = description.trim();
      if (status && /^[a-z0-9 -]+$/i.test(phrase) && phrase.replace(/[ -]/g,'').length===16) change(phrase);
      if (!status && !sections) change(phrase.replace(/^meaning of\s+/i,''));
      if (sections) {
        const match = phrase.match(/\b(IPC|BNS|CrPC|BNSS|Evidence Act|BSA)\s+(?:section\s+)?(\d+[a-z]?(?:\(\d+\))?)/i);
        if (match) {
          const idx = data.mappings.findIndex(m => [m.old,m.new].some(a => clean(a)===clean(match[1])));
          if (idx>=0) { choose(editions[idx]); orient(clean(data.mappings[idx].old)===clean(match[1])?'Old to new':'New to old'); change(match[2]); }
        }
      }
    }
    if (step===1) {
      if (status && (!/^[a-zA-Z0-9 -]+$/.test(value) || !/^[A-Z0-9]{16}$/.test(normalized))) return fail('Enter all 16 letters and digits of the CNR.');
      if (sections && !/^\d{1,4}[A-Z]?(?:\([A-Z0-9]{1,4}\))*$/.test(normalized)) return fail('Enter a single provision, for example ' + source + '.');
      if (!normalized) return fail('Enter a term or phrase.');
      change(normalized);
    }
    move(editing ? 3 : step+1); edit(false);
  };
  function input(label: string, text: string, update: (v: string) => void, hint: string) {
    return <FieldFeedbackFrame state={error?'invalid':undefined} message={error} id="legal-error">
      <div className="public-outlined-field" data-public-integrated-field="">
        <label htmlFor="legal-value">{label}</label>
        <input id="legal-value" autoComplete="off" spellCheck={false} data-public-form-field="" data-public-neutral-placeholder=""
          aria-invalid={!!error} aria-describedby={error?'legal-message':undefined} value={text} placeholder={hint}
          maxLength={step===0?240:status?32:100} onChange={e=>{fail('');update(e.target.value);}} />
      </div>
    </FieldFeedbackFrame>;
  }
  const summary = <div style={{overflowWrap:'anywhere'}}>
    {description.trim() && step===3 && <p>Request · {description}</p>}
    <p>{sections ? from+' → '+to : field} · <strong>{normalized}</strong></p>
    <p>{preference} · {detail}{!status&&!sections?' · English':''}</p>
    <p>Checked in this browser. No payment or external search.</p>
  </div>;
  const result = status ? <>
    <p>The CNR has the expected format. No court record was retrieved. Status, hearing dates and orders are unavailable here.</p>
    <p>Open the official portal, choose CNR Number, enter the reference yourself and complete the verification. {detail==='Full'?'Review the case history and the next hearing.':'Check the next hearing.'}</p>
    <a href="https://services.ecourts.gov.in/" rel="noreferrer noopener" target="_blank">Open eCourts Services</a>
  </> : sections ? (normalized===source ? <>
    <h3>{from} {source} → {to} {target}</h3><p>{map.topic}</p>
    <p>Partial correspondence · {map.note}</p>
    {detail==='Full' && <p>Transition · 1 July 2024. Check commencement exceptions and saving provisions for the relevant event and proceeding.</p>}
    <p>Reference · {map.old} § {map.previous} and {map.new} § {map.current}</p>
    <a href={map.source} rel="noreferrer noopener" target="_blank">NCRB correspondence table</a>
  </> : <p>This provision is outside the review edition. No conclusion about equivalence can be drawn.</p>) : entry ? <>
    <h3>{entry.term}</h3><p>{entry.meaning}</p>{detail==='Full' && <p>Example · {entry.example}</p>}<p>{entry.citation}</p>
  </> : <p>No entry in this edition. Check the spelling or try one of the examples.</p>;
  return <PageShell title={title} canonical={'/dastavez/legal/'+product+'/'} description={subtitle}>
    <RotatingHero compact badgeLabel="Dastavez" frame={title} decorativeRotation ariaLabel={title}
      words={homeHeroWords(sections?['Acts','Provisions','Changes','Dates']:status?['Reference','Format','Hearing','Status']:['Terms','Phrases','Meanings','Examples'])} sub={subtitle}>
    <section style={{maxWidth:660,width:'100%',marginInlineEnd:'auto',paddingBlock:'16px 48px',lineHeight:1.55,overflowWrap:'anywhere'}}>
      <p>{step<5 ? 'Step '+(step+1)+' of 5' : 'WECARE.DIGITAL · Dastavez'} · Review edition</p>
      <h2 ref={heading} tabIndex={-1}>{step===0?(status?'Check the CNR format':'Explore the collection'):titles[step]}</h2>
      {step===0&&!status&&<ReferenceBrowser slug={product} choose={v=>{
        describe('');select('Full');
        if(sections){
          const index=data.mappings.findIndex(m=>m.old===v.act||m.new===v.act);
          if(index<0)return;
          choose(editions[index]);orient(data.mappings[index].old===v.act?'Old to new':'New to old');
        }
        change(v.section||v.term);move(1);
      }}/>}
      <form autoComplete="off" onSubmit={e=>{e.preventDefault();if(step<5)next();}}>
        {step===0 && <><p>Use sample details only. Leave blank to enter details manually.</p>{input('Description (optional)',description,describe,example)}<p>Example · {example}</p></>}
        {step===1 && <>
          {sections && <><p>Acts</p><PublicSegmentedControl label="Acts" options={options(editions)} value={pair} onChange={v=>{choose(v);change('');fail('');}}/>
            <p>Direction</p><PublicSegmentedControl label="Direction" options={options(['Old to new','New to old'])} value={direction} onChange={v=>{if(v!==direction){change('');orient(v);fail('');}}}/>
            <p>{from} → {to} · Try {source}</p></>}
          {input(sections?from+' '+field.toLowerCase():field,value,change,status?'TEST000000000001':sections?source:'Res judicata')}
          {error && <p role="alert" id="legal-message">{error}</p>}
          <p>{status?'Use a sample CNR. Live lookup is off.':sections?'One provision at a time.':'Available in English · '+data.terms.map(t=>t.term).join(', ')}</p>
        </>}
        {step===2 && <><p>{preference}</p>
          <PublicSegmentedControl label={preference} value={detail} options={options(['Brief','Full'])} onChange={select}/>
          <p>{status?'Brief covers the next hearing. Full includes history. Both require the official portal.':sections?'Full includes the transition date.':'Full includes an example. Only the English edition is available.'}</p></>}
        {(step===3||step===4) && summary}
        {step===5 && <>{result}<p>Review copy · {data.edition} · Editorial approval pending.</p></>}
        <p>Legal information only. This is not legal advice.</p>
        <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
          {step>0 && <Button variant="ghost" onClick={()=>{move(editing?3:step===5?3:step-1);edit(false);}}>Back</Button>}
          {step===3 && ['Edit details','Edit preferences'].map((label,i)=><Button key={label} icon="edit" onClick={()=>{edit(true);move(i+1);}}>{label}</Button>)}
          {step<5 ? <Button type="submit" variant="primary" icon={step===4?'search':undefined}>{step===4?action:step?'Next':'Continue'}</Button> :
          <Button variant="primary" icon="refresh" onClick={()=>{change('');describe('');choose(editions[0]);orient('Old to new');select('Full');move(0);}}>Start again</Button>}
        </div>
      </form>
    </section>
  </RotatingHero></PageShell>;
}
