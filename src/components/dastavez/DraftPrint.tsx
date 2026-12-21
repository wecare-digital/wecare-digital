import React,{useState} from 'react';
import {logo,website,websiteQr} from './draftBrand';
import Button from '../ui/Button';

// Isolate the print tree from the website, including filenames, form controls and navigation.
const sheet = `
@font-face{font-family:Inter;src:url('/fonts/InterVariable-4.1.woff2') format('woff2');font-weight:100 900}
@page{size:A4;margin:18mm 17mm 21mm;
 @bottom-left{content:"WECARE.DIGITAL   /   DASTAVEZ LEGAL";font:600 8pt Inter,sans-serif;color:#1a3a2a}
 @bottom-right{content:counter(page) "   /   " counter(pages);font:500 9pt Inter,sans-serif;color:#1a3a2a}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:#1a3a2a;font:11pt/1.58 Inter,sans-serif;overflow-wrap:anywhere}
header{border:1px solid #b8c7be;break-inside:avoid;break-after:avoid;margin-bottom:8mm}
div,aside{display:flex;justify-content:space-between;align-items:center;padding:4mm 6mm;font-weight:600}
div{border-top:3mm solid #c3f622;font-size:9pt;letter-spacing:.06em}
a{display:flex;align-items:center;gap:3mm;color:inherit;text-decoration:none}
img{display:block;width:17mm;height:17mm}
strong{white-space:pre;line-height:1;font-size:15pt;letter-spacing:-.04em;font-weight:800}
.site{font-size:10pt;letter-spacing:0}
.site img{width:22mm;height:22mm}
.site span{text-align:right;font-size:8pt;letter-spacing:.08em}
.site b{display:block;font-size:11pt;letter-spacing:0;text-decoration:underline;text-underline-offset:2pt}
h1{font-size:24pt;line-height:1.2;letter-spacing:-.035em;margin:0 6mm 5mm}
aside{background:#e1efdb;border-bottom:1mm solid #c4fb0f;font-size:9pt}
h2{font-size:13pt;border-bottom:1px dotted #809589;padding-bottom:2mm;margin:6mm 0 2mm;break-after:avoid}
h3{font-size:11pt;line-height:1.45;margin:4mm 0 1mm;break-after:avoid}
.clauses{break-before:page;border-top:2mm solid #c3f622;padding-top:5mm;margin-top:0}
p{white-space:pre-wrap;orphans:3;widows:3;color:#21392e;margin:0 0 3mm}
footer{break-inside:avoid;border-left:1.5mm solid #c3f622;background:#f2f7f1;padding:3mm 4mm;font-size:9pt;margin-top:8mm}
footer h3{font-size:10pt;margin:0 0 1mm}
footer nav{display:flex;gap:2mm 6mm;flex-wrap:wrap;margin-top:2mm}
footer a{font-weight:650;text-decoration:underline;text-underline-offset:2pt}`;

export default function DraftPrint({text,title}:{text:string;title:string}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  async function print(){
    setBusy(true);setError(false);
    const frame=document.createElement('iframe');
    frame.title='Legal draft print preview';
    frame.className='ph-no-capture ph-mask';
    frame.style.cssText='position:fixed;left:-200vw;top:0;width:210mm;height:297mm;border:none';
    document.body.appendChild(frame);
    try{
      const win=frame.contentWindow!,doc=win.document;
      doc.title='Dastavez - Draft for review';
      const style=doc.createElement('style');style.textContent=sheet;doc.head.appendChild(style);
      function add(tag:string,value:string,parent:HTMLElement=doc.body){
        const node=doc.createElement(tag);node.textContent=value;parent.appendChild(node);return node;
      }
      const header=add('header','');
      const row=add('div','',header);
      function link(className:string){
        const a=doc.createElement('a');
        a.href=website;a.className=className;row.appendChild(a);
        return a;
      }
      function image(parent:HTMLElement,src:string,alt:string){
        const img=doc.createElement('img');
        img.alt=alt;img.src=src;parent.appendChild(img);
        return img.decode();
      }
      const brand=link('brand');
      const mark=image(brand,logo,'WECARE.DIGITAL');
      add('strong','WECARE.\nDIGITAL',brand);
      const site=link('site');
      const label=add('span','DASTAVEZ   /   LEGAL',site);
      add('b','wecare.digital',label);
      const qr=image(site,websiteQr,'Scan to visit wecare.digital');
      await Promise.all([mark,qr]);
      add('h1',title.trim()||'Working draft',header);
      const strip=add('aside','',header);
      add('span','DRAFT FOR REVIEW',strip);
      add('span',new Date().toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'}),strip);
      for(const block of text.trim().split(/\n{2,}/)){
        const [lead,...rest]=block.split('\n');
        if(/^(Attachment summary|Selected source excerpts|Proposed clauses|Your instructions|Clauses to complete|Source notes to verify)$/.test(lead)){
          const heading=add('h2',lead);
          if(lead==='Proposed clauses'&&text.startsWith('Attachment summary\n'))heading.className='clauses';
          if(rest.length)add('p',rest.join('\n'));
        }else if(/^(Material Obligations|Deadlines|Ambiguities|Confidentiality|Payment terms|Dispute resolution|Termination|\d+\. .{1,50})$/i.test(lead)){
          add('h3',lead);
          if(rest.length)add('p',rest.join('\n'));
        }else add('p',block);
      }
      const footer=add('footer','');
      add('h3','Disclaimer',footer);
      add('span','This working draft does not provide legal advice. AI-assisted text may contain errors or omit important details. Check names, dates, amounts and obligations against the originals. Ask a qualified lawyer to review the draft before signing or filing it.',footer);
      const policies=add('nav','',footer);
      for(const [label,path] of [
        ['Terms of Service · wecare.digital/terms/','terms/'],
        ['Automated tools (§ 46)','terms/#s46'],
        ['Privacy Policy','privacy/'],
      ]){
        const policy=doc.createElement('a');
        policy.href=website+path;
        policy.textContent=label;
        policies.appendChild(policy);
      }
      await doc.fonts.load('600 11pt Inter');await doc.fonts.ready;
      win.onafterprint=()=>frame.remove();
      win.focus();win.print();
      window.setTimeout(()=>frame.remove(),120000);
    }catch{frame.remove();setError(true);}
    finally{setBusy(false);}
  }
  return <div style={{marginBlock:18}}>
    <Button disabled={busy||!text.trim()} onClick={print}>Print / Save as PDF</Button>
    <p>Choose Save as PDF in the print dialog. The QR code opens wecare.digital. It contains no draft text.</p>
    {error&&<p role="alert">Print preview could not open. Check browser printing permissions and try again.</p>}
  </div>;
}
