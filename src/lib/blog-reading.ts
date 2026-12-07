/** Rendering-only normalization. Never rewrite stored article content or metadata. */
export interface ReadingNode {
  type?: string;
  nodes?: ReadingNode[];
  textData?: { text?: string; decorations?: Array<Record<string, any>> };
  headingData?: { level?: number };
  orderedListData?: { start?: number };
}
export interface ReadingSection {
  id: string;
  heading: string;
  blocks: ReadingNode[];
}

export function cleanReadingText(text: string): string {
  // Only known escaped space artifacts: do not decode arbitrary HTML.
  return text.replace(/&(?:amp;)?(?:#(?:x0*20|0*32|x0*a0|0*160)|nbsp);/gi, ' ').replace(/\u00a0/g, ' ');
}

function cleanLine(text: string): string {
  // Markdown hard-break escapes from migrated prose, including standalone "\" lines.
  // Keep literal internal backslashes and escaped content.
  return cleanReadingText(text).replace(/(^|[.!?;:]|[ \t]+)\\[ \t]*(?=\r?$)/gm, '$1');
}
const textNode = (text: string): ReadingNode => ({type:'TEXT',textData:{text}});
const paragraph = (text: string): ReadingNode => ({type:'PARAGRAPH',nodes:[textNode(text)]});

export function readingText(node: ReadingNode): string {
  return node.type === 'TEXT' ? cleanReadingText(node.textData?.text || '') : (node.nodes || []).map(readingText).join('');
}
function label(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*]+)\*/g,'$1').trim();
}

/** Plain-text migration fallback supports actual Markdown headings, flat lists and quotes.
 * No truncation, generated headings or rewriting of prose. */
export function parseReadingText(content: string): ReadingNode[] {
  const blocks: ReadingNode[] = [];
  let list: ReadingNode | undefined;
  for (const source of cleanLine(content).split(/\r?\n/)) {
    const line = source.trim();
    if (!line || line === '\\') { list = undefined; continue; }
    const heading = /^(#{1,6})[ \t]+(.+)$/.exec(line);
    const bullet = /^[-+*][ \t]+(.+)$/.exec(line);
    const ordered = /^(\d+)[.)][ \t]+(.+)$/.exec(line);
    if (heading) {
      list = undefined;
      blocks.push({type:'HEADING',headingData:{level:heading[1].length >= 3 ? 3 : 2},nodes:[textNode(heading[2])]});
    } else if (bullet || ordered) {
      const type = ordered ? 'ORDERED_LIST' : 'BULLETED_LIST';
      if (!list || list.type !== type) {
        list = {type,nodes:[],...(ordered ? {orderedListData:{start:Number(ordered[1])}} : {})};
        blocks.push(list);
      }
      list.nodes!.push({type:'LIST_ITEM',nodes:[paragraph((ordered ? ordered[2] : bullet![1]))]});
    } else {
      list = undefined;
      const quote = /^>[ \t]?(.*)$/.exec(line);
      if (quote) {
        const previous = blocks[blocks.length-1];
        if (previous?.type === 'BLOCKQUOTE') previous.nodes!.push(paragraph(quote[1]));
        else blocks.push({type:'BLOCKQUOTE',nodes:[paragraph(quote[1])]});
      } else blocks.push(paragraph(line));
    }
  }
  return blocks;
}

/** Prefer structured nodes. A single unformatted migrated paragraph may itself contain
 * Markdown syntax; parse only that case, preserving all genuine rich marks and links. */
function normalizeNodes(nodes: ReadingNode[]): ReadingNode[] {
  return nodes.flatMap(node => {
    if (node.type === 'PARAGRAPH' && node.nodes?.length === 1 &&
        node.nodes[0].type === 'TEXT' && !node.nodes[0].textData?.decorations?.length) {
      return parseReadingText(node.nodes[0].textData?.text || '');
    }
    if (node.type === 'TEXT') return [{...node,textData:{...node.textData,text:cleanReadingText(node.textData?.text || '')}}];
    const children = normalizeNodes(node.nodes || []);
    if (node.type === 'PARAGRAPH' && !children.some(child => readingText(child).trim())) return [];
    return [{...node,nodes:children}];
  });
}

export function readingSections(rich: ReadingNode[], fallback: string, title: string, author: string): ReadingSection[] {
  let blocks = rich.length ? normalizeNodes(rich) : parseReadingText(fallback);
  // Retire only exact standalone title/byline duplicates at article boundaries.
  // Do not remove an author's name or matching phrase inside the narrative.
  const identity = new Set([title,author,'By '+author].filter(Boolean).map(value=>label(cleanReadingText(value)).toLowerCase()));
  const duplicate = (node: ReadingNode | undefined) => !!node && ['PARAGRAPH','HEADING'].includes(node.type || '') && identity.has(label(readingText(node)).toLowerCase());
  let first = 0, last = blocks.length;
  while (first < last && duplicate(blocks[first])) first++;
  while (last > first && duplicate(blocks[last-1])) last--;
  blocks = blocks.slice(first,last);
  const isHeading = (node: ReadingNode) => node.type === 'HEADING' && Boolean(label(readingText(node)));
  const hasMajor = blocks.some(node => isHeading(node) && Number(node.headingData?.level || 2) < 3);
  const startsSection = (node: ReadingNode) => isHeading(node) && (!hasMajor || Number(node.headingData?.level || 2) < 3);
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
