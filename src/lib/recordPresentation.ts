/** Shared record presentation. Counts are loaded records, not global totals. */
export type RecordCoverage = 'complete' | 'partial' | 'stale';
export function recordCoverageState(hasRows: boolean, coverage: RecordCoverage) {
  return hasRows ? coverage === 'complete' ? 'ready' : coverage : coverage === 'complete' ? 'empty' : 'incomplete';
}
export function loadedPageWindow(count: number, size: number, requested: number) {
  const loaded = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const pageSize = Number.isFinite(size) ? Math.max(1, Math.floor(size)) : 1;
  const pages = Math.max(1, Math.ceil(loaded / pageSize));
  const page = Math.min(pages, Math.max(1, Number.isFinite(requested) ? Math.floor(requested) : 1));
  return { pages, page, first: loaded ? (page - 1) * pageSize + 1 : 0, last: Math.min(page * pageSize, loaded) };
}
export function recordSurfaceStyle(role: 'metric' | 'record') {
  return { boxSizing:'border-box', minWidth:0, border:role === 'metric' ? '1px solid var(--public-hairline)' : '1px solid var(--public-card-hairline)', borderRadius:'var(--public-card-radius)', background:'var(--public-bg)', overflowWrap:'anywhere', boxShadow:'none' } as const;
}
export function tableRowShortcut(event: { defaultPrevented: boolean; button: number; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; target: EventTarget | null; currentTarget: HTMLElement }) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const row = event.currentTarget;
  const target = event.target as Element | null;
  if (!target || !row.contains(target) || typeof target.closest !== 'function') return false;
  const control = target.closest('a,button,input,select,textarea,label,summary,details,[role="button"],[role="link"],[role="checkbox"],[role="menuitem"],[role="switch"],[contenteditable="true"],[data-row-action]');
  if (control && control !== row && row.contains(control)) return false;
  const selection = row.ownerDocument.getSelection?.();
  if (selection && !selection.isCollapsed && ((selection.anchorNode && row.contains(selection.anchorNode)) || (selection.focusNode && row.contains(selection.focusNode)))) return false;
  return true;
}
