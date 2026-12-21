import React,{useState} from 'react';
import brandAssets from './brand.json';
import {paletteTokens} from '../../lib/design-tokens.generated';
import Button from '../ui/Button';

const {header:art,website,websiteQr,lime,ink,numberFills}=brandAssets;

// Isolate the print tree from the website, including filenames, form controls and navigation.
const sheet = `
@font-face{font-family:Inter;src:url('/fonts/InterVariable-4.1.woff2') format('woff2');font-weight:100 900}
@page{size:A4;margin:18mm 17mm 21mm;
 @bottom-left{content:"WECARE.DIGITAL   /   wecare.digital";font:600 8pt Inter,sans-serif;color:${ink}}
 @bottom-right{content:counter(page) "   /   " counter(pages);font:500 9pt Inter,sans-serif;color:${ink}}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:${ink};font:10.8pt/1.53 Inter,sans-serif;overflow-wrap:anywhere}
header{display:flex;align-items:center;gap:7mm;break-inside:avoid;break-after:avoid;margin-bottom:7mm;border-bottom:1mm solid ${lime};padding-bottom:4mm}
a{color:inherit;text-decoration:none}
.brand,.brand img{width:62mm;display:block;flex:none}
.site{display:flex;align-items:center;flex-direction:column;gap:1mm;flex-shrink:0}
.site img{display:block;background:white;width:24mm;height:24mm;border-radius:2mm;outline:.3mm solid #17191622}
.site span{font-size:8pt;font-weight:700;text-decoration:underline}
aside{flex:1;min-width:0}
aside small{font-size:8pt;font-weight:700;letter-spacing:.085em}
h1{font-size:20pt;line-height:1.18;letter-spacing:-.04em;margin:1.5mm 0 0}
time{display:block;margin-top:3mm;font-size:9pt;font-weight:650;font-variant-numeric:tabular-nums}
time span{display:block;font-size:9pt;font-weight:500;color:#464844}
h2{font-size:15pt;letter-spacing:-.02em;line-height:1.3;border-left:1.5mm solid ${lime};padding-left:3mm;margin:5mm 0 3mm;break-after:avoid}
h3{font-size:11pt;line-height:1.4;margin:3.5mm 0 1mm;break-after:avoid}
.clauses{break-before:page;border:0;border-top:2mm solid ${lime};padding:5mm 0 0;margin-top:0}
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
.question{break-inside:avoid;min-height:23mm;padding-bottom:4mm;margin:0 0 5mm;border-bottom:1px dotted #abb2ac}
.question h3{margin-top:0}
.question small{display:block;margin:1mm 0 0 9.5mm;color:#525550}
h3:not(.numbered):not(footer h3),.clauses{border-left:1.5mm solid ${lime};padding-left:3mm}
footer{display:flex;align-items:center;justify-content:space-between;gap:5mm;break-inside:avoid;border-left:1.5mm solid ${lime};background:#f6f6f4;padding:3mm 4mm;font-size:9pt;margin-top:8mm}
footer h3{font-size:10pt;margin:0 0 1mm}
footer nav{display:flex;gap:2mm 6mm;flex-wrap:wrap;margin-top:2mm}
footer nav a{font-weight:650;text-decoration:underline;text-underline-offset:2pt}`;

function elementFactory(doc:Document){
  return function add(tag:string,value:string,parent:HTMLElement=doc.body){
    const node=doc.createElement(tag);node.textContent=value;parent.appendChild(node);return node;
  }
}

function masthead(doc:Document,target:HTMLElement,title:string,category:string){
  const add=elementFactory(doc);
  const header=add('header','',target);
  const brand=doc.createElement('a');brand.href=website;brand.className='brand';
  const image=doc.createElement('img');image.alt='WECARE.DIGITAL';image.src=art;
  image.onerror=()=>{brand.textContent='WECARE.DIGITAL';};
  brand.appendChild(image);header.appendChild(brand);
  const strip=add('aside','',header);
  const documentTitle=add('div','',strip);
  add('small',category,documentTitle);
  if(title)add('h1',title,documentTitle);
  const now=new Date(),timeZone='Asia/Kolkata';
  const stamp=add('time',now.toLocaleDateString('en-IN',{timeZone,day:'numeric',month:'long',year:'numeric'}),strip);
  stamp.setAttribute('datetime',now.toISOString());
  add('span',now.toLocaleTimeString('en-IN',{timeZone,hour:'2-digit',minute:'2-digit',hour12:true}).toUpperCase()+' IST',stamp);
  return image.decode().catch(()=>{brand.textContent='WECARE.DIGITAL';});
}

function documentFooter(doc:Document,target:HTMLElement,label:string,notice:string){
  const add=elementFactory(doc);
  const footer=add('footer','',target);
  const copy=add('div','',footer);
  if(notice){
    add('h3',label,copy);
    add('span',notice,copy);
  }
  const policies=add('nav','',copy);
  for(const [label,path] of [
    ['Terms of Service · wecare.digital/terms/',brandAssets.terms],
    ['Privacy Policy',brandAssets.privacy],
  ]){
    const policy=doc.createElement('a');
    policy.href=path;
    policy.textContent=label;
    policies.appendChild(policy);
  }
  const site=doc.createElement('a');site.href=website;site.className='site';
  const qr=doc.createElement('img');qr.src=websiteQr;qr.alt='Scan to visit wecare.digital';
  site.appendChild(qr);add('span','wecare.digital',site);footer.appendChild(site);
  return qr.decode();
}

