import React,{useState} from 'react';
import {logo,website,websiteQr} from './draftBrand';
import {paletteTokens} from '../../lib/design-tokens.generated';
import Button from '../ui/Button';

const numberFills=[paletteTokens.amberFill,paletteTokens.purpleFill,paletteTokens.greenFill,paletteTokens.blueFill,'#c3f622'];

// Isolate the print tree from the website, including filenames, form controls and navigation.
const sheet = `
@font-face{font-family:Inter;src:url('/fonts/InterVariable-4.1.woff2') format('woff2');font-weight:100 900}
@page{size:A4;margin:18mm 17mm 21mm;
 @bottom-left{content:"WECARE.DIGITAL   /   DASTAVEZ LEGAL";font:600 8pt Inter,sans-serif;color:#191b18}
 @bottom-right{content:counter(page) "   /   " counter(pages);font:500 9pt Inter,sans-serif;color:#191b18}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:#191b18;font:10.8pt/1.53 Inter,sans-serif;overflow-wrap:anywhere}
header{break-inside:avoid;break-after:avoid;margin-bottom:6mm}
.mast{display:flex;justify-content:space-between;align-items:center;padding:5mm 6mm;position:relative;overflow:hidden;
 background:#c3f622;border-radius:4mm 4mm 0 0;border:0.35mm solid #c3f622;color:#171916}
.mast::before,.mast::after{content:"";position:absolute;width:66mm;height:66mm;right:34mm;top:-54mm;
 border:2.5mm solid #ffffff70;border-radius:50%;pointer-events:none}
.mast::after{width:82mm;height:82mm;right:26mm;top:-62mm}
.mast>*{position:relative}
a{color:inherit;text-decoration:none}
.brand{display:inline-flex;align-items:center;gap:2mm}
img{display:block;width:16mm;height:16mm}
strong{white-space:pre;line-height:.96;font-size:16pt;letter-spacing:-.045em;font-weight:850}
.address{display:block;font-size:9pt;font-weight:600;margin:1mm 0 0 19mm;text-decoration:underline;text-underline-offset:2pt}
.site{display:flex;flex-direction:column;align-items:center;gap:1.4mm;flex-shrink:0}
.site img{background:white;width:26mm;height:26mm;border-radius:2.4mm;outline:.3mm solid #17191622}
.site span{font-size:7pt;line-height:1;font-weight:800;letter-spacing:.11em}
aside{display:flex;justify-content:space-between;align-items:center;gap:5mm;padding:5mm 6mm;
 border:1px solid #dedfd9;border-top:0;border-radius:0 0 4mm 4mm}
aside small{font-size:8pt;font-weight:700;letter-spacing:.085em}
h1{font-size:22pt;line-height:1.16;letter-spacing:-.04em;margin:1mm 0 0}
time{text-align:right;flex-shrink:0;font-size:10pt;font-weight:650;font-variant-numeric:tabular-nums}
time span{display:block;font-size:9pt;font-weight:500;color:#464844}
h2{font-size:15pt;letter-spacing:-.02em;line-height:1.3;border-left:1.5mm solid #c3f622;padding-left:3mm;margin:5mm 0 3mm;break-after:avoid}
h3{font-size:11pt;line-height:1.4;margin:3.5mm 0 1mm;break-after:avoid}
.clauses{break-before:page;border:0;border-top:2mm solid #c3f622;padding:5mm 0 0;margin-top:0}
p{white-space:pre-wrap;orphans:3;widows:3;color:#272926;margin:0 0 3mm}
h3.numbered{display:flex;align-items:baseline;gap:2.5mm;line-height:1.3;margin-top:4mm}
.numbered b{font-size:9pt;font-weight:740;min-width:7mm;text-align:center;border-radius:1.5mm;padding:1mm 1.5mm;flex:none}
.numbered+p{margin-left:9.5mm}
.subject{font-size:12pt;letter-spacing:.04em;color:#434541;border-bottom:1px solid #d5d7d2;padding-bottom:2.5mm}
.reference{font-size:9pt;color:#525550;white-space:nowrap}
mark{background:${paletteTokens.amberFill};color:inherit;font-weight:620;padding:0 .6mm}
.edit{display:block;margin:2mm 0;padding:2mm 3mm;border-left:1mm solid ${paletteTokens.amberEdge};background:#faf9f5;
 font-size:9.5pt;font-weight:450;break-inside:avoid}
.bullet{display:block;padding-left:4mm;text-indent:-4mm;margin-bottom:1mm}
footer{break-inside:avoid;border-left:1.5mm solid #c3f622;background:#f6f6f4;padding:3mm 4mm;font-size:9pt;margin-top:8mm}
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
      const row=add('div','',header);row.className='mast';
      const identity=add('div','',row);
      function link(className:string,parent:HTMLElement){
        const a=doc.createElement('a');
        a.href=website;a.className=className;parent.appendChild(a);
        return a;
      }
      function image(parent:HTMLElement,src:string,alt:string){
        const img=doc.createElement('img');
        img.alt=alt;img.src=src;parent.appendChild(img);
        return img.decode();
      }
      const brand=link('brand',identity);
      const mark=image(brand,logo,'WECARE.DIGITAL');
      add('strong','WECARE.\nDIGITAL',brand);
      const address=link('address',identity);address.textContent='wecare.digital';
      const site=link('site',row);
      const qr=image(site,websiteQr,'Scan to visit wecare.digital');
      add('span','SCAN TO VISIT',site);
      await Promise.all([mark,qr]);
      const strip=add('aside','',header);
      const documentTitle=add('div','',strip);
      add('small','DASTAVEZ LEGAL   /   DRAFT FOR REVIEW',documentTitle);
      add('h1',title.trim()||'Working draft',documentTitle);
      const now=new Date(),timeZone='Asia/Kolkata';
      const stamp=add('time',now.toLocaleDateString('en-IN',{timeZone,day:'numeric',month:'long',year:'numeric'}),strip);
      stamp.setAttribute('datetime',now.toISOString());
      add('span',now.toLocaleTimeString('en-IN',{timeZone,hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase()+' IST',stamp);
      // Preserve the working copy as text. Only style explicit labels and references.
      function paragraph(value:string){
        const body=add('p','');
        const lines=value.split('\n');
        for(const [i,line] of lines.entries()){
          const bullet=/^[-•] /.test(line);
          const lineNode=add('span','',body);
          if(bullet)lineNode.className='bullet';
          else if(i&&!/^[-•] /.test(lines[i-1]))lineNode.appendChild(doc.createElement('br'));
          for(const part of line.split(/(\[PROPOSED CHANGE:[^\]]+\]|\[INSERT\]|\(Document \d+, p\.\s*\d+\))/gi)){
            if(!part||(/^ +$/.test(part)&&lineNode.lastElementChild?.className==='edit'))continue;
            if(/^\[PROPOSED CHANGE:/i.test(part)&&part.endsWith(']')){
              add('span',part,lineNode).className='edit';
            }else if(/^\[INSERT\]$/i.test(part))add('mark',part,lineNode);
            else if(/^\(Document \d+, p\.\s*\d+\)$/i.test(part))add('span',part,lineNode).className='reference';
            else lineNode.appendChild(doc.createTextNode(part));
          }
        }
      }
      for(const block of text.trim().split(/\n{2,}/)){
        const [lead,...rest]=block.split('\n');
        const numbered=lead.match(/^(\d{1,3})\. (.{1,60})$/);
        if(/^(Attachment summary|Selected source excerpts|Proposed clauses|Your instructions|Clauses to complete|Source notes to verify)$/.test(lead)){
          const heading=add('h2',lead);
          if(lead==='Proposed clauses'&&text.startsWith('Attachment summary\n'))heading.className='clauses';
          if(rest.length&&/^(Confidentiality|Payment terms|Dispute resolution|Termination)$/i.test(rest[0])){
            add('h3',rest.shift()!,doc.body).className='subject';
          }
        }else if(numbered){
          const heading=add('h3','');heading.className='numbered';
          const index=add('b',numbered[1]+'.',heading);
          index.style.backgroundColor=numberFills[Math.max(0,Number(numbered[1])-1)%numberFills.length];
          add('span',numbered[2],heading);
        }else if(/^(Confidentiality|Payment terms|Dispute resolution|Termination)$/i.test(lead)){
          add('h3',lead).className='subject';
        }else if(/^(Material Obligations|Deadlines|Ambiguities|Summary \(Document \d+, p\.\s*\d+\)|Document \d+ · .+)$/i.test(lead)){
          add('h3',lead);
        }else{paragraph(block);continue;}
        if(rest.length)paragraph(rest.join('\n'));
      }
      const footer=add('footer','');
      add('h3','Disclaimer',footer);
      add('span','For review only. This draft does not provide legal advice.',footer);
      const policies=add('nav','',footer);
      for(const [label,path] of [
        ['Terms of Service · wecare.digital/terms/','terms/'],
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
