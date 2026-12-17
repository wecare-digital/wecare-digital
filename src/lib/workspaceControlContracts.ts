/** Pure helpers shared by protected Workspace controls and release fixtures. */
/** Home/End jump to the first/last result only when the field has no text to edit. */
export function workspaceResultIndex(key: string, index: number, count: number, fieldHasText = false): number | null {
  if (key === 'Home' || key === 'End') {
    if (fieldHasText) return null;
    if (count <= 0) return -1;
    return key === 'Home' ? 0 : count - 1;
  }
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return null;
  if (count <= 0) return -1;
  if (index < 0 || index >= count) return key === 'ArrowDown' ? 0 : count - 1;
  return Math.max(0, Math.min(count - 1, index + (key === 'ArrowDown' ? 1 : -1)));
}
export function workspaceSearchIsCurrent(open: boolean, request: number, current: number): boolean {
  return open && request === current;
}

type AnchorRect = {left: number; right: number; top: number; bottom: number; width: number};
/** Actual measured panel width matters for calendars and swatches. */
export function workspacePopoverGeometry(anchor: AnchorRect, viewportWidth: number, viewportHeight: number,
  panelWidth: number, panelHeight: number, matchWidth: boolean, maxHeight: number, rtl: boolean, minWidth = 0) {
  const margin = 8, gap = 4;
  const availableWidth = Math.max(0, viewportWidth - margin * 2);
  const availableHeight = Math.max(0, viewportHeight - margin * 2);
  const width = Math.min(availableWidth, Math.max(0, matchWidth ? Math.max(anchor.width, minWidth) : panelWidth));
  const height = Math.min(availableHeight, Math.max(0, panelHeight || maxHeight), maxHeight);
  const below = viewportHeight - margin - anchor.bottom;
  const above = anchor.top - margin;
  const flip = height > below && above > below;
  const x = rtl ? anchor.right - width : anchor.left;
  return {
    top: Math.min(Math.max(margin, flip ? anchor.top - gap - height : anchor.bottom + gap), Math.max(margin, viewportHeight - margin - height)),
    left: Math.min(Math.max(margin, x), Math.max(margin, viewportWidth - margin - width)),
    width: matchWidth ? width : 0,
    placement: flip ? 'top' as const : 'bottom' as const,
  };
}

/** Append newly settled sources without moving the keyboard selection. Prefer the
 * canonical remote contact in its existing local slot. */
export function mergeWorkspaceMatches<T extends {type:string;id:string}>(previous:readonly T[], incoming:readonly T[]):T[] {
  const next:T[]=[]; const positions=new Map<string,number>();
  for(const item of [...previous,...incoming]) {
    const key=item.type+':'+(item.type==='contact'?item.id.replace(/^contact-(?:local-)?/,''):item.id);
    const i=positions.get(key);
    if(i===undefined){positions.set(key,next.length);next.push(item);}
    else if(item.type==='contact'&&next[i].id.startsWith('contact-local-')&&!item.id.startsWith('contact-local-'))next[i]=item;
  }
  return next;
}

/**
 * Rank only already-visible, authorized matches across the loaded source pages.
 * Exact displayed identifiers/titles beat prefixes and substrings. Equal scores
 * keep input order; records matched on a server-only field are retained, not
 * discarded. This is not a global index and does not imply complete coverage.
 */
export function rankWorkspaceMatches<T extends {type:string;id:string;title:string;subtitle?:string}>(
  rows:readonly T[], query:string,
): T[] {
  const normal = (value:string) => value.normalize('NFC').toLowerCase().trim().replace(/\s+/g,' ');
  const q = normal(query);
  if (!q) return [...rows];
  const tokens = q.split(' ');
  const score = (row:T) => {
    const prefix = row.type+'-';
    const id = row.id.startsWith(prefix) ? row.id.slice(prefix.length).replace(/^local-/, '') : row.id;
    const title = normal(row.title), identifier = normal(id), subtitle = normal(row.subtitle ?? '');
    const details = subtitle.split(' · ');
    if (identifier===q || title===q) return 6;
    if (details.includes(q)) return 5;
    if (identifier.startsWith(q) || title.startsWith(q)) return 4;
    if (details.some(field=>field.startsWith(q))) return 3;
    if ([title,identifier,subtitle].some(field=>field.includes(q))) return 2;
    const combined = [title,identifier,subtitle].join(' ');
    return tokens.every(token=>combined.includes(token)) ? 1 : 0;
  };
  return rows.map((row,index)=>({row,index,score:score(row)}))
    .sort((a,b)=>b.score-a.score || a.index-b.index)
    .map(item=>item.row);
}
