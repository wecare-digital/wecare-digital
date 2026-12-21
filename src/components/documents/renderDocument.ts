import brandAssets from './brand.json';
import {paletteTokens} from '../../lib/design-tokens.generated';

const {website,websiteQr,lime,ink,numberFills,wordmark,markWidth,dot,waves}=brandAssets;
const logo='<path fill="#101110" fill-rule="nonzero" d="'+wordmark+'"/><circle cx="'+dot+'" cy="44" r="4" fill="#ff0047"/>';
function vector(width:number,height:number,body:string){
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'" width="'+width+'" height="'+height+'">'+body+'</svg>').replace(/'/g,'%27');
}
const compact=vector(markWidth,103,logo);
const art=vector(1050,172,
  '<defs><linearGradient id="lime" x2="92%" y2="18%"><stop stop-color="#c1f327"/><stop offset="1" stop-color="#e3fa95"/></linearGradient></defs>'+
  '<g transform="scale(1 .8)">'+waves.map((d,i)=>'<path d="'+d+'" '+(i%2?'fill="none" stroke="#123b2d" stroke-width="3"':'fill="url(#lime)"')+'/>').join('')+'</g>'+
  '<g transform="translate('+((1050-markWidth)/2)+' 34.5)">'+logo+'</g>');

function referenceId(now:Date){
  const day=now.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}).replace(/\D/g,'');
  const random=Array.from(crypto.getRandomValues(new Uint8Array(5)),v=>v.toString(16).padStart(2,'0')).join('');
  return 'WD-'+day+'-'+random.toUpperCase();
}
const sheet=`
@page{size:A4;margin:0}
@font-face{font-family:Inter;src:url('/fonts/InterVariable-4.1.woff2') format('woff2');font-weight:100 900}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:${ink};font:11pt/1.53 Inter,sans-serif;overflow-wrap:anywhere}
header{break-inside:avoid;break-after:avoid;margin-bottom:5mm}
a{color:inherit;text-decoration:none}
.brand,.brand img{width:210mm;height:34.4mm;display:block}
.brand{margin-left:-17mm}
.site{display:flex;align-items:center;flex-direction:column;gap:0;flex-shrink:0}
.site img{display:block;width:24mm;height:24mm}
.site span{font-size:8pt;font-weight:700}
aside{display:flex;align-items:flex-end;justify-content:space-between;gap:6mm;padding:7mm 0 5mm;border-bottom:1px solid #cdd3c8}
aside small,footer h3{font-size:8pt;font-weight:725;letter-spacing:.12em;text-transform:uppercase}
h1{font-size:24pt;line-height:1.16;letter-spacing:-.046em;margin:2mm 0 0}
time{flex:none;text-align:right;font-size:10pt;font-weight:640;font-variant-numeric:tabular-nums}
time span{display:block;font-size:9pt;font-weight:500;color:#464844}
h2{font-size:14.6pt;letter-spacing:-.026em;line-height:1.3;border-left:1.6mm solid ${lime};padding-left:2.5mm;margin:5mm 0 2mm;break-after:avoid}
h3{font-size:12pt;line-height:1.45;margin:3mm 0 1mm;break-after:avoid}
.clauses{margin-top:0}
p{white-space:pre-wrap;orphans:2;widows:2;color:#303630;margin:0 0 3mm}
h3.numbered{display:flex;align-items:baseline;gap:4mm;line-height:1.35;margin:0 0 1mm;padding-top:3mm}
p+.numbered,.question+.question{border-top:1px solid #e3e7df}
.numbered b{font-size:10pt;font-weight:735;min-width:8mm;text-align:center;border-radius:2.3mm;padding:1.5mm;flex:none}
.numbered+p{margin-left:12mm}
.subject{font-size:12pt;letter-spacing:.04em;color:#434541;border-bottom:1px solid #d5d7d2;padding-bottom:2mm}
.reference{font-size:9pt;color:#525550;white-space:nowrap}
mark{background:${paletteTokens.amberFill};color:inherit;font-weight:620;padding:0 .6mm}
.duration{font-weight:700;background:linear-gradient(transparent 57%,#e5fa9f 57%)}
.edit{display:block;margin:2mm 0;padding:2mm 3mm;border-left:1mm solid ${paletteTokens.amberEdge};background:#faf9f5;font-size:9.5pt;font-weight:450;break-inside:avoid}
.bullet{display:block;padding-left:4mm;text-indent:-4mm;margin-bottom:1mm}
.question{break-inside:avoid;padding-bottom:4mm}
.question small{display:block;margin-left:12mm;color:#525550}
.line{margin:7mm 0 0 12mm;border-bottom:1px dotted #909a89}
h3:not(.numbered):not(footer h3){border-left:1.5mm solid ${lime};padding-left:3mm}
footer{flex:none;width:210mm;height:34mm;display:flex;align-items:center;justify-content:space-between;gap:5mm;border-top:1.1mm solid ${lime};background:#effacb;padding:2mm 15mm 2mm 17mm;font-size:9.5pt}
footer h3{margin:0 0 1mm}
footer nav{display:flex;gap:2mm 5mm;flex-wrap:wrap;margin-top:2mm}
footer nav a{font-size:9pt;font-weight:650;text-decoration:underline;text-underline-offset:2pt}
table{border-collapse:collapse;width:100%;font-size:9pt}
td,th{padding:2mm;border-bottom:1px solid #ccd4c4;text-align:left}
tr{break-inside:avoid}
thead{display:table-header-group}
main{display:flex;flex-direction:column;width:210mm;height:296.8mm;break-after:page}
main:last-child{break-after:auto}
article{flex:1;padding:0 17mm;min-height:0}
.run{display:flex;align-items:center;justify-content:space-between;height:30mm;margin:0 17mm 6mm;border-bottom:1px solid #cdd3c8;gap:8mm}
.run img{width:35mm}
.run span{text-align:right;font-weight:650;font-size:10pt}
.base{display:flex;justify-content:space-between;padding:0 17mm;height:11mm;align-items:center;font-size:8pt;letter-spacing:.06em;font-weight:620}
.signature{display:flex;gap:12mm;margin:11mm 0 0 12mm}
.signature span{flex:1;border-top:1px solid #838b80;padding-top:1.5mm;font-size:9pt}
table{table-layout:fixed;overflow-wrap:anywhere;margin-bottom:3mm}
th{background:#f3f6ec}
.guide h3.numbered{padding-top:1.6mm}
.guide p{margin-bottom:1.7mm;line-height:1.4}
`;

