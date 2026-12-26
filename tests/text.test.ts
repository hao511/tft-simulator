import { describe, expect, it } from 'vitest';
import { applyFormat, formatNumber, plainText, tokenize, withValue } from '../src/data/text.ts';

describe('descriptions', () => {
  it('finds tunables, formulas and icons', () => {
    const source =
      'Deal <TFTAttribute AttributeId="TFTCalculationAttributes.Damage" icon="Icon.AP"/> damage and heal <TFTCurveTable row="Heal" Format="Percent"/>.<img id="Icon.Mana"/>';
    const [, damage, , heal, , icon] = tokenize(source);
    expect(damage).toMatchObject({ t: 'calc', id: 'Damage', icons: ['ap'] });
    expect(heal).toMatchObject({ t: 'row', id: 'Heal', format: 'percent' });
    expect(icon).toEqual({ t: 'icon', id: 'mana' });
    expect(plainText(source)).toBe('Deal [Damage] damage and heal {Heal}.(mana)');
  });

  it('keeps line breaks and styles', () => {
    expect(tokenize('a<br>b\n<colorGold>c</colorGold>')).toEqual([
      { t: 'text', v: 'a', style: '' },
      { t: 'break' },
      { t: 'text', v: 'b', style: '' },
      { t: 'break' },
      { t: 'text', v: 'c', style: 'gold' },
    ]);
  });

  it('shows only the neutral version of passages that exist twice', () => {
    const source =
      '<TFTConditionalStyle ActiveStyle="Gold" InactiveStyle="Hide">30%</TFTConditionalStyle><TFTConditionalStyle ActiveStyle="Hide" InactiveStyle="Normal">20%</TFTConditionalStyle>';
    expect(plainText(source)).toBe('20%');
  });

  it('adds the value to lines that only name it', () => {
    const desc = 'Stun for <TFTCurveTable row="Stun"/> seconds and deal <TFTCurveTable row="Share" format="percent"/>.';
    const stun = withValue({ en: 'Stun Duration', zh: '暈眩持續時間', row: 'Stun' }, desc);
    expect([plainText(stun.en), plainText(stun.zh)]).toEqual(['Stun Duration: {Stun}', '暈眩持續時間：{Stun}']);
    const share = withValue({ en: 'Max Health Damage', zh: '最大生命傷害', row: 'Share' }, desc);
    expect(tokenize(share.en).at(-1)).toMatchObject({ t: 'row', id: 'Share', format: 'percent' });
    const complete = { en: 'Damage: <TFTCurveTable row="Damage"/>', zh: '傷害', row: 'Damage' };
    expect(withValue(complete, desc)).toBe(complete);
  });

  it('formats numbers the way the game does', () => {
    expect(applyFormat(0.25, 'percent')).toEqual({ value: 25, percent: true });
    expect(applyFormat(1.4, 'percentMinusOne').value).toBeCloseTo(40);
    expect(applyFormat(0.8, 'invertedPercent').value).toBeCloseTo(20);
    expect(applyFormat(3, 'minusOne')).toEqual({ value: 2, percent: false });
    expect([0.123, 1.5, 12.34, 123.4, 1000].map((x) => formatNumber(x))).toEqual([
      '0.12',
      '1.5',
      '12.3',
      '123',
      '1000',
    ]);
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe('∞');
  });
});
