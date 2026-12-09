/** Capture actual finite entrance animation starts before document navigation. */
export async function installHeroEntranceTrace(page) {
  await page.addInitScript(() => {
    const trace = [], seen = new WeakMap();
    Object.defineProperty(window, '__wcHeroEntranceTrace', {value: trace});
    document.addEventListener('animationstart', event => {
      if (!/rp-shutter-enter|rp-dot-enter|brand-mark-reveal/.test(event.animationName)) return;
      const counts = seen.get(event.target) || {};
      const key = event.animationName + event.pseudoElement;
      counts[key] = (counts[key] || 0) + 1;
      seen.set(event.target, counts);
      trace.push({name:event.animationName, count:counts[key]});
    }, true);
  });
}

export async function heroEntranceIssues(page) {
  return page.evaluate(async () => {
    const issues = [], reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const trace = window.__wcHeroEntranceTrace;
    if (!Array.isArray(trace)) return ['Missing entrance animation trace'];
    const marks = [...document.querySelectorAll('.home-head .rp-mark,.rh-layout .rp-mark')].filter(el=>el.getBoundingClientRect().width>0);
    const brows = [...document.querySelectorAll('.rh-eyebrow')].filter(el=>el.getBoundingClientRect().width>0);
    const ms = value => parseFloat(value) * (value.endsWith('ms') ? 1 : 1000);
    const valid = (style,name,duration,delay) => style.animationName.includes(name) && Math.abs(ms(style.animationDuration)-duration)<1 && Math.abs(ms(style.animationDelay)-delay)<1 && style.animationIterationCount==='1';
    for (const mark of marks) {
      const dot=mark.querySelector('.rp-mark-dot');
      if (!dot) { issues.push('Missing hero dot'); continue; }
      const shutterStyle=getComputedStyle(mark,'::before'), dotStyle=getComputedStyle(dot);
      if (reduce) {
        if (shutterStyle.animationName!=='none'||dotStyle.animationName!=='none') issues.push('Reduced motion must skip hero entrance');
      } else if (!valid(shutterStyle,'rp-shutter-enter',780,180)||!valid(dotStyle,'rp-dot-enter',500,720)) issues.push('Original shutter or dot timing missing');
    }
    const skipBadgeMotion=reduce||matchMedia('(forced-colors: active)').matches;
    for(const brow of brows){
      const badge=brow.querySelector('.brand-badge'),label=badge?.querySelector('.brand-badge-label'),logo=badge?.querySelector('.brand-mark');
      if(!badge||!label||!logo){issues.push('Missing canonical eyebrow mark or label');continue;}
      if([brow,badge,label].some(el=>{const s=getComputedStyle(el);return s.animationName!=='none'||s.opacity!=='1'||s.transform!=='none';})) issues.push('Eyebrow wrapper, fill and label must remain stationary');
      if(!matchMedia('(forced-colors: active)').matches&&getComputedStyle(badge).backgroundColor!=='rgb(209, 244, 112)') issues.push('Eyebrow must retain brand lime');
      const style=getComputedStyle(logo);
      if(skipBadgeMotion ? style.animationName!=='none' : !valid(style,'brand-mark-reveal',480,0)) issues.push('Shared brand mark reveal timing mismatch');
    }
    const animations=[...marks.flatMap(el=>el.getAnimations({subtree:true})),...brows.flatMap(el=>el.getAnimations({subtree:true}))].filter(a=>/rp-shutter-enter|rp-dot-enter|brand-mark-reveal/.test(a.animationName||''));
    await Promise.all(animations.map(a=>a.finished.catch(()=>{})));
    if(trace.some(e=>e.count>1)) issues.push('Entrance replayed on the same mounted element');
    if(!skipBadgeMotion&&brows.length&&!trace.some(e=>e.name.includes('brand-mark-reveal'))) issues.push('Expected brand mark reveal did not play');
    if(skipBadgeMotion&&trace.some(e=>e.name.includes('brand-mark-reveal'))) issues.push('Brand mark revealed despite reduced motion or forced colors');
    if(!reduce&&marks.length&&(!trace.some(e=>e.name.includes('rp-shutter-enter'))||!trace.some(e=>e.name.includes('rp-dot-enter'))))issues.push('Expected hero entrance did not play');
    for(const mark of marks){
      const dot=mark.querySelector('.rp-mark-dot');
      if(dot&&(getComputedStyle(dot).visibility!=='visible'||dot.getBoundingClientRect().width<=0))issues.push('Hero dot failed to settle');
    }
    return issues;
  });
}