function elementFactory(doc:Document){
  return function add(tag:string,value:string,parent:HTMLElement=doc.body){
    const node=doc.createElement(tag);node.textContent=value;parent.appendChild(node);return node;
  }
}

function masthead(doc:Document,target:HTMLElement,title:string,category:string,now:Date){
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
  const timeZone='Asia/Kolkata';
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
    ['Terms of Service',brandAssets.terms],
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
export type Common={title:string;category:string;notice:string;action?:string};
export type Content={text:string;questions?:never}|{text?:never;questions:readonly Question[];heading:string};

export type DocumentInput=Common & Content;
export type Section={heading:string;lines:string[];newPage?:boolean};
type Guide=Common & {sections:Section[]};
export async function renderDocument(doc:Document,props:DocumentInput|Guide|(Common & {report:HTMLElement})){
  const {category,title,notice}=props;
  const now=new Date();
  doc.title='WECARE.DIGITAL - '+category;
  const style=doc.createElement('style');
  style.textContent=sheet;
  doc.head.appendChild(style);
  const add=elementFactory(doc);
  await masthead(doc,doc.body,title,category,now);
  const questions='questions' in props?props.questions:undefined;
  const text='text' in props?props.text:undefined;
  function numberedTitle(parent:HTMLElement,number:string,value:string){
    const heading=add('h3','',parent);heading.className='numbered';
    const index=add('b',number,heading);
    index.style.backgroundColor=numberFills[Math.max(0,Number(number)-1)%numberFills.length];
    add('span',value,heading);
  }
  if(questions&&'heading' in props){
    add('h2',props.heading);
    questions.forEach((q,i)=>{
      const item=add('section','');item.className='question';
      numberedTitle(item,String(i+1),q.label);
      if(q.required)add('small','Required',item);
      for(let n=0;n<2;n++)add('div','',item).className='line';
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
        else for(const piece of part.split(/(\b\d+\s+(?:(?:business|working|calendar)\s+)?(?:hours?|days?|weeks?|months?|years?)\b)/gi)){
          if(/^\d+\s+(?:(?:business|working|calendar)\s+)?(?:hours?|days?|weeks?|months?|years?)$/i.test(piece))add('span',piece,lineNode).className='duration';
          else lineNode.appendChild(doc.createTextNode(piece));
        }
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
  if('report' in props){
    // Only copy plain text from the selected report. Never import markup or URLs.
    function visit(el:Element){
      const value=el.textContent?.trim();
      if(!value)return;
      if(el.matches('table')){
        const table=doc.createElement('table');
        doc.body.appendChild(table);
        for(const row of Array.from((el as HTMLTableElement).rows)){
          const group=row.parentElement?.tagName==='THEAD'
            ?table.tHead||table.createTHead():table.tBodies[0]||table.createTBody();
          const tr=group.insertRow();
          for(const cell of Array.from(row.cells)){
            const out=add(cell.tagName,cell.textContent||'',tr) as HTMLTableCellElement;
            out.colSpan=cell.colSpan;
          }
        }
      }else if(el.matches('h1,h2,h3,h4,h5,h6'))numberedTitle(doc.body,String(++sectionNumber),value);
      else if(el.matches('dt')&&el.nextElementSibling?.matches('dd')){
        paragraph(value+': '+el.nextElementSibling.textContent);
      }else if(el.matches('dd')&&el.previousElementSibling?.matches('dt'))return;
      else if(!el.querySelector('h1,h2,h3,h4,h5,h6,table,p,div,section,dl,dt,li,ul,ol')){
        paragraph((el.matches('li')?'• ':'')+value);
      }else for(const child of Array.from(el.childNodes)){
        if(child.nodeType===1)visit(child as Element);
        else if(child.nodeType===3&&child.textContent?.trim())paragraph(child.textContent);
      }
    }
    visit(props.report);
  }
  if('sections' in props){
    doc.body.classList.add('guide');
    let n=0;
    for(const section of props.sections){
      if(section.newPage){
        const heading=add('h2',section.heading);
        heading.className='clauses';
      }else numberedTitle(doc.body,String(++n),section.heading);
      if(section.lines.length)paragraph(section.lines.join('\n'));
    }
  }
  await documentFooter(doc,doc.body,questions?'Before you use this sheet':'Disclaimer',notice);

  await doc.fonts.load('600 11pt Inter');
  await doc.fonts.ready;
  paginate(doc,referenceId(now),category,title);
  await Promise.all(Array.from(doc.images,img=>img.decode()));
}

// Measure at the physical print width, with fonts loaded. Every page owns its
// own footer because browser engines fragment fixed footers inconsistently.
function paginate(doc:Document,ref:string,category:string,title:string){
  const add=elementFactory(doc);
  const header=doc.querySelector('header')!;
  const footer=doc.querySelector('footer')!;
  header.remove();footer.remove();
  const blocks=Array.from(doc.body.children) as HTMLElement[];
  doc.body.replaceChildren();
  const numbers:HTMLElement[]=[];
  let area:HTMLElement;
  function page(){
    const main=add('main','');
    area=add('article','',main);
    if(!numbers.length)area.appendChild(header);
    else{
      const run=add('div','',main);run.className='run';
      const logo=doc.createElement('img');logo.src=compact;logo.alt='WECARE.DIGITAL';
      run.appendChild(logo);
      add('span',title.length<=64?title:category,run);
      main.insertBefore(run,area);
    }
    main.appendChild(footer.cloneNode(true));
    const base=add('div','',main);base.className='base';
    add('span','REF   '+ref,base);
    numbers.push(add('span','',base));
  }
  function fits(){
    const last=area.lastElementChild;
    return !last||last.getBoundingClientRect().bottom<=area.getBoundingClientRect().bottom-14;
  }
  function split(block:HTMLElement){
    // A paragraph or unusually long field can occupy several sheets.
    // Break at a word boundary when possible, preserving all text.
    const value=block.innerText||block.textContent||'';
    const chars=Array.from(value);
    let start=0;
    while(start<chars.length){
      const part=add('p','',area);
      let lo=start,hi=Math.min(chars.length,start+6000);
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2);
        part.textContent=chars.slice(start,mid).join('');
        if(fits())lo=mid;else hi=mid-1;
      }
      if(lo===start){
        part.remove();
        if(!area.childElementCount)throw Error('No printable space');
        page();continue;
      }
      if(lo<chars.length){
        for(let k=lo;k>Math.max(start,lo-90);k--)if(/\s/.test(chars[k-1])){lo=k;break;}
      }
      part.textContent=chars.slice(start,lo).join('');start=lo;
      if(start<chars.length)page();
    }
  }
  function place(block:HTMLElement){
    if(block.classList.contains('clauses')&&area.childElementCount)page();
    area.appendChild(block);
    if(fits())return;
    block.remove();
    const carry:Element[]=[];
    while(area.lastElementChild?.matches('h2,h3')){
      carry.unshift(area.lastElementChild);area.lastElementChild.remove();
    }
    if(area.childElementCount)page();
    area.append(...carry,block);
    if(!fits()){const value=block.innerText;block.remove();block.textContent=value;split(block);}
  }
  page();
  for(const block of blocks){
    if(block.tagName!=='TABLE'){place(block);continue;}
    const source=block as HTMLTableElement;
    const rows=Array.from(source.tBodies[0]?.rows||[]);
    let table:HTMLTableElement|undefined;
    for(const row of rows){
      if(table){
        table.tBodies[0].appendChild(row);
        if(fits())continue;
        row.remove();
      }
      table=doc.createElement('table');
      if(source.tHead)table.appendChild(source.tHead.cloneNode(true));
      table.createTBody().appendChild(row);
      place(table);
      if(!table.isConnected)table=undefined;
    }
    if(!rows.length)place(source);
  }
  numbers.forEach((node,i)=>{node.textContent=(i+1)+' OF '+numbers.length;});
}