export type Question={label:string;required?:boolean};
type Common={title:string;category:string;notice:string;action?:string};
type Content={text:string;questions?:never}|{text?:never;questions:readonly Question[];heading:string};

export default function DocumentPrint(props:Common & Content){
  const {title,category,notice,action='Print / Save as PDF',text,questions}=props;
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  async function print(){
    setBusy(true);setError(false);
    const frame=document.createElement('iframe');
    frame.title='Document print preview';
    frame.className='ph-no-capture ph-mask';
    frame.style.cssText='position:fixed;left:-200vw;top:0;width:210mm;height:297mm;border:none';
    document.body.appendChild(frame);
    try{
      const win=frame.contentWindow!,doc=win.document;
      doc.title='WECARE.DIGITAL - '+category;
      const style=doc.createElement('style');style.textContent=sheet;doc.head.appendChild(style);
      const add=elementFactory(doc);
      await masthead(doc,doc.body,title,category);
      function numberedTitle(parent:HTMLElement,number:string,value:string){
        const heading=add('h3','',parent);heading.className='numbered';
        const index=add('b',number+'.',heading);
        index.style.backgroundColor=numberFills[Math.max(0,Number(number)-1)%numberFills.length];
        add('span',value,heading);
      }
      if(questions&&'heading' in props){
        add('h2',props.heading);
        questions.forEach((q,i)=>{
          const item=add('section','');item.className='question';
          numberedTitle(item,String(i+1),q.label);
          if(q.required)add('small','Required',item);
        });
      }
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
      if(text&&/^1\. Document details\n/.test(text))add('h2','Document outline');
      let sectionNumber=0;
      if(text)for(const block of text.trim().split(/\n{2,}/)){
        const [lead,...rest]=block.split('\n');
        const numbered=lead.match(/^(\d{1,3})\. (.{1,60})$/);
        if(/^(Attachment summary|Selected source excerpts|Proposed clauses|Your instructions|Clauses to complete|Source notes to verify)$/.test(lead)){
          const heading=add('h2',lead);
          if(lead==='Proposed clauses'&&text.startsWith('Attachment summary\n'))heading.className='clauses';
          if(rest.length&&/^(Confidentiality|Payment terms|Dispute resolution|Termination)$/i.test(rest[0])){
            add('h3',rest.shift()!,doc.body).className='subject';
          }
        }else if(numbered){
          numberedTitle(doc.body,numbered[1],numbered[2]);
        }else if(/^(Confidentiality|Payment terms|Dispute resolution|Termination)$/i.test(lead)){
          add('h3',lead).className='subject';
        }else if(/^(Material Obligations|Deadlines|Ambiguities|Summary \(Document \d+, p\.\s*\d+\)|Document \d+ · .+)$/i.test(lead)){
          const subhead=add('h3',lead);
          subhead.style.borderLeftColor=numberFills[sectionNumber++%numberFills.length];
        }else{paragraph(block);continue;}
        if(rest.length)paragraph(rest.join('\n'));
      }
      await documentFooter(doc,doc.body,questions?'Before you use this sheet':'Disclaimer',notice);
      await doc.fonts.load('600 11pt Inter');await doc.fonts.ready;
      win.onafterprint=()=>frame.remove();
      win.focus();win.print();
      window.setTimeout(()=>frame.remove(),120000);
    }catch{frame.remove();setError(true);}
    finally{setBusy(false);}
  }
  return <div style={{marginBlock:18}}>
    <Button type="button" disabled={busy||!(questions?.length||text?.trim())} onClick={print}>{action}</Button>
    {!questions&&<p>Choose Save as PDF in the print dialog. The QR code opens wecare.digital. It contains no document text.</p>}
    {error&&<p role="alert">Print preview could not open. Check browser printing permissions and try again.</p>}
  </div>;
}

// Existing table reports keep their native pagination, warnings, watermarks and print exclusions.
// Put only the brand frame in a shadow tree so site navigation rules cannot hide its header.
export function useReportPrint(){
  React.useEffect(()=>{
    const nodes:HTMLElement[]=[];
    const images=[art,websiteQr].map(src=>{const img=new Image();img.src=src;return img;});
    function clear(){nodes.splice(0).forEach(node=>node.remove());}
    function prepare(){
      clear();
      document.querySelectorAll<HTMLElement>('.gl-page .gl-report').forEach(report=>{
        const box=document.createElement('div');
        const root=box.attachShadow({mode:'open'});
        const style=document.createElement('style');
        style.textContent=sheet.slice(sheet.indexOf('*{box-sizing'))+' :host{font:11pt/1.5 Inter,sans-serif;display:block;break-after:avoid}';
        root.appendChild(style);
        const content=document.createElement('div');
        root.appendChild(content);
        void masthead(document,content,'','REPORT').catch(()=>box.remove());
        report.prepend(box);
        const policies=document.createElement('div');
        const end=policies.attachShadow({mode:'open'});
        end.appendChild(style.cloneNode(true));
        const links=document.createElement('div');
        end.appendChild(links);
        void documentFooter(document,links,'','').catch(()=>policies.remove());
        report.appendChild(policies);
        nodes.push(box,policies);
      });
    }
    window.addEventListener('beforeprint',prepare);
    window.addEventListener('afterprint',clear);
    return ()=>{
      window.removeEventListener('beforeprint',prepare);
      window.removeEventListener('afterprint',clear);
      images.length=0;clear();
    };
  },[]);
}