/**
 * Record real active words from before navigation. The continuous rotation
 * must cross the first complete cycle and remain user-controllable.
 */
export async function installHeroTrace(page) {
  await page.addInitScript(() => {
    const trace = [];
    Object.defineProperty(window, '__wcHeroTrace', {value: trace});
    const record = () => {
      const mark = document.querySelector('h1.home-head .rp-mark, h1.rh-head .rp-mark, .rh-head[data-public-hero-visual-heading="true"] .rp-mark, .rh-decoration .rp-mark');
      // The noninteractive checkout loading shell has its own static word.
      // Exclude only that shell; retain the real hero's first word and every
      // subsequent transition so the full-cycle and pause checks stay strict.
      if (!mark || mark.closest('[data-checkout-route-loading]')) return;
      const active = mark.querySelector('.rp-cyc-word.on');
      if (!active) return;
      const word = active.textContent.trim();
      if (trace.at(-1)?.word !== word) {
        // Inline target colours are captured together with the active word;
        // computed colour can still be between slots during the transition.
        trace.push({word, time: performance.now(),
          tint: mark.style.backgroundColor,
          dot: mark.querySelector('.rp-mark-dot')?.style.backgroundColor || ''});
      }
    };
    new MutationObserver(record).observe(document, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
    record();
  });
}

export async function verifyHeroRotation(page, words, reduced) {
  const issues = [];
  if (await page.locator('.rp-control').count()) issues.push('Unexpected separate headline rotation control');
  if (!words.length) return {issues: [...issues, 'Missing rotating words'], trace: []};
  const toggle = page.locator('.rp-toggle');
  if (reduced || words.length === 1) {
    if (await toggle.isVisible()) issues.push('Unexpected rotation control in static mode');
    await page.waitForTimeout(5000);
    const trace = await page.evaluate(() => window.__wcHeroTrace || []);
    if (!trace.length || trace.some(entry => entry.word !== words[0])) issues.push('Rotation ignores reduced motion or static word');
    return {issues, trace};
  }
  // Observe two complete cycles and a further word. A one-shot or one-loop
  // introduction is not continuous rotation.
  try {
    await page.waitForFunction(count => window.__wcHeroTrace?.length >= count * 2 + 2, words.length,
      {timeout: Math.max(15000, (words.length * 2 + 2) * 3000 + 5000)});
  } catch { issues.push('Headline rotation did not continue beyond one cycle'); }
  const trace = await page.evaluate(() => window.__wcHeroTrace || []);
  if (trace.length < words.length * 2 + 2 || trace.some((entry, index) => entry.word !== words[index % words.length])) {
    issues.push('Incomplete or out-of-order continuous headline rotation');
  }
  if (await toggle.count() !== 1 || !await toggle.isVisible()) {
    issues.push('Missing interactive headline pill');
    return {issues, trace};
  }
  try {
    // A keyboard activation pauses the same existing visual pill. Moving focus
    // away must not restart it. Resume with a second activation.
    await toggle.press('Space');
    if (await toggle.getAttribute('aria-pressed') !== 'true') issues.push('Headline pause did not activate');
    await toggle.evaluate(el => el.blur());
    const stoppedAt = await page.evaluate(() => window.__wcHeroTrace.length);
    await page.waitForTimeout(2800);
    if (await page.evaluate(() => window.__wcHeroTrace.length) !== stoppedAt) issues.push('Headline continues when explicitly paused');
    await toggle.press('Space');
    if (await toggle.getAttribute('aria-pressed') !== 'false') issues.push('Headline resume did not activate');
    await page.waitForFunction(count => window.__wcHeroTrace.length > count, stoppedAt, {timeout: 6000});
    // Freeze only this test's browser before settled geometry and contrast
    // measurements. The actual default site remains continuously rotating.
    await toggle.press('Space');
    await toggle.evaluate(el => el.blur());
    await page.waitForTimeout(600);
  } catch { issues.push('Headline pause/resume keyboard interaction failed'); }
  return {issues, trace};
}
