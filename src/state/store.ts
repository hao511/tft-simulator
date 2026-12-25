import { create } from 'zustand';
import type { CompFile } from '../data/comps.ts';
import type { GameData, Manifest, ManifestEntry } from '../data/types.ts';
import type { FinderResult, Placement } from '../engine/finder.ts';
import { emptySeries, type SeriesResult } from '../engine/results.ts';
import { cleanScenario, emptyScenario, type Scenario } from '../engine/scenario.ts';
import type { Lang } from '../i18n/index.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { cachedLive, checkLive, LIVE_ID, loadComps, loadManifest, loadVersion } from './data.ts';
import { findUnit, lineUp, type Side, type Spot } from './edit.ts';
import { scenarioAt } from './moment.ts';
import { read, write } from './persist.ts';
import { usePlayer } from './player.ts';
import { randomSeed, runFinder, runSeries, type Watched, watchFight } from './runner.ts';
import { decodeShare } from './share.ts';

export type EditTab = 'champions' | 'items' | 'augments' | 'details';
export type ResultTab = 'stats' | 'log' | 'unit' | 'series';
export type Dialog = 'boards' | 'positions' | 'about' | null;

export interface Toast {
  id: number;
  key: MessageKey;
  values?: Record<string, string | number>;
  bad?: boolean;
}

export interface Series {
  total: SeriesResult;
  goal: number;
  running: boolean;
  scenario: Scenario;
}

/** The last search for better positions. */
export interface Finder {
  side: Side;
  scenario: Scenario;
  running: boolean;
  /** Share of the work that is done. */
  progress: number;
  result: FinderResult | null;
}

interface State {
  lang: Lang;
  setLang: (lang: Lang) => void;

  status: 'loading' | 'ready' | 'error';
  manifest: Manifest | null;
  /** The patch in use. */
  entry: ManifestEntry | null;
  data: GameData | null;
  comps: CompFile | null;
  updating: boolean;
  init: () => Promise<void>;
  openVersion: (id: string) => Promise<void>;
  checkUpdates: (quiet?: boolean) => Promise<void>;

  scenario: Scenario;
  past: Scenario[];
  future: Scenario[];
  /**
   * Applies a change to a copy of the boards. Changes with the same `merge` key are undone together.
   * The change is dropped when `accept` turns its result down.
   */
  edit: <T>(change: (draft: Scenario) => T, merge?: string, accept?: (result: T) => boolean) => T;
  replaceScenario: (next: Scenario) => void;
  undo: () => void;
  redo: () => void;

  mode: 'edit' | 'replay';
  setMode: (mode: 'edit' | 'replay') => void;
  side: Side;
  setSide: (side: Side) => void;
  /** Selected champion of the editor. */
  selected: string | null;
  /** Empty hex the next champion goes to. */
  spot: Spot | null;
  select: (uid: string | null) => void;
  setSpot: (spot: Spot | null) => void;
  tab: EditTab;
  setTab: (tab: EditTab) => void;
  resultTab: ResultTab;
  setResultTab: (tab: ResultTab) => void;
  dialog: Dialog;
  setDialog: (d: Dialog) => void;
  toast: Toast | null;
  notify: (key: MessageKey, values?: Record<string, string | number>, bad?: boolean) => void;
  dismiss: () => void;

  /** Seed typed in by the player, or null for a new one every time. */
  seed: number | null;
  setSeed: (seed: number | null) => void;
  watched: Watched | null;
  /** Selected champion of the replay. */
  focus: number | null;
  setFocus: (id: number | null) => void;
  /** Fights the current boards and plays the recording. */
  fight: (seed?: number) => void;
  /** Plays one fight of the series. */
  watch: (seed: number) => void;
  editMoment: () => void;
  series: Series | null;
  startSeries: (n: number) => void;
  finder: Finder | null;
  startFinder: (side: Side) => void;
  /** Lines the team of the last search up like this. */
  applyPlacement: (p: Placement) => void;
  /** Stops whatever keeps the cores busy. */
  stop: () => void;
}

let mergeKey: string | undefined;
let mergeAt = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let stopRunning: (() => void) | null = null;
let toastId = 0;

const preferredLang = (): Lang => {
  const saved = read<Lang>('lang');
  return saved === 'en' || saved === 'zh' ? saved : 'zh';
};

