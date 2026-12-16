/** Pure helpers shared by protected Workspace controls and release fixtures. */
export function workspaceResultIndex(key: string, index: number, count: number): number | null {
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
export function mergeWorkspaceMatches<T extends {type:string;id:string;title?:string;subtitle?:string}>(previous:readonly T[], incoming:readonly T[], query = ''):T[] {
  const next:T[]=[]; const positions=new Map<string,number>();
  for(const item of [...previous,...incoming]) {
    const key=item.type+':'+(item.type==='contact'?item.id.replace(/^contact-(?:local-)?/,''):item.id);
    const i=positions.get(key);
    if(i===undefined){positions.set(key,next.length);next.push(item);}
    else if(item.type==='contact'&&next[i].id.startsWith('contact-local-')&&!item.id.startsWith('contact-local-'))next[i]=item;
  }
  // Rank only the authorized rows already loaded. Stable ties retain source order.
  const term = query.trim().toLowerCase();
  if (!term) return next;
  const score = (item: T) => {
    const title = (item.title || '').toLowerCase();
    const details = (item.subtitle || '').toLowerCase().split(' · ');
    if (title === term || details.includes(term)) return 0;
    if (title.startsWith(term)) return 1;
    if (title.includes(term)) return 2;
    return 3;
  };
  return next.map(item => ({item, rank: score(item)}))
    .sort((a, b) => a.rank - b.rank).map(entry => entry.item);
}
