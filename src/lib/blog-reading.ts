/** Rendering-only normalization. Never rewrite stored article content or metadata. */
export interface ReadingNode {
  type?: string;
  nodes?: ReadingNode[];
  textData?: { text?: string; decorations?: Array<Record<string, any>> };
  headingData?: { level?: number };
  orderedListData?: { start?: number };
  migratedList?: boolean;
}
export interface ReadingSection {
  id: string;
  heading: string;
  blocks: ReadingNode[];
}
export function cleanReadingText(text: string): string {
  return text.replace(/&(?:amp;)?(?:#(?:x0*20|0*32|x0*a0|0*160)|nbsp);/gi,' ').replace(/\u00a0/g,' ');
}
const textNode = (text: string): ReadingNode => ({type:'TEXT',textData:{text}});
const paragraph = (nodes: ReadingNode[]): ReadingNode => ({type:'PARAGRAPH',nodes});
const mediaTypes = new Set(['IMAGE','GALLERY','GIF','VIDEO']);
const runText = (node: ReadingNode): string => cleanReadingText(node.textData?.text || '');
export function readingText(node: ReadingNode): string {
  return node.type === 'TEXT' ? runText(node) : (node.nodes || []).map(readingText).join('');
}
function label(text: string): string {
  return text.replace(/\*\*\*([^*]+)\*\*\*/g,'$1').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*]+)\*/g,'$1').trim();
}
const markerOnly = (text: string): boolean => !text.trim() || /^(?:(?:#{1,6}|[-+*]|\d+[.)]|>)\s*)?(?:[*_#\\\s]*)$/.test(cleanReadingText(text).trim());
const headingLevel = (node: ReadingNode) => Math.max(2,Math.min(6,Math.trunc(Number(node.headingData?.level)||2)));

/** Slice combined inline text without losing each run's formatting or link. */
function sliceRuns(runs: ReadingNode[], start: number, end: number): ReadingNode[] {
  let at=0;
  const result: ReadingNode[]=[];
  for(const run of runs){
    const text=runText(run), from=Math.max(0,start-at), to=Math.min(text.length,end-at);
    if(to>from)result.push({...run,textData:{...run.textData,text:text.slice(from,to)}});
    at+=text.length;
  }
  return result;
}
function splitRuns(runs: ReadingNode[]): ReadingNode[][] {
  const lines: ReadingNode[][]=[[]];
  for(const run of runs){
    const pieces=runText(run).split(/\r\n|\r|\n/);
    pieces.forEach((text,index)=>{
      if(index)lines.push([]);
      if(text)lines[lines.length-1].push({...run,textData:{...run.textData,text}});
    });
  }
  return lines;
}
function appendBlock(blocks: ReadingNode[], node: ReadingNode) {
  const previous=blocks[blocks.length-1];
  if(node.migratedList && previous?.migratedList && previous.type===node.type) {
    // Loose lists and repeated Markdown "1." markers are one numbered sequence.
    previous.nodes=[...(previous.nodes||[]),...(node.nodes||[])];
  } else blocks.push(node);
}
/** Parse structural Markdown across rich runs. Empty markers never produce headings or items.
 * Do not manufacture headings or infer text from missing markers. */
function parseRuns(runs: ReadingNode[], inList=false): ReadingNode[] {
  const blocks: ReadingNode[]=[];
  for(const line of splitRuns(runs)){
    const raw=line.map(runText).join('');
    const start=raw.length-raw.trimStart().length;
    const cleaned=raw.trimEnd().replace(/([.!?;:]|[ \t]+)\\$/,'$1').trimEnd();
    const value=cleaned.slice(start);
    if(markerOnly(value))continue;
    const heading=/^(#{1,6})[ \t]+/.exec(value);
    const bullet=/^[-+*][ \t]+/.exec(value);
    const ordered=/^(\d+)[.)][ \t]+/.exec(value);
    const quote=/^>[ \t]?/.exec(value);
    const prefix=heading||bullet||ordered||quote;
    const suffix=heading ? (/\s+#+$/.exec(value)?.[0].length||0) : 0;
    const body=sliceRuns(line,start+(prefix?.[0].length||0),cleaned.length-suffix);
    if(markerOnly(body.map(runText).join('')))continue;
    if(heading && !inList) {
      blocks.push({type:'HEADING',headingData:{level:Math.max(2,heading[1].length)},nodes:body});
    } else if((bullet||ordered) && !inList) {
      appendBlock(blocks,{type:ordered?'ORDERED_LIST':'BULLETED_LIST',migratedList:true,
        nodes:[{type:'LIST_ITEM',nodes:[paragraph(body)]}],...(ordered?{orderedListData:{start:Number(ordered[1])}}:{})});
    } else if(quote && !inList) {
      const previous=blocks[blocks.length-1];
      if(previous?.type==='BLOCKQUOTE')previous.nodes!.push(paragraph(body));
      else blocks.push({type:'BLOCKQUOTE',nodes:[paragraph(body)]});
    } else blocks.push(paragraph(body));
  }
  return blocks;
}
export function parseReadingText(content: string): ReadingNode[] {
  return parseRuns([textNode(content)]);
}
function normalizeNodes(nodes: ReadingNode[], inList=false): ReadingNode[] {
  const blocks: ReadingNode[]=[];
  for(const node of nodes){
    if(mediaTypes.has(node.type||''))continue; // not rendered on the existing text-only Blog
    if(node.type==='PARAGRAPH' && (node.nodes||[]).every(child=>child.type==='TEXT')){
      for(const block of parseRuns(node.nodes||[],inList))appendBlock(blocks,block);
      continue;
    }
    if(node.type==='TEXT'){
      const text=runText(node);
      if(text)blocks.push({...node,textData:{...node.textData,text}});
      continue;
    }
    if(node.type==='HEADING' && (node.nodes||[]).every(child=>child.type==='TEXT')){
      const runs=node.nodes||[], raw=runs.map(runText).join('');
      const start=raw.length-raw.trimStart().length;
      const value=raw.trim(), prefix=/^#{1,6}[ \t]+/.exec(value);
      const suffix=/\s+#+$/.exec(value);
      const children=sliceRuns(runs,start+(prefix?.[0].length||0),start+value.length-(suffix?.[0].length||0));
      if(!markerOnly(children.map(runText).join('')))blocks.push({...node,nodes:children,headingData:{...node.headingData,level:headingLevel(node)}});
      continue;
    }
    const children=normalizeNodes(node.nodes||[],inList||node.type==='LIST_ITEM');
    if(children.length && !markerOnly(children.map(readingText).join('')))blocks.push({...node,nodes:children});
  }
  return blocks;
}

/** Display-only reflow for a single long plain paragraph from the migrated archive.
 * Authored headings, paragraphs, lists and rich decorations take precedence.
 * No generated subheadings and no database/content changes. */
function prosePieces(text: string): string[] {
  const wordCount = (value: string) => value.trim().split(/\s+/).filter(Boolean).length;
  if(wordCount(text)<140 || /[\r\n`]|(?:\*\*|__)/.test(text))return [text];
  const starts=[0];
  // Only split at explicit end punctuation before a capitalized sentence.
  // Skip common abbreviations, initials and ellipses.
  for(const match of text.matchAll(/[.!?]+[”’"')\]]*\s+(?=[“‘"']?\p{Lu})/gu)){
    const end=(match.index ?? 0)+match[0].trimEnd().length;
    const before=text.slice(Math.max(0,end-32),end);
    if(/(?:\.\.\.|…\.)$/.test(before)||/\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|No|Fig|e\.g|i\.e|a\.m|p\.m)\.$/i.test(before)||/\b[A-Z]\.$/.test(before))continue;
    starts.push((match.index ?? 0)+match[0].length);
  }
  if(starts.length<5)return [text];
  const sentences=starts.map((start,index)=>text.slice(start,starts[index+1]??text.length).trim());
  const counts=sentences.map(wordCount);
  let remaining=counts.reduce((sum,n)=>sum+n,0),groupWords=0,first=0;
  const pieces: string[]=[];
  for(let i=0;i<sentences.length;i++){
    groupWords+=counts[i];
    remaining-=counts[i];
    // Keep short follow-up sentences attached and avoid a stranded last line.
    if(i>first && groupWords>=48 && remaining>=32 && (counts[i+1]||0)>=7){
      pieces.push(sentences.slice(first,i+1).join(' '));
      first=i+1;groupWords=0;
    }
  }
  if(first<sentences.length)pieces.push(sentences.slice(first).join(' '));
  return pieces.length>1&&pieces.join(' ').replace(/\s+/g,' ').trim()===text.replace(/\s+/g,' ').trim()?pieces:[text];
}

function reflowSinglePlainParagraph(blocks: ReadingNode[]): ReadingNode[] {
  if(blocks.length!==1||blocks[0].type!=='PARAGRAPH')return blocks;
  const runs=blocks[0].nodes||[];
  if(runs.length!==1||runs[0].type!=='TEXT'||runs[0].textData?.decorations?.length)return blocks;
  const parts=prosePieces(runText(runs[0]));
  if(parts.length===1)return blocks;
  return parts.map(text=>paragraph([{...runs[0],textData:{...runs[0].textData,text}}]));
}

export function readingSections(rich: ReadingNode[], fallback: string, title: string, author: string): ReadingSection[] {
  let blocks = rich.length ? normalizeNodes(rich) : parseReadingText(fallback);
  if (!blocks.some(node=>!markerOnly(readingText(node))) && fallback) blocks=parseReadingText(fallback);
  // Retire only exact standalone title/byline duplicates at article boundaries.
  // Do not remove an author's name or matching phrase inside the narrative.
  const identity = new Set([title,author,'By '+author].filter(Boolean).map(value=>label(cleanReadingText(value)).toLowerCase()));
  const duplicate = (node: ReadingNode | undefined) => !!node && ['PARAGRAPH','HEADING'].includes(node.type || '') && identity.has(label(readingText(node)).toLowerCase());
  let first = 0, last = blocks.length;
  while (first < last && duplicate(blocks[first])) first++;
  while (last > first && duplicate(blocks[last-1])) last--;
  blocks = reflowSinglePlainParagraph(blocks.slice(first,last));
  const isHeading = (node: ReadingNode) => node.type === 'HEADING' && !markerOnly(label(readingText(node)));
  const topLevel = Math.min(6,...blocks.filter(isHeading).map(headingLevel));
  const startsSection = (node: ReadingNode) => isHeading(node) && headingLevel(node)===topLevel;
  const sections: ReadingSection[] = [];
  for (const node of blocks) {
    if (!sections.length || startsSection(node)) sections.push({id:'post-section-'+(sections.length+1),heading:startsSection(node)?label(readingText(node)):'',blocks:[]});
    sections[sections.length-1].blocks.push(node);
  }
  return sections;
}

/** A contents list is useful for longer posts, never for an empty or short one. */
export function readingContents(sections: ReadingSection[]): ReadingSection[] {
  const headings = sections.filter(section=>section.heading);
  const words = sections.reduce((n, section)=>n+section.blocks.reduce((count,node)=>count+readingText(node).split(/\s+/).filter(Boolean).length,0),0);
  return headings.length >= 4 || (headings.length >= 3 && words >= 700) ? headings : [];
}
