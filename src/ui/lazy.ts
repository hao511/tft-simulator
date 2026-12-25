/** Distance from the visible area, in or outside of a scrolling list. */
const MARGIN = '150px';
const waiting = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

/**
 * Calls back when an element comes close to the visible area. Long lists fetch their pictures this
 * way, because the browser's own `loading="lazy"` starts so far ahead that it fetches nearly all.
 * The returned function stops waiting.
 */
export function whenNear(el: Element, fn: () => void): () => void {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) waiting.get(e.target)?.();
    },
    { rootMargin: MARGIN, scrollMargin: MARGIN },
  );
  waiting.set(el, fn);
  observer.observe(el);
  return () => observer?.unobserve(el);
}
