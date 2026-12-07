import { useCallback, useEffect, useRef, useState } from 'react';
import { shelfGeometry, shelfOffset } from '../../lib/publicShelfGeometry';

/** Shared native shelf controller. Stable content identity resets the track; an optional
 * historical archive anchor restores the original first post without scrolling the document. */
export function usePublicShelf<T extends HTMLElement>(items: readonly unknown[], anchorSlug?: string) {
  const shelfRef = useRef<T>(null);
  const [shelfProgress, setShelfProgress] = useState(0);
  const [canScrollShelf, setCanScrollShelf] = useState(false);
  const measureShelf = useCallback(() => {
    const el = shelfRef.current;
    if (!el) return;
    const measured = shelfGeometry(el.scrollWidth, el.clientWidth, el.scrollLeft);
    setCanScrollShelf(measured.canScroll);
    setShelfProgress(measured.progress);
  }, []);
  useEffect(() => {
    const el = shelfRef.current;
    if (!el) { setCanScrollShelf(false); setShelfProgress(0); return; }
    el.scrollLeft = 0;
    if (anchorSlug) {
      const anchor = Array.from(el.children).find(child => child.getAttribute('data-post-slug') === anchorSlug);
      if (anchor) {
        const rtl = getComputedStyle(el).direction === 'rtl';
        const cardRect = anchor.getBoundingClientRect();
        const shelfRect = el.getBoundingClientRect();
        el.scrollLeft += rtl ? cardRect.right - shelfRect.right + 4 : cardRect.left - shelfRect.left - 4;
      }
    }
    measureShelf();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureShelf);
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    window.addEventListener('resize', measureShelf);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measureShelf); };
  }, [items, anchorSlug, measureShelf]);
  const scrollShelf = (value: number) => {
    const el = shelfRef.current;
    if (!el) return;
    el.scrollLeft = shelfOffset(el.scrollWidth, el.clientWidth, value, getComputedStyle(el).direction === 'rtl');
    measureShelf();
  };
  return {shelfRef, shelfProgress, canScrollShelf, measureShelf, scrollShelf};
}
