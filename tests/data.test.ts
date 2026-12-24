import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readData } from '../scripts/snapshots.ts';
import { findRow } from '../src/data/curves.ts';
import type { OverrideFile } from '../src/data/hotfix.ts';
import { contentHash, sanityCheck } from '../src/data/live.ts';
import { tokenize } from '../src/data/text.ts';
import { DATA_SCHEMA } from '../src/data/types.ts';
import { loadPatch, manifest } from './helpers.ts';

describe('manifest', () => {
  it('points to existing snapshots of the current format', () => {
    expect(manifest.schema).toBe(DATA_SCHEMA);
    expect(manifest.versions.length).toBeGreaterThan(0);
    expect(new Set(manifest.versions.map((v) => v.id)).size).toBe(manifest.versions.length);
    const latest = manifest.versions.find((v) => v.id === manifest.latest);
    expect(latest?.channel).toBe('live');
    for (const v of manifest.versions) {
      expect(existsSync(new URL(`../public/data/${v.file}`, import.meta.url)), v.file).toBe(true);
    }
  });

  it('comes with a readable list of overrides', () => {
    const overrides = readData<OverrideFile>('overrides.json');
    for (const [patch, list] of Object.entries(overrides)) {
      expect(patch).toMatch(/^\d+\.\d+$/);
      for (const o of list) {
        expect(o.to.every(Number.isFinite)).toBe(true);
        expect(o.source).toBeTruthy();
      }
    }
  });
});

describe.each(manifest.versions)('snapshot $id', (entry) => {
  const data = loadPatch(entry.id);

  it('is complete and matches its manifest entry', async () => {
    expect(sanityCheck(data)).toEqual([]);
    expect(data).toMatchObject({
      schema: DATA_SCHEMA,
      set: entry.set,
      patch: entry.patch,
      build: entry.build,
      channel: entry.channel,
    });
    expect(data.hotfixes).toHaveLength(entry.hotfixes);
    expect(await contentHash(data)).toBe(entry.hash);
  });

  it('has unique ids and names in both languages', () => {
    for (const list of [data.units, data.traits, data.items, data.augments]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
      for (const x of list) {
        expect(x.name.en, x.id).toBeTruthy();
        expect(x.name.zh, x.id).toBeTruthy();
      }
    }
  });

  it('describes champions a fight can be simulated with', () => {
    const traits = new Set(data.traits.map((t) => t.id));
    for (const u of data.units.filter((x) => x.shop)) {
      expect(u.role, u.id).not.toBeNull();
      expect(u.cost, u.id).toBeGreaterThan(0);
      expect(u.stats.as, u.id).toBeGreaterThan(0);
      expect(u.stats.range, u.id).toBeGreaterThan(0);
      for (const list of [u.stats.hp, u.stats.ad]) {
        expect(list, u.id).toHaveLength(4);
        expect(
          [...list].sort((a, b) => a - b),
          u.id,
        ).toEqual(list);
      }
      expect(u.traits.length, u.id).toBeGreaterThan(0);
      for (const t of u.traits) expect(traits.has(t), `${u.id} ${t}`).toBe(true);
    }
  });

  it('describes roles the engine understands', () => {
    const { Tank, Fighter, Assassin, Marksman, Caster } = data.roles;
    expect(Tank.damageMana && Tank.taunting).toBe(true);
    expect(Fighter.asByStage[1]).toBeGreaterThan(Fighter.asByStage[0]);
    expect(Assassin.offTargetDr).toBeGreaterThan(0);
    expect(Marksman.attackMana).toBeGreaterThan(0);
    expect(Caster.regen).toBeGreaterThan(0);
  });

  it('builds items from known components and emblems from known traits', () => {
    const items = new Set(data.items.map((i) => i.id));
    const traits = new Set(data.traits.map((t) => t.id));
    for (const i of data.items) {
      for (const f of i.from) expect(items.has(f), `${i.id} from ${f}`).toBe(true);
      if (i.trait) expect(traits.has(i.trait), `${i.id} ${i.trait}`).toBe(true);
    }
    // Only the Spatula, the Frying Pan and the Tactician's items made of them come without attributes.
    const plain = data.items.filter((i) => ['component', 'craftable'].includes(i.kind) && !Object.keys(i.stats).length);
    expect(plain.length).toBeLessThanOrEqual(8);
  });

  it('explains nearly every number in its descriptions', () => {
    let known = 0;
    let all = 0;
    for (const u of data.units.filter((x) => x.shop)) {
      for (const x of tokenize(u.ability.desc.en)) {
        if (x.t !== 'row' && x.t !== 'calc') continue;
        all++;
        if (x.t === 'row' ? findRow(u.ability.rows, x.id) !== undefined : u.ability.calcs[x.id]) known++;
      }
    }
    expect(known / all).toBeGreaterThan(0.95);
  });
});