export const useStore = create<State>((set, get) => {
  const remember = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => write('scenario', get().scenario), 300);
  };
  const adopt = (data: GameData, entry: ManifestEntry) => {
    const { scenario, dropped } = cleanScenario(get().scenario, data);
    get().stop();
    usePlayer.getState().pause();
    set({
      data,
      entry,
      scenario,
      status: 'ready',
      series: null,
      finder: null,
      watched: null,
      mode: 'edit',
      past: [],
      future: [],
    });
    if (!findUnit(scenario, get().selected)) set({ selected: null });
    if (dropped.length) get().notify('dropped', { n: dropped.length }, true);
  };

  /** Both sides need somebody to fight. Says so when they do not. */
  const ready = (): boolean => {
    const { data, scenario } = get();
    if (!data) return false;
    if (scenario.teams.every((t) => t.units.length)) return true;
    get().notify('needBoth', undefined, true);
    return false;
  };
  const open = (scenario: Scenario, seed: number, autoplay: boolean) => {
    const watched = watchFight(get().data!, scenario, seed);
    const focus = watched.replay.units.find((u) => u.setupId && u.setupId === get().selected)?.id ?? null;
    set({ watched, focus, mode: 'replay' });
    usePlayer.getState().open(watched.result.time, autoplay);
  };

  return {
    lang: preferredLang(),
    setLang(lang) {
      write('lang', lang);
      set({ lang });
    },

    status: 'loading',
    manifest: null,
    entry: null,
    data: null,
    comps: null,
    updating: false,
    async init() {
      set({ status: 'loading' });
      try {
        const [manifest, comps] = await Promise.all([loadManifest(), loadComps()]);
        const shared = /^#s=(.+)$/.exec(location.hash);
        const link = shared ? await decodeShare(shared[1]!) : null;
        if (shared) history.replaceState(null, '', location.pathname + location.search);
        const saved = link?.scenario ?? read<Scenario>('scenario');
        if (saved) set({ scenario: saved });
        const cached = await cachedLive(manifest);
        if (cached) manifest.versions.unshift(cached.entry);
        const wanted = link?.data ? manifest.versions.find((v) => v.hash === link.data) : undefined;
        const entry = wanted ?? cached?.entry ?? manifest.versions.find((v) => v.id === manifest.latest);
        if (!entry) throw new Error('The manifest is empty');
        const data = cached && entry === cached.entry ? cached.data : await loadVersion(entry);
        set({ manifest, comps });
        adopt(data, entry);
        if (link) {
          set({ seed: link.seed ?? null });
          const both = get().scenario.teams.every((t) => t.units.length);
          if (link.seed !== undefined && both) get().fight(link.seed);
          if (link.data && !wanted && !get().toast) get().notify('otherPatch', undefined, true);
        }
        if (!wanted) void get().checkUpdates(true);
      } catch (err) {
        console.error(err);
        set({ status: 'error' });
      }
    },
    async openVersion(id) {
      const entry = get().manifest?.versions.find((v) => v.id === id);
      if (!entry || entry.id === get().entry?.id) return;
      try {
        adopt(await loadVersion(entry), entry);
      } catch (err) {
        console.error(err);
        get().notify('loadFailed', undefined, true);
      }
    },
    async checkUpdates(quiet = false) {
      const { manifest, entry, data, updating } = get();
      if (!manifest || !entry || !data || updating) return;
      set({ updating: true });
      try {
        const newest =
          manifest.versions.find((v) => v.id === LIVE_ID) ?? manifest.versions.find((v) => v.id === manifest.latest)!;
        const base = newest.id === entry.id ? data : await loadVersion(newest);
        const found = await checkLive(manifest, base, newest);
        if (found) {
          const versions = [found.entry, ...manifest.versions.filter((v) => v.id !== LIVE_ID)];
          set({ manifest: { ...manifest, versions } });
          // Whoever chose an older patch on purpose, or is watching a fight, is not interrupted.
          if (get().entry?.id === newest.id && get().mode === 'edit' && !stopRunning) {
            adopt(found.data, found.entry);
          }
          get().notify('updated', { v: found.entry.patch });
        } else if (!quiet) get().notify('upToDate');
      } catch (err) {
        console.warn(err);
        if (!quiet) get().notify('updateFailed', undefined, true);
      } finally {
        set({ updating: false });
      }
    },

    scenario: emptyScenario(),
    past: [],
    future: [],
    edit(change, merge, accept) {
      const { scenario, past } = get();
      const draft = structuredClone(scenario);
      const result = change(draft);
      if (accept && !accept(result)) return result;
      const joined = merge !== undefined && merge === mergeKey && Date.now() - mergeAt < 1500 && past.length > 0;
      mergeKey = merge;
      mergeAt = Date.now();
      set({ scenario: draft, past: joined ? past : [...past.slice(-99), scenario], future: [] });
      remember();
      return result;
    },
    replaceScenario(next) {
      const { scenario, dropped } = get().data
        ? cleanScenario(next, get().data!)
        : { scenario: next, dropped: [] as string[] };
      mergeKey = undefined;
      set((s) => ({ past: [...s.past.slice(-99), s.scenario], future: [], scenario, selected: null, spot: null }));
      if (dropped.length) get().notify('dropped', { n: dropped.length }, true);
      remember();
    },
    undo() {
      const { past, future, scenario, selected } = get();
      const prev = past[past.length - 1];
      if (!prev) return;
      mergeKey = undefined;
      set({ scenario: prev, past: past.slice(0, -1), future: [scenario, ...future] });
      if (!findUnit(prev, selected)) set({ selected: null });
      remember();
    },
    redo() {
      const { past, future, scenario, selected } = get();
      const next = future[0];
      if (!next) return;
      mergeKey = undefined;
      set({ scenario: next, past: [...past, scenario], future: future.slice(1) });
      if (!findUnit(next, selected)) set({ selected: null });
      remember();
    },

    mode: 'edit',
    setMode(mode) {
      if (mode === 'edit') usePlayer.getState().pause();
      set({ mode });
    },
    side: 0,
    setSide: (side) => set({ side }),
    selected: null,
    spot: null,
    select(uid) {
      const found = findUnit(get().scenario, uid);
      set({ selected: found ? uid : null, spot: null, ...(found ? { side: found.side } : {}) });
    },
    setSpot: (spot) => set({ spot, ...(spot ? { side: spot.side, selected: null } : {}) }),
    tab: 'champions',
    setTab: (tab) => set({ tab }),
    resultTab: 'stats',
    setResultTab: (resultTab) => set({ resultTab }),
    dialog: null,
    setDialog: (dialog) => set({ dialog }),
    toast: null,
    notify: (key, values, bad) =>
      set({ toast: { id: ++toastId, key, ...(values ? { values } : {}), ...(bad ? { bad } : {}) } }),
    dismiss: () => set({ toast: null }),

    seed: null,
    setSeed: (seed) => set({ seed }),
    watched: null,
    focus: null,
    setFocus: (focus) => set({ focus }),
    fight(seed) {
      if (!ready()) return;
      const { resultTab } = get();
      open(get().scenario, seed ?? get().seed ?? randomSeed(), true);
      if (resultTab === 'series') set({ resultTab: 'stats' });
    },
    watch(seed) {
      const { series, focus } = get();
      if (!series) return;
      open(series.scenario, seed, true);
      if (get().focus === null) set({ focus });
    },
    editMoment() {
      const { watched, data } = get();
      if (!watched || !data) return;
      const { t } = usePlayer.getState();
      get().setMode('edit');
      get().replaceScenario(scenarioAt(watched.scenario, watched.replay, t, data));
      get().notify('momentLoaded', { t: t.toFixed(1) });
    },
    series: null,
    startSeries(n) {
      if (!ready()) return;
      const { data, scenario, seed } = get();
      get().stop();
      const first = seed ?? randomSeed();
      const seeds = Array.from({ length: n }, (_, i) => first + i);
      let drawnAt = 0;
      set({ series: { goal: n, running: true, scenario, total: emptySeries() }, resultTab: 'series' });
      open(scenario, first, false);
      stopRunning = runSeries(
        data!,
        scenario,
        seeds,
        (total, done) => {
          if (!done && performance.now() - drawnAt < 80) return;
          drawnAt = performance.now();
          set((s) => (s.series ? { series: { ...s.series, total: { ...total }, running: !done } } : {}));
          if (done) stopRunning = null;
        },
        (message) => {
          console.error(message);
          get().stop();
        },
      );
    },
    finder: null,
    startFinder(side) {
      if (!ready()) return;
      const { data, scenario, seed } = get();
      get().stop();
      let drawnAt = 0;
      set({ finder: { side, scenario, running: true, progress: 0, result: null } });
      stopRunning = runFinder(
        data!,
        scenario,
        side,
        seed ?? randomSeed(),
        (progress) => {
          if (performance.now() - drawnAt < 80) return;
          drawnAt = performance.now();
          set((s) => (s.finder ? { finder: { ...s.finder, progress } } : {}));
        },
        (result) => {
          stopRunning = null;
          set((s) => (s.finder ? { finder: { ...s.finder, running: false, result } } : {}));
        },
        (message) => {
          console.error(message);
          get().stop();
          get().notify('previewFailed', undefined, true);
        },
      );
    },
    applyPlacement(p) {
      const { finder, edit, notify } = get();
      if (!finder) return;
      edit((s) => lineUp(s, finder.side, p));
      notify('placementApplied');
    },
    stop() {
      stopRunning?.();
      stopRunning = null;
      set(({ series, finder }) => ({
        ...(series?.running ? { series: { ...series, running: false } } : {}),
        ...(finder?.running ? { finder: null } : {}),
      }));
    },
  };
});
