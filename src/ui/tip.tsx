import { type PointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';

/** One tooltip for the whole app. Mouse users hover, touch users press and hold. */
interface TipState {
  anchor: DOMRect | null;
  content: (() => ReactNode) | null;
  show: (el: Element, content: () => ReactNode) => void;
  hide: () => void;
}
export const useTipStore = create<TipState>((set) => ({
  anchor: null,
  content: null,
  show: (el, content) => set({ anchor: el.getBoundingClientRect(), content }),
  hide: () => set((s) => (s.content ? { anchor: null, content: null } : s)),
}));

const HOLD_MS = 420;
let hold: ReturnType<typeof setTimeout> | undefined;
/** A press that opened the tooltip must not also count as a click. */
let swallowClick = false;

if (typeof window !== 'undefined') {
  window.addEventListener(
    'click',
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
  window.addEventListener('scroll', () => useTipStore.getState().hide(), true);
}

export interface TipProps {
  onPointerEnter: (e: PointerEvent) => void;
  onPointerLeave: () => void;
  onPointerDownCapture: (e: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
}

/** Props that give an element a tooltip. */
export function tip(content: () => ReactNode): TipProps {
  const { show, hide } = useTipStore.getState();
  const release = () => clearTimeout(hold);
  return {
    onPointerEnter(e) {
      if (e.pointerType === 'mouse' && !e.buttons) show(e.currentTarget, content);
    },
    onPointerLeave() {
      release();
      hide();
    },
    onPointerDownCapture(e) {
      hide();
      release();
      if (e.pointerType === 'mouse') return;
      swallowClick = false;
      const el = e.currentTarget;
      hold = setTimeout(() => {
        swallowClick = true;
        show(el, content);
      }, HOLD_MS);
    },
    onPointerUp: release,
    onPointerCancel: release,
  };
}

const GAP = 10;

export function TipLayer() {
  const { anchor, content } = useTipStore();
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the size depends on the content
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return setAt(null);
    const { width, height } = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    // Beside the anchor when there is room, otherwise above or below it.
    let x = anchor.right + GAP;
    let y = anchor.top + anchor.height / 2 - height / 2;
    if (x + width > vw - GAP) x = anchor.left - GAP - width;
    if (x < GAP) {
      x = anchor.left + anchor.width / 2 - width / 2;
      y = anchor.top - GAP - height;
      if (y < GAP) y = anchor.bottom + GAP;
    }
    setAt({
      x: Math.max(GAP, Math.min(vw - width - GAP, x)),
      y: Math.max(GAP, Math.min(vh - height - GAP, y)),
    });
  }, [anchor, content]);
  if (!content) return null;
  return (
    <div
      ref={ref}
      className="tip"
      role="tooltip"
      style={at ? { left: at.x, top: at.y } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      {content()}
    </div>
  );
}
