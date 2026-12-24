/**
 * Prints the raw material for writing a script: description, tunables and formulas.
 *
 *   npm run data:inspect -- unit Annie Jax            champions whose id contains any of the words
 *   npm run data:inspect -- cost 3                    every shop champion of a cost
 *   npm run data:inspect -- other                     champions that are not in the shop
 *   npm run data:inspect -- trait|item|augment WORD   anything else by id
 *   npm run data:inspect -- itemkind artifact         every item of a kind
 *
 * PATCH=19.3-pbe selects another snapshot than the live patch.
 */
import { plainText } from '../src/data/text.ts';
import type { Calcs, Row, Rows } from '../src/data/types.ts';
import { loadSnapshot } from './snapshots.ts';

const { data } = loadSnapshot(process.env.PATCH);

const text = (s: string) => plainText(s).replace(/\s+/g, ' ');
const row = (r: Row) => (typeof r === 'number' ? `${r}` : r.map((p) => `${p[0]}:${p[1]}`).join('/'));
const rows = (r: Rows) =>
  Object.entries(r)
    .map(([k, v]) => `${k}=${row(v)}`)
    .join(' ');
const short: Record<string, string> = { AbilityPower: 'AP', AttackDamage: 'AD', HealthMax: 'maxHP' };
const calcs = (c: Calcs) =>
  Object.entries(c)
    .map(
      ([k, terms]) =>
        `${k}: ${terms
          .map((t) => {
            const op = { add: '+', multiply: '*', divide: '/', override: '=', addFinal: '++' }[t.op];
            if (t.runtime) return `${op}RUNTIME`;
            return `${op}${t.by ? `${short[t.by] ?? t.by}*` : ''}${t.row ?? t.k?.join('/')}${t.pre ? ` pre${t.pre[0]}` : ''}${t.post ? ` post${t.post[0]}` : ''}`;
          })
          .join(' ')}`,
    )
    .join(' | ');

const [kind, ...words] = process.argv.slice(2);
const match = (id: string) => words.some((w) => id.includes(w));
if (kind === 'unit' || kind === 'cost' || kind === 'other') {
  for (const u of data.units) {
    if (kind === 'cost' ? !(u.shop && u.cost === Number(words[0])) : kind === 'other' ? u.shop : !match(u.id)) continue;
    const s = u.stats;
    console.log(
      `\n## ${u.id} "${u.name.en}" ${u.cost}g ${u.role?.dmg}${u.role?.cls}/${u.role?.resource} [${u.traits.join(',')}]`,
    );
    console.log(
      `hp${s.hp[0]} ad${s.ad.join('/')} as${s.as} ar${s.armor} mr${s.mr} r${s.range} mana${s.manaStart}/${s.mana}\n${text(u.ability.desc.en)}`,
    );
    console.log(`R ${rows(u.ability.rows)}\nC ${calcs(u.ability.calcs)}`);
    for (const [k, v] of Object.entries(u.variants)) {
      console.log(
        `  ~ ${k} ${JSON.stringify(v.stats ?? {})} ${v.traits ?? ''}\n  ${text(v.desc.en)}\n  R ${rows(v.rows)}\n  C ${calcs(v.calcs)}`,
      );
    }
  }
} else if (kind === 'trait') {
  for (const t of data.traits) {
    if (!match(t.id)) continue;
    console.log(`\n## ${t.id} "${t.name.en}" ${t.unique ? 'unique' : ''} units ${t.units.length}\n${text(t.desc.en)}`);
    for (const x of t.tiers) console.log(`  (${x.min}) s${x.style} ${text(x.desc.en)}`);
    console.log(`R ${rows(t.rows)}\nC ${calcs(t.calcs)}`);
  }
} else if (kind === 'item' || kind === 'itemkind') {
  for (const i of data.items) {
    if (kind === 'item' ? !match(i.id) : !words.includes(i.kind)) continue;
    console.log(
      `\n## ${i.id} "${i.name.en}" ${i.kind} ${i.trait ?? ''} ${JSON.stringify(i.stats)}\n${text(i.desc.en)}\nR ${rows(i.rows)}`,
    );
    if (Object.keys(i.calcs).length) console.log(`C ${calcs(i.calcs)}`);
  }
} else if (kind === 'augment') {
  for (const a of data.augments) {
    if (!match(a.id)) continue;
    console.log(`\n## ${a.id} "${a.name.en}" ${a.tier}\n${text(a.desc.en)}\nR ${rows(a.rows)}`);
  }
}
