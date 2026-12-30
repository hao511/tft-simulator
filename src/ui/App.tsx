import { useEffect, useMemo } from 'react';
import type { GameData } from '../data/types.ts';
import { DISCLAIMER } from '../i18n/about.ts';
import { useLang } from '../i18n/index.ts';
import { makePreview, type Preview } from '../state/preview.ts';
import { type EditTab, type ResultTab, useStore } from '../state/store.ts';
import { AboutDialog } from './AboutDialog.tsx';
import { BoardsDialog } from './BoardsDialog.tsx';
import { EditBar, ReplayBar } from './bars.tsx';
import { EditBoard } from './board/EditBoard.tsx';
import { ReplayBoard } from './board/ReplayBoard.tsx';
import { IconButton, Segmented, Tabs } from './common.tsx';
import { Header } from './Header.tsx';
import { Details, SelectedStrip } from './Inspector.tsx';
import { DragGhost, ToastLayer } from './overlays.tsx';
import { AugmentPicker, ChampionPicker, ItemPicker } from './Picker.tsx';
import { PositionsDialog } from './PositionsDialog.tsx';
import { Log } from './results/Log.tsx';
import { SeriesPanel } from './results/Series.tsx';
import { Stats } from './results/Stats.tsx';
import { UnitPanel } from './results/UnitPanel.tsx';
import { useShortcuts } from './shortcuts.ts';
import { TeamPanel } from './TeamPanel.tsx';
import { TeamSummary } from './TeamSummary.tsx';
import { TipLayer } from './tip.tsx';

export function App() {
  const { t, lang, loc } = useLang();
  const { status, data, init } = useStore();
  useShortcuts();
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';
    document.title = t('title');
  }, [lang, t]);

  return (
    <div className="app">
      <Header />
      {status === 'ready' && data ? (
        <Workspace data={data} />
      ) : (
        <main className="splash">
          {status === 'loading' ? (
            <p role="status">{t('loading')}</p>
          ) : (
            <>
              <p role="alert">{t('loadFailed')}</p>
              <button type="button" className="button primary" onClick={() => void init()}>
                {t('retry')}
              </button>
            </>
          )}
        </main>
      )}
      {/* Riot asks for this notice where players readily see it. */}
      <footer className="app-footer muted">{loc(DISCLAIMER)}</footer>
      <TipLayer />
      <ToastLayer />
    </div>
  );
}

function Workspace({ data }: { data: GameData }) {
  const { scenario, mode, watched, dialog } = useStore();
  const preview = useMemo(() => makePreview(data, scenario), [data, scenario]);
  const watching = mode === 'replay' ? watched : null;
  const shown = watching?.scenario;
  const watchedPreview = useMemo(
    () => (!shown || shown === scenario ? preview : makePreview(data, shown)),
    [data, shown, scenario, preview],
  );
  return (
    <>
      <main className={`workspace mode-${watching ? 'replay' : 'edit'}`}>
        <aside className="teams">
          {([1, 0] as const).map((side) =>
            watching ? (
              <TeamSummary key={side} data={data} side={side} watched={watching} preview={watchedPreview} />
            ) : (
              <TeamPanel key={side} data={data} side={side} preview={preview} />
            ),
          )}
        </aside>
        <section className="arena">
          <Toolbar preview={preview} />
          {watching ? <ReplayBoard data={data} watched={watching} /> : <EditBoard data={data} preview={preview} />}
          {watching ? <ReplayBar watched={watching} /> : <EditBar />}
        </section>
        <aside className="side-panel">
          {watching ? <ResultPanel data={data} /> : <EditPanel data={data} preview={preview} />}
        </aside>
      </main>
      <DragGhost data={data} />
      {dialog === 'boards' && <BoardsDialog data={data} preview={preview} />}
      {dialog === 'positions' && <PositionsDialog data={data} />}
      {dialog === 'about' && <AboutDialog data={data} />}
    </>
  );
}

/** Switch between editing and the last fight, the search for positions and the undo history. */
function Toolbar({ preview }: { preview: Preview }) {
  const { t } = useLang();
  const { mode, setMode, watched, past, future, undo, redo, scenario, setDialog } = useStore();
  return (
    <div className="toolbar">
      <Segmented
        label={`${t('edit')} / ${t('replay')}`}
        value={mode}
        onChange={setMode}
        options={[
          { value: 'edit', label: t('edit') },
          { value: 'replay', label: t('replay'), disabled: !watched },
        ]}
      />
      {preview.error && <p className="preview-error">{t('previewFailed')}</p>}
      {mode === 'edit' && (
        <span className="tools">
          <button
            type="button"
            className="button"
            disabled={scenario.teams.some((x) => !x.units.length)}
            onClick={() => setDialog('positions')}
          >
            {t('findPositions')}
          </button>
          <IconButton icon="undo" label={t('undo')} disabled={!past.length} onClick={undo} />
          <IconButton icon="redo" label={t('redo')} disabled={!future.length} onClick={redo} />
        </span>
      )}
    </div>
  );
}

const EDIT_TABS: EditTab[] = ['champions', 'items', 'augments', 'details'];

function EditPanel({ data, preview }: { data: GameData; preview: Preview }) {
  const { t } = useLang();
  const { tab, setTab } = useStore();
  return (
    <>
      <SelectedStrip data={data} preview={preview} />
      <Tabs
        label={t('settings')}
        value={tab}
        onChange={setTab}
        tabs={EDIT_TABS.map((x) => ({ value: x, label: t(x) }))}
      />
      <div className="tab-content" role="tabpanel" key={tab}>
        {tab === 'champions' && <ChampionPicker data={data} />}
        {tab === 'items' && <ItemPicker data={data} />}
        {tab === 'augments' && <AugmentPicker data={data} />}
        {tab === 'details' && <Details data={data} preview={preview} />}
      </div>
    </>
  );
}

const RESULT_TABS: ResultTab[] = ['stats', 'log', 'unit', 'series'];

function ResultPanel({ data }: { data: GameData }) {
  const { t } = useLang();
  const { resultTab, setResultTab, watched } = useStore();
  if (!watched) return null;
  return (
    <>
      <Tabs
        label={t('replay')}
        value={resultTab}
        onChange={setResultTab}
        tabs={RESULT_TABS.map((x) => ({ value: x, label: t(x) }))}
      />
      <div className="tab-content" role="tabpanel" key={resultTab}>
        {resultTab === 'stats' && <Stats data={data} watched={watched} />}
        {resultTab === 'log' && <Log data={data} watched={watched} />}
        {resultTab === 'unit' && <UnitPanel data={data} watched={watched} />}
        {resultTab === 'series' && <SeriesPanel data={data} />}
      </div>
    </>
  );
}
