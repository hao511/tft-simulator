import { useEffect } from 'react';
import { RULES } from '../engine/rules.ts';
import { findUnit, removeUnit } from '../state/edit.ts';
import { usePlayer } from '../state/player.ts';
import { useStore } from '../state/store.ts';

const typing = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));

function editKeys(e: KeyboardEvent): boolean {
  const { selected, edit, select, setSpot, spot } = useStore.getState();
  if (e.key === 'Escape' && (selected || spot)) {
    select(null);
    setSpot(null);
    return true;
  }
  if (!selected) return false;
  if (/^[1-4]$/.test(e.key)) {
    edit((s) => {
      findUnit(s, selected)!.unit.star = Number(e.key);
    });
    return true;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    edit((s) => removeUnit(s, selected));
    select(null);
    return true;
  }
  return false;
}

function replayKeys(e: KeyboardEvent): boolean {
  const player = usePlayer.getState();
  const jump = (d: number) => {
    player.pause();
    player.seek(player.t + d);
  };
  switch (e.key) {
    case ' ':
      player.toggle();
      return true;
    case 'ArrowLeft':
      player.seek(player.t - 1);
      return true;
    case 'ArrowRight':
      player.seek(player.t + 1);
      return true;
    case ',':
      jump(-3 / RULES.tickRate);
      return true;
    case '.':
      jump(3 / RULES.tickRate);
      return true;
    case 'Escape':
      useStore.getState().setFocus(null);
      return true;
    default:
      return false;
  }
}

/** Keyboard control of the editor and the player. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { dialog, mode, undo, redo, status } = useStore.getState();
      if (dialog || status !== 'ready' || typing(e.target)) return;
      if (e.ctrlKey || e.metaKey) {
        if (mode !== 'edit' || e.altKey) return;
        const key = e.key.toLowerCase();
        if (key === 'z') {
          if (e.shiftKey) redo();
          else undo();
        } else if (key === 'y') redo();
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) return;
      // Space on a focused button presses that button.
      if (e.key === ' ' && e.target instanceof HTMLButtonElement) return;
      if (mode === 'edit' ? editKeys(e) : replayKeys(e)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
