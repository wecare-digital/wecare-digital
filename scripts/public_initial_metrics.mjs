// Provider-free aggregate evidence. Never retain request URLs, query values, cookies or response bodies.
export function capturePublicInitialMetrics(input) {
  // Playwright serializes this function into the page. Keep it self-contained.
  const sample = input ?? {
    entries: performance.getEntriesByType('resource').map(entry => {
      let url;
      try { url = new URL(entry.name,location.href); } catch { /* Unrecognized resource. */ }
      return {origin:url?.origin,hostname:url?.hostname,pathname:url?.pathname,
        initiatorType:entry.initiatorType,contentType:entry.contentType,
        transferSize:entry.transferSize,encodedBodySize:entry.encodedBodySize};
    }),
    navigation: performance.getEntriesByType('navigation')[0],
    origin: location.origin,
    observed: window.__wcPublicAuditMetrics,
    layoutShiftTrace: window.__wcLayoutShiftTrace,
    observationMs: performance.now(),
    fcpMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
  };
  const empty = () => ({count:0,knownTransferBytes:0,encodedBodyBytes:0,zeroTransferEntries:0});
  const types = ['font','css','image','script','media','other'];
  const resources = {sameOrigin:empty(),crossOrigin:empty()};
  const resourceTypes = Object.fromEntries(types.map(type => [type,{sameOrigin:empty(),crossOrigin:empty()}]));
  const initiators = Object.create(null);
  const size = value => Number.isFinite(value) && value > 0 ? value : 0;
  const add = (group, entry) => {
    group.count++;
    group.knownTransferBytes += size(entry.transferSize);
    group.encodedBodyBytes += size(entry.encodedBodySize);
    if (!size(entry.transferSize)) group.zeroTransferEntries++;
  };
  const classify = entry => {
    const mime = String(entry.contentType || '').split(';',1)[0].trim().toLowerCase();
    const path = String(entry.pathname || '').toLowerCase();
    const initiator = entry.initiatorType;
    if (/^(font\/|application\/(font-woff|x-font-))/.test(mime) || /\.(woff2?|ttf|otf|eot)$/.test(path)) return 'font';
    if (mime === 'text/css' || /\.css$/.test(path) || (entry.hostname === 'fonts.googleapis.com' && /^\/css2?$/.test(path))) return 'css';
    if (mime.startsWith('image/') || ['img','image'].includes(initiator) || /\.(avif|webp|png|jpe?g|gif|svg|ico|bmp)$/.test(path)) return 'image';
    if (/(javascript|ecmascript)$/.test(mime) || initiator === 'script' || /\.(mjs|cjs|js)$/.test(path)) return 'script';
    if (/^(audio|video)\//.test(mime) || ['audio','video','track'].includes(initiator) || /\.(mp4|webm|mp3|ogg|wav)$/.test(path)) return 'media';
    return 'other';
  };
  for (const entry of sample.entries) {
    const side = entry.origin === sample.origin ? 'sameOrigin' : 'crossOrigin';
    add(resources[side],entry);
    add(resourceTypes[classify(entry)][side],entry);
    const initiator = entry.initiatorType || 'other';
    initiators[initiator] = (initiators[initiator] || 0) + 1;
  }
  const nav = sample.navigation;
  return {...sample.observed,observationMs:sample.observationMs,
    ttfbMs:nav?.responseStart || null,domContentLoadedMs:nav?.domContentLoadedEventEnd || null,
    loadEventEndMs:nav?.loadEventEnd || null,fcpMs:sample.fcpMs ?? null,
    navigationTransferBytes:nav?.transferSize || null,resources,initiators,resourceTypes,
    layoutShiftTrace:sample.layoutShiftTrace ?? null};
}
