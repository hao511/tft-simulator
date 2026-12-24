import { create } from 'zustand';

/** Position in the replay. Kept apart from the main store because it changes every frame. */
interface Player {
  t: number;
  end: number;
  playing: boolean;
  speed: number;
  open: (end: number, autoplay?: boolean) => void;
  seek: (t: number) => void;
  toggle: () => void;
  pause: () => void;
  setSpeed: (x: number) => void;
}

export const SPEEDS = [0.25, 0.5, 1, 2, 4];

let last = 0;
let frame = 0;

export const usePlayer = create<Player>((set, get) => {
  const loop = (now: number) => {
    const { playing, t, end, speed } = get();
    if (!playing) return;
    // A tab in the background gets no frames. Do not jump ahead when it comes back.
    const dt = Math.min(0.1, (now - last) / 1000) * speed;
    last = now;
    const next = Math.min(end, t + dt);
    set(next >= end ? { t: end, playing: false } : { t: next });
    if (next < end) frame = requestAnimationFrame(loop);
  };
  const start = () => {
    cancelAnimationFrame(frame);
    last = performance.now();
    set({ playing: true });
    frame = requestAnimationFrame(loop);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    set({ playing: false });
  };
  return {
    t: 0,
    end: 0,
    playing: false,
    speed: 1,
    open(end, autoplay = true) {
      stop();
      set({ t: 0, end });
      if (autoplay) start();
    },
    seek(t) {
      set({ t: Math.max(0, Math.min(get().end, t)) });
      last = performance.now();
    },
    toggle() {
      if (get().playing) return stop();
      if (get().t >= get().end) set({ t: 0 });
      start();
    },
    pause: stop,
    setSpeed: (speed) => set({ speed }),
  };
});
