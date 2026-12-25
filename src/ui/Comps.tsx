import { type FormEvent, useMemo, useState } from 'react';
import type { CompUnit } from '../data/comps.ts';
import type { GameData } from '../data/types.ts';
import { emptyTeam, type Scenario, type TeamSetup } from '../engine/scenario.ts';
import { CREDITS } from '../i18n/about.ts';
import { useLang } from '../i18n/index.ts';
import { arrange, compsFor, teamLeads } from '../state/comps.ts';
import { type Side, setTeam } from '../state/edit.ts';
import { readComps, type SavedComp, writeComps } from '../state/persist.ts';
import { useStore } from '../state/store.ts';
import { costClass, IconButton, ItemArt, Stars, UnitArt } from './common.tsx';

const SIDES = [0, 1] as const;
const TACTICS_TOOLS = CREDITS.find((c) => c.name === 'tactics.tools')!;

/** Teams for either side, one click away: the player's own and the strong ones of the patch. */
export function Comps({ data, onOpen }: { data: GameData; onOpen: (scenario: Scenario, name: string) => void }) {
  const { t, loc, lang } = useLang();
  const { comps: file, scenario, notify } = useStore();
  const [saved, setSaved] = useState(readComps);
  const [name, setName] = useState('');

  const nameOf = (team: TeamSetup) => {
    const { trait, carries } = teamLeads(team, data);
    const who = carries.map((u) => loc(u.name)).join(lang === 'zh' ? '、' : ' & ');
    return [trait ? loc(trait.name) : '', who].filter(Boolean).join(' · ') || t('untitled');
  };
  const strong = useMemo(
    () =>
      compsFor(file, data).comps.map((c) => ({
        ...c,
        team: { ...emptyTeam(), level: c.units.length, units: arrange(c.units, data) },
      })),
    [file, data],
  );
  const load = (side: Side, team: Parameters<typeof setTeam>[2], label: string) => {
    const next = structuredClone(scenario);
    setTeam(next, side, team);
    onOpen(next, label);
  };
  const store = (list: SavedComp[]) => {
    if (writeComps(list)) setSaved(list);
    else notify('saveFailed', undefined, true);
  };
  const save = (e: FormEvent, side: Side) => {
    e.preventDefault();
    const team = scenario.teams[side];
    store([{ id: Math.random().toString(36).slice(2, 10), name: name.trim() || nameOf(team), team }, ...saved]);
    setName('');
  };
  const full = SIDES.filter((side) => scenario.teams[side].units.length);
  const date = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-TW' : 'en-GB', { month: 'long', day: 'numeric' });

  return (
    <>
      <section>
        <h3>{t('myComps')}</h3>
        <form className="inline-form" onSubmit={(e) => full[0] !== undefined && save(e, full[0])}>
          <input
            type="text"
            value={name}
            maxLength={60}
            placeholder={full[0] === undefined ? t('compName') : nameOf(scenario.teams[full[0]])}
            aria-label={t('compName')}
            onChange={(e) => setName(e.target.value)}
          />
          {SIDES.map((side) => (
            <button
              key={side}
              type="button"
              className="button"
              disabled={!full.includes(side)}
              onClick={(e) => save(e, side)}
            >
              {t('saveSide', { side: side ? t('enemy') : t('you') })}
            </button>
          ))}
        </form>
        {!saved.length && <p className="hint">{t('noComps')}</p>}
        <ul className="comps">
          {saved.map((c) => (
            <Row
              key={c.id}
              data={data}
              name={c.name}
              units={c.team.units}
              onUse={(side) => load(side, c.team, c.name)}
              onDelete={() => store(saved.filter((x) => x.id !== c.id))}
            />
          ))}
        </ul>
      </section>
      <section>
        <h3>{t('strongComps')}</h3>
        {strong.length > 0 && file ? (
          <p className="hint">
            {t('strongCompsFrom', { date: date.format(new Date(`${file.updated}T00:00`)) })}{' '}
            <a href={TACTICS_TOOLS.url} target="_blank" rel="noreferrer">
              {TACTICS_TOOLS.name}
            </a>
          </p>
        ) : (
          <p className="hint">{t('noStrongComps')}</p>
        )}
        <ul className="comps">
          {strong.map(({ place, team, units }) => (
            <Row
              key={units.map((u) => u.id).join()}
              data={data}
              name={nameOf(team)}
              note={t('avgPlace', { n: place.toFixed(2) })}
              units={units}
              onUse={(side) => load(side, { units: team.units }, nameOf(team))}
            />
          ))}
        </ul>
      </section>
    </>
  );
}

function Row(props: {
  data: GameData;
  name: string;
  note?: string;
  units: readonly CompUnit[];
  onUse: (side: Side) => void;
  onDelete?: () => void;
}) {
  const { data, name } = props;
  const { t, loc } = useLang();
  return (
    <li className="comp">
      <p>
        <strong>{name}</strong>
        {props.note && <span className="muted">{props.note}</span>}
      </p>
      <div className="comp-units">
        {props.units.map((u, i) => {
          const def = data.units.find((x) => x.id === u.id);
          return def ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: a champion can be there twice
            <span key={i} title={loc(def.name)}>
              <span className={`comp-art ${costClass(def.cost)}`}>
                <UnitArt data={data} def={def} />
              </span>
              <Stars n={u.star} />
              {u.items.length > 0 && (
                <span className="comp-items">
                  {u.items.map((id, k) => {
                    const item = data.items.find((x) => x.id === id);
                    // biome-ignore lint/suspicious/noArrayIndexKey: the same item can be held twice
                    return item ? <ItemArt key={k} data={data} item={item} /> : null;
                  })}
                </span>
              )}
            </span>
          ) : null;
        })}
      </div>
      <div className="comp-actions">
        {SIDES.map((side) => {
          const label = side ? t('enemy') : t('you');
          return (
            <button
              key={side}
              type="button"
              className={`button team-${side}`}
              aria-label={t('useComp', { name, side: label })}
              onClick={() => props.onUse(side)}
            >
              {label}
            </button>
          );
        })}
        {props.onDelete && <IconButton icon="trash" label={`${t('delete')} ${name}`} onClick={props.onDelete} />}
      </div>
    </li>
  );
}
