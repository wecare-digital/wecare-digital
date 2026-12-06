// Browser-only, bounded layout shift attribution. No text, IDs, arbitrary class
// names, URLs or account data leave the page. Sources are affected regions,
// not proof that a particular element caused the shift.
export function installPublicLayoutShiftTrace() {
  const supported = typeof PerformanceObserver !== 'undefined' &&
    PerformanceObserver.supportedEntryTypes?.includes('layout-shift');
  const trace = supported ? [] : null;
  Object.defineProperty(window, '__wcLayoutShiftTrace', {value:trace});
  if (!supported) return;
  const regions = [
    ['.vl-clock-group','climate-clock'],
    ['.nc-v13-current','climate-current'],
    ['.vl-live-side-map','climate-map'],
    ['.nc-v13-health','climate-health'],
    ['.nc-v13-context','climate-context'],
    ['.nc-v10-trend-grid','climate-trends'],
    ['.vl-live-map-search','climate-search'],
    ['.vl-live-workspace-location','climate-location'],
    ['.vl-live-connected-workspace','climate-layout'],
    ['[data-checkout-route-loading]','checkout-loading'],
    ['.unified-checkout-container','checkout-content'],
    ['header.hdr','header'],
    ['.rh-shell,.home-head','hero'],
    ['.home-flow-panel','home-trace'],
    ['main','main'],
    ['footer','footer'],
  ];
  const regionOf = node => {
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    return regions.find(([selector]) => element?.closest?.(selector))?.[1] || 'other';
  };
  const rect = r => r && [r.x,r.y,r.width,r.height].every(Number.isFinite) ?
    [r.x,r.y,r.width,r.height].map(n => Math.round(n)) : null;
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput || !Number.isFinite(entry.value) || entry.value <= 0 ||
          !Number.isFinite(entry.startTime)) continue;
      trace.push({
        timeMs:Math.round(entry.startTime), value:entry.value,
        affected:Array.from(entry.sources || []).slice(0,5).map(source => ({
          region:regionOf(source.node),
          before:rect(source.previousRect), after:rect(source.currentRect),
        })),
      });
    }
    trace.sort((a,b) => b.value-a.value || a.timeMs-b.timeMs);
    trace.splice(8);
  });
  observer.observe({type:'layout-shift',buffered:true});
}
