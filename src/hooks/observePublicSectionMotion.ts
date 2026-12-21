import { REDUCED_MOTION_QUERY } from '../lib/motion';

/** Route-local finite section motion: one observer, no scrolling listeners,
 * no pre-hidden content and no layout-affecting animation. */
export function observePublicSectionMotion(): (() => void) | undefined {
  if (typeof IntersectionObserver === 'undefined' || typeof window.matchMedia !== 'function') return;
  const reduced = window.matchMedia(REDUCED_MOTION_QUERY);
  const forced = window.matchMedia('(forced-colors: active)');
  if (reduced.matches || forced.matches) return;
  const ignored = '.home-shell,.reading-card,.post-article-header,.cb,[data-public-task-frame],[data-public-shelf-card],[data-public-control-shelf],dialog,[role="dialog"],[role="tabpanel"],[data-public-motion-in]';
  const targets = Array.from(document.querySelectorAll<HTMLElement>('main h2')).filter(el => {
    if (el.closest(ignored) || el.querySelector('button,a,input,select,textarea') || el.contains(document.activeElement)) return false;
    return true;
  });
  if (!targets.length) return;
  const pending = new Set(targets);
  const armed = new Set<HTMLElement>();
  const playing = new Set<HTMLElement>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (pending.delete(el)) {
        // Initial visible/above-fold headings never animate. The initial
        // observer batch supplies geometry without synchronous layout reads.
        if (entry.boundingClientRect.width > 0 && entry.boundingClientRect.height > 0 &&
            !entry.isIntersecting && entry.boundingClientRect.top >= (entry.rootBounds?.bottom ?? window.innerHeight)) armed.add(el);
        else observer.unobserve(el);
        continue;
      }
      if (!entry.isIntersecting || entry.intersectionRatio <= 0 || !armed.delete(el)) continue;
      observer.unobserve(el);
      if (reduced.matches || forced.matches || document.visibilityState === 'hidden' || el.contains(document.activeElement) || getComputedStyle(el).animationName !== 'none') continue;
      playing.add(el);
      el.setAttribute('data-public-section-reveal','');
    }
    if (!armed.size && !pending.size) observer.disconnect();
  }, { threshold: .05 });
  const settle = () => {
    observer.disconnect();
    armed.clear();
    pending.clear();
    for (const el of playing) el.removeAttribute('data-public-section-reveal');
    playing.clear();
  };
  const change = () => { if (reduced.matches || forced.matches || document.visibilityState === 'hidden') settle(); };
  const focus = (event: FocusEvent) => {
    const node = event.target;
    if (!(node instanceof Element)) return;
    for (const el of playing) if (el.contains(node)) {el.removeAttribute('data-public-section-reveal');playing.delete(el);}
  };
  const finish = (event: AnimationEvent) => {
    if (event.animationName !== 'public-section-arrive' || !(event.target instanceof HTMLElement)) return;
    event.target.removeAttribute('data-public-section-reveal');
    playing.delete(event.target);
  };
  targets.forEach(el => observer.observe(el));
  for (const query of [reduced,forced]) {
    if (query.addEventListener) query.addEventListener('change',change);
    else query.addListener?.(change);
  }
  document.addEventListener('visibilitychange',change);
  document.addEventListener('focusin',focus);
  document.addEventListener('animationend',finish);
  return () => {
    settle();
    for (const query of [reduced,forced]) {
      if (query.removeEventListener) query.removeEventListener('change',change);
      else query.removeListener?.(change);
    }
    document.removeEventListener('visibilitychange',change);
    document.removeEventListener('focusin',focus);
    document.removeEventListener('animationend',finish);
  };
}
