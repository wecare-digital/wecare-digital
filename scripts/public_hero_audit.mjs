/** Capture any transient re-arming before hydration, including a class
 * added and removed within one mutation delivery. No real network traffic. */
export async function installHeroEntranceTrace(page) {
  await page.addInitScript(() => {
    const trace = [];
    Object.defineProperty(window, '__wcHeroEntranceTrace', {value: trace});
    const armed = '.home-head .rp-mark.is-armed,.rh-layout.is-armed,.rh-layout .rp-mark.is-armed,.cb.is-armed';
    const record = node => {
      if (!(node instanceof Element)) return;
      if (node.matches(armed) || node.querySelector(armed)) trace.push('armed hero');
    };
    new MutationObserver(records => {
      for (const entry of records) {
        if (entry.type === 'attributes' && entry.target instanceof Element &&
            entry.target.matches('.rh-layout,.home-head .rp-mark,.rh-layout .rp-mark,.cb') &&
            (entry.target.classList.contains('is-armed') || entry.oldValue?.split(/\s+/).includes('is-armed'))) trace.push('hero class rearmed');
        for (const node of entry.addedNodes) record(node);
      }
      if (document.querySelector(armed)) trace.push('armed hero');
    }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class'],attributeOldValue:true});
  });
}

export async function heroEntranceIssues(page) {
  return page.evaluate(() => {
    if (!Array.isArray(window.__wcHeroEntranceTrace)) return ['Missing first-paint hero trace'];
    if (window.__wcHeroEntranceTrace.length || document.querySelector('.rh-layout.is-armed,.home-head .rp-mark.is-armed,.rh-layout .rp-mark.is-armed,.cb.is-armed')) return ['Hero or closing panel replayed an entrance after first paint'];
    const issues = [];
    for (const dot of document.querySelectorAll('.home-head .rp-mark-dot,.rh-layout .rp-mark-dot')) {
      const style = getComputedStyle(dot);
      if (style.visibility !== 'visible' || Number(style.opacity) !== 1 || dot.getBoundingClientRect().width <= 0) issues.push('Hero dot not fully visible');
    }
    for (const action of document.querySelectorAll('.cb .cb-cta,.cb .cb-points li')) {
      const style = getComputedStyle(action);
      if (style.visibility !== 'visible' || Number(style.opacity) !== 1 || style.pointerEvents === 'none') issues.push('Closing content or action hidden pending reveal');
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
