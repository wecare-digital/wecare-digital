/** Native horizontal shelf geometry, independent of page content or the DOM. */
export function shelfGeometry(scrollWidth: number, clientWidth: number, scrollLeft: number) {
  const travel = Math.max(0, scrollWidth - clientWidth);
  return {canScroll:travel > 1, progress:travel > 1 ? Math.round(Math.max(0, Math.min(100, Math.abs(scrollLeft) / travel * 100)) * 10) / 10 : 0};
}
export function shelfOffset(scrollWidth: number, clientWidth: number, value: number, rtl: boolean) {
  const travel = Math.max(0, scrollWidth - clientWidth);
  if (travel <= 1 || !Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(100, value));
  return clamped === 0 ? 0 : (rtl ? -1 : 1) * travel * clamped / 100;
}
