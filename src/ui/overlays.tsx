import { type ReactNode, useEffect, useRef } from 'react';
import type { GameData } from '../data/types.ts';
import { useLang } from '../i18n/index.ts';
import { findUnit } from '../state/edit.ts';
import { useStore } from '../state/store.ts';
import { costClass, IconButton, ItemArt, UnitArt } from './common.tsx';
import { useDrag } from './drag.ts';

/** Modal window. Closes with Escape, the button or a click next to it. */
export function Dialog(props: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useLang();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape and the button do the same
    <dialog
      ref={ref}
      className="dialog"
      aria-label={props.title}
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) props.onClose();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{props.title}</h2>
          <IconButton icon="close" label={t('close')} onClick={props.onClose} />
        </header>
        {props.children}
      </div>
    </dialog>
  );
}

const TOAST_MS = 3800;

/** Short message at the bottom. Sits in the top layer so that open dialogs do not cover it. */
export function ToastLayer() {
  const { t } = useLang();
  const { toast, dismiss } = useStore();
  const ref = useRef<HTMLDivElement>(null);
  const id = toast?.id;
  useEffect(() => {
    const el = ref.current;
    if (!el || id === undefined) return;
    el.showPopover?.();
    const timer = setTimeout(dismiss, TOAST_MS);
    return () => {
      clearTimeout(timer);
      el.hidePopover?.();
    };
  }, [id, dismiss]);
  return (
    <div ref={ref} popover="manual" role="status" className={`toast ${toast?.bad ? 'bad' : ''}`}>
      {toast && t(toast.key, toast.values)}
    </div>
  );
}

/** Picture that follows the pointer while something is dragged. */
export function DragGhost({ data }: { data: GameData }) {
  const { payload, x, y } = useDrag();
  const scenario = useStore((s) => s.scenario);
  if (!payload) return null;
  const style = { transform: `translate(${x}px, ${y}px)` };
  if (payload.kind === 'item') {
    const item = data.items.find((i) => i.id === payload.id);
    return item ? (
      <div className="drag-ghost ghost-item" style={style}>
        <ItemArt data={data} item={item} />
      </div>
    ) : null;
  }
  const id = payload.kind === 'new' ? payload.id : findUnit(scenario, payload.uid)?.unit.id;
  const def = data.units.find((u) => u.id === id);
  return def ? (
    <div className={`drag-ghost ghost-unit ${costClass(def.cost)}`} style={style}>
      <UnitArt data={data} def={def} />
    </div>
  ) : null;
}
