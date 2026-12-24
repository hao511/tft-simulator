import type { GameData } from '../data/types.ts';
import { useLang } from '../i18n/index.ts';
import type { Side } from '../state/edit.ts';
import type { Preview } from '../state/preview.ts';
import type { Watched } from '../state/runner.ts';
import { AugmentArt, TraitArt } from './common.tsx';
import { tip } from './tip.tsx';
import { AugmentTip, TraitTip, traitStyle } from './tips.tsx';

/** Traits and augments of a side while its fight is being watched. */
export function TeamSummary(props: { data: GameData; side: Side; watched: Watched; preview: Preview }) {
  const { data, side, watched, preview } = props;
  const { t, loc } = useLang();
  const team = watched.scenario.teams[side];
  const augments = team.augments.map((id) => data.augments.find((a) => a.id === id)).filter((x) => x !== undefined);
  return (
    <section className={`team-panel team-summary team-${side}`} aria-label={side ? t('enemy') : t('you')}>
      <header>
        <h2 className="team-name">{side ? t('enemy') : t('you')}</h2>
        <span className="count">{t('teamFacts', { level: team.level, health: team.health })}</span>
      </header>
      {augments.length > 0 && (
        <div className="augments">
          {augments.map((a) => (
            <div
              key={a.id}
              className={`row tier-${a.tier}`}
              {...tip(() => <AugmentTip data={data} augment={a} stage={watched.scenario.stage} />)}
            >
              <AugmentArt data={data} augment={a} />
              <span className="name">{loc(a.name)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="traits">
        {preview.traits[side].map((c) => (
          <div
            key={c.trait.id}
            className={`row trait-row ${c.tier ? '' : 'inactive'}`}
            {...tip(() => <TraitTip data={data} count={c} />)}
          >
            <TraitArt data={data} trait={c.trait} style={traitStyle(c)} />
            <span className="trait-count">{c.count}</span>
            <span className="name">{loc(c.trait.name)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
