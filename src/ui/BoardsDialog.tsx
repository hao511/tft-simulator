import { useRef, useState } from 'react';
import type { GameData, UnitDef } from '../data/types.ts';
import type { Scenario } from '../engine/scenario.ts';
import { useLang } from '../i18n/index.ts';
import { addUnit, type Side } from '../state/edit.ts';
import { readSaves, type Save, writeSaves } from '../state/persist.ts';
import { exportPlanner, importPlanner } from '../state/planner.ts';
import type { Preview } from '../state/preview.ts';
import { useStore } from '../state/store.ts';
import { Comps } from './Comps.tsx';
import { costClass, IconButton, Tabs, UnitArt } from './common.tsx';
import { Icon } from './icons.tsx';
import { Dialog } from './overlays.tsx';

/** Comps, saved boards, files and Team Planner codes. */
export function BoardsDialog({ data, preview }: { data: GameData; preview: Preview }) {
  const { t } = useLang();
  const { setDialog } = useStore();
  const [tab, setTab] = useState<'comps' | 'saves' | 'files'>('comps');
  const close = () => setDialog(null);
  return (
    <Dialog title={t('boards')} onClose={close}>
      <Tabs
        value={tab}
        label={t('boards')}
        onChange={setTab}
        tabs={[
          { value: 'comps', label: t('comps') },
          { value: 'saves', label: t('savedBoards') },
          { value: 'files', label: t('filesAndCodes') },
        ]}
      />
      {tab === 'comps' && <Comps data={data} onOpen={openBoards} />}
      {tab === 'saves' && <Saves data={data} preview={preview} />}
      {tab === 'files' && (
        <>
          <Files />
          <Planner data={data} preview={preview} onDone={close} />
        </>
      )}
    </Dialog>
  );
}

/** Loads boards and goes back to the editor. */
function openBoards(scenario: Scenario, name: string): void {
  const { notify, replaceScenario, setDialog, setMode } = useStore.getState();
  // Entries that had to be left out are more important than the name and replace this message.
  notify('loaded', { name });
  setMode('edit');
  replaceScenario(scenario);
  setDialog(null);
}

function Saves({ data, preview }: { data: GameData; preview: Preview }) {
  const { t, loc, lang } = useLang();
  const { scenario, entry, notify } = useStore();
  const [saves, setSaves] = useState(readSaves);
  const [name, setName] = useState('');
  // Named after the strongest trait of each side unless something is typed in.
  const lead = (side: Side) => {
    const best = preview.traits[side].find((c) => c.tier > 0 && !c.trait.unique) ?? preview.traits[side][0];
    return best ? loc(best.trait.name) : '–';
  };
  const suggestion = scenario.teams.some((x) => x.units.length) ? `${lead(0)} vs ${lead(1)}` : t('untitled');

  const store = (list: Save[]) => {
    if (writeSaves(list)) setSaves(list);
    else notify('saveFailed', undefined, true);
  };
  const date = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-TW' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <section>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          const save: Save = {
            id: Math.random().toString(36).slice(2, 10),
            name: name.trim() || suggestion,
            savedAt: new Date().toISOString(),
            patch: entry?.id ?? '',
            scenario,
          };
          store([save, ...saves]);
          setName('');
        }}
      >
        <input
          type="text"
          value={name}
          maxLength={60}
          placeholder={suggestion}
          aria-label={t('boardName')}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="button primary">
          {t('saveCurrent')}
        </button>
      </form>
      {!saves.length && <p className="hint">{t('noSaves')}</p>}
      <ul className="saves">
        {saves.map((s) => (
          <li key={s.id}>
            <button type="button" className="save" onClick={() => openBoards(s.scenario, s.name)}>
              <strong>{s.name}</strong>
              <span className="muted">
                {date.format(new Date(s.savedAt))} · {t('patch')} {s.patch}
              </span>
              <span className="save-units">
                {([0, 1] as const).map((side) => (
                  <span key={side} className={`team-${side}`}>
                    {s.scenario.teams[side]?.units.map((u) => {
                      const def = data.units.find((x) => x.id === u.id);
                      return def ? (
                        <span key={u.uid} className={costClass(def.cost)}>
                          <UnitArt data={data} def={def} />
                        </span>
                      ) : null;
                    })}
                  </span>
                ))}
              </span>
            </button>
            <IconButton
              icon="trash"
              label={`${t('delete')} ${s.name}`}
              onClick={() => store(saves.filter((x) => x.id !== s.id))}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

const FILE_KIND = 'tft-simulator';

function Files() {
  const { t } = useLang();
  const { scenario, entry, notify } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const exportFile = () => {
    const body = JSON.stringify({ kind: FILE_KIND, patch: entry?.id, data: entry?.hash, scenario }, null, 1);
    const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `tft-board-${scenario.stage}-${scenario.round}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importFile = async (file: File) => {
    try {
      const x = JSON.parse(await file.text()) as { scenario?: Scenario } & Partial<Scenario>;
      const found = (x.scenario ?? x) as Scenario;
      if (!Array.isArray(found.teams) || found.teams.length !== 2) throw new Error('No teams');
      openBoards(found, file.name);
    } catch {
      notify('importFailed', undefined, true);
    }
  };
  return (
    <section>
      <h3>{t('file')}</h3>
      <div className="button-row">
        <button type="button" className="button" onClick={exportFile}>
          {t('exportFile')}
        </button>
        <button type="button" className="button" onClick={() => input.current?.click()}>
          {t('importFile')}
        </button>
        <input
          ref={input}
          type="file"
          hidden
          accept="application/json,.json"
          aria-label={t('importFile')}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void importFile(file);
          }}
        />
      </div>
    </section>
  );
}

function Planner({ data, preview, onDone }: { data: GameData; preview: Preview; onDone: () => void }) {
  const { t } = useLang();
  const { edit, setMode, notify } = useStore();
  const [code, setCode] = useState('');
  const sideName = (side: Side) => (side ? t('enemy') : t('you'));

  const add = (side: Side) => {
    const r = importPlanner(code, data);
    if ('error' in r) return notify(r.error, undefined, true);
    setMode('edit');
    edit((s) => {
      for (const def of r.units) addUnit(s, def, side, null, data);
    });
    onDone();
  };
  const copy = async (side: Side) => {
    const defs = preview.resolved[side].map((r) => r.base) as UnitDef[];
    const text = exportPlanner(defs, data);
    try {
      await navigator.clipboard.writeText(text);
      notify('copied');
    } catch {
      setCode(text);
    }
  };
  return (
    <section>
      <h3>{t('plannerCode')}</h3>
      <p className="hint">{t('plannerHint')}</p>
      <input
        type="text"
        className="code-input"
        spellCheck={false}
        autoComplete="off"
        value={code}
        placeholder={`02…${data.setKey}`}
        aria-label={t('plannerCode')}
        onChange={(e) => setCode(e.target.value)}
      />
      <div className="button-row">
        {([0, 1] as const).map((side) => (
          <button key={side} type="button" className="button" disabled={!code.trim()} onClick={() => add(side)}>
            <Icon name="plus" />
            {t('importCode', { side: sideName(side) })}
          </button>
        ))}
        {([0, 1] as const).map((side) => (
          <button
            key={`copy-${side}`}
            type="button"
            className="button"
            disabled={!preview.resolved[side].length}
            onClick={() => void copy(side)}
          >
            <Icon name="copy" />
            {t('copyCode', { side: sideName(side) })}
          </button>
        ))}
      </div>
    </section>
  );
}
