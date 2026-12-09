/** Read-only presentation observation; never changes the DOM or provider traffic. */
export function inspectMapProviderPresentation(root) {
  const selector = [
    '.gm-style-cc',
    'a[aria-label="Google Maps"]',
    'a[aria-label^="Open this area in Google Maps"]',
    'img[alt="Google"]',
    'img[alt="Google Maps"]',
    'a[aria-label^="Terms"]',
    'a[aria-label^="Report a map error"]',
  ].join(',');
  const nodes = [...root.querySelectorAll(selector)];
  const logos = [...root.querySelectorAll('a[aria-label="Google Maps"],a[aria-label^="Open this area in Google Maps"],img[alt="Google"],img[alt="Google Maps"]')];
  const legal = [...root.querySelectorAll('.gm-style-cc,a[aria-label^="Terms"],a[aria-label^="Report a map error"]')];
  const visible = node => {
    const box = node.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return false;
    for (let el = node; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' ||
          style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
    }
    return true;
  };
  return { recognized: nodes.length, visible: nodes.filter(visible).length,
    exemption: !!root.closest('[data-google-attribution-exemption="true"]'),
    logoRecognized: logos.length, logoVisible: logos.filter(visible).length,
    legalRecognized: legal.length, legalVisible: legal.filter(visible).length,
    crossOriginFrame: !!root.querySelector('iframe') };
}

export function inspectClimateSourceRemarks(root) {
  const phrases = [
    'Google Maps',
    'Source: Includes weather data from Google.',
    'Source: Includes air quality data from Google',
    '気象データ提供：株式会社ウェザーニューズ',
    '날씨 정보 제공: 웨더뉴스',
  ];
  const text = root.innerText || '';
  // Only counts/known label names; never return page content or provider URLs.
  return {
    creditRows: root.querySelectorAll('.vl-credit,.vl-live-place-credit,.ui-location-credit,.nc-compare-attribution').length,
    remarks: phrases.filter(phrase => text.split(/\r?\n/).some(line => line.trim() === phrase) ||
      (phrase !== 'Google Maps' && text.includes(phrase))),
  };
}
