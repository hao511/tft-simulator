import { type ReactNode, useCallback, useEffect, useState } from 'react';
import type { AugmentDef, GameData, ItemDef, TraitDef, UnitDef } from '../data/types.ts';
import type { Fidelity } from '../engine/script.ts';
import { useLang } from '../i18n/index.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { Icon, type IconName } from './icons.tsx';
import { augmentImage, itemImage, traitImage, unitImage } from './images.ts';
import { whenNear } from './lazy.ts';

/** Pictures the browser already has. They need no waiting. */
const loaded = new Set<string>();

interface ArtProps {
  src: string | undefined;
  name: string;
  className?: string;
  /** Fetches the picture when it is about to become visible. For long lists. */
  lazy?: boolean | undefined;
}

/** Picture with a readable stand-in for artwork that is missing or blocked. */
export function Art({ src, name, className, lazy }: ArtProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const [near, setNear] = useState(() => !lazy || !src || loaded.has(src));
  const watch = useCallback((el: Element | null) => (el ? whenNear(el, () => setNear(true)) : undefined), []);
  if (!src || failed === src) {
    // Two Chinese characters or the first letters of an English name.
    const short = /[\u4e00-\u9fff]/.test(name) ? name.slice(0, 2) : name.slice(0, 3);
    return <span className={`art art-text ${className ?? ''}`}>{short}</span>;
  }
  if (!near) return <span ref={watch} className={`art ${className ?? ''}`} />;
  return (
    <img
      className={`art ${className ?? ''}`}
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      onLoad={() => loaded.add(src)}
      onError={() => setFailed(src)}
    />
  );
}

export function UnitArt({ data, def, lazy }: { data: GameData; def: UnitDef; lazy?: boolean }) {
  const { loc } = useLang();
  const { src, glyph } = unitImage(data, def);
  return <Art src={src} name={loc(def.name)} className={glyph ? 'art-glyph' : ''} lazy={lazy} />;
}
export function ItemArt({ data, item, lazy }: { data: GameData; item: ItemDef; lazy?: boolean }) {
  const { loc } = useLang();
  const { src, glyph } = itemImage(data, item);
  return <Art src={src} name={loc(item.name)} className={`art-item ${glyph ? 'art-glyph' : ''}`} lazy={lazy} />;
}
export function AugmentArt({ data, augment, lazy }: { data: GameData; augment: AugmentDef; lazy?: boolean }) {
  const { loc } = useLang();
  return <Art src={augmentImage(data, augment)} name={loc(augment.name)} className="art-item" lazy={lazy} />;
}
/** Trait emblem on a hexagon in the color of its level. `style` is 0 for inactive traits. */
export function TraitArt({ data, trait, style = 0 }: { data: GameData; trait: TraitDef; style?: number }) {
  const { loc } = useLang();
  return (
    <span className={`trait-art style-${style}`}>
      <Art src={traitImage(data, trait)} name={loc(trait.name)} />
    </span>
  );
}

export const costClass = (cost: number): string => `cost-${cost >= 1 && cost <= 5 ? cost : 0}`;

export function Stars({ n }: { n: number }) {
  return (
    <span className={`stars stars-${n}`} role="img" aria-label={`${n}★`}>
      {'★'.repeat(n)}
    </span>
  );
}

export function IconButton(props: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${props.active ? 'on' : ''} ${props.className ?? ''}`}
      title={props.label}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  );
}

export function Segmented<T extends string | number>(props: {
  value: T;
  options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <fieldset className={`segmented ${props.className ?? ''}`} aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          disabled={o.disabled}
          aria-pressed={o.value === props.value}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/** Tabs of a panel. The panel itself is rendered by the caller. */
export function Tabs<T extends string>(props: {
  value: T;
  tabs: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={props.label}>
      {props.tabs.map((x) => (
        <button
          key={x.value}
          type="button"
          role="tab"
          aria-selected={x.value === props.value}
          onClick={() => props.onChange(x.value)}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Number input that keeps whatever is being typed until it makes sense. An empty field means
 * "use the default" when `onChange` accepts undefined.
 */
export function NumberField(props: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  label: string;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  optional?: boolean;
  steppers?: boolean;
}) {
  const { value, min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY, step = 1 } = props;
  const shown = value === undefined ? '' : String(Number(value.toFixed(3)));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const clamp = (x: number) => Math.max(min, Math.min(max, x));
  const commit = (raw: string) => {
    setText(raw);
    if (raw.trim() === '') {
      if (props.optional) props.onChange(undefined);
      return;
    }
    const x = Number(raw);
    if (Number.isFinite(x) && clamp(x) === x) props.onChange(x);
  };
  const nudge = (d: number) => props.onChange(clamp(Number(((value ?? 0) + d * step).toFixed(3))));
  return (
    <span className="number">
      {props.steppers && (
        <button type="button" tabIndex={-1} aria-hidden="true" disabled={(value ?? 0) <= min} onClick={() => nudge(-1)}>
          −
        </button>
      )}
      <input
        type="number"
        inputMode="decimal"
        aria-label={props.label}
        value={text}
        placeholder={props.placeholder}
        step={step}
        {...(Number.isFinite(min) ? { min } : {})}
        {...(Number.isFinite(max) ? { max } : {})}
        onChange={(e) => commit(e.target.value)}
        onBlur={() => {
          const x = Number(text);
          if (text.trim() === '' || !Number.isFinite(x)) setText(shown);
          else if (clamp(x) !== x) props.onChange(clamp(x));
        }}
      />
      {props.suffix && <span className="suffix">{props.suffix}</span>}
      {props.steppers && (
        <button type="button" tabIndex={-1} aria-hidden="true" disabled={(value ?? 0) >= max} onClick={() => nudge(1)}>
          +
        </button>
      )}
    </span>
  );
}

export function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="track" aria-hidden="true" />
      <span>{props.label}</span>
    </label>
  );
}

export function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useLang();
  return (
    <input
      type="search"
      className="search"
      value={value}
      placeholder={t('search')}
      aria-label={t('search')}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Says how an effect is simulated. Nothing is shown for effects that are complete. */
export function FidelityNote({ value, always }: { value: Fidelity; always?: boolean }) {
  const { t } = useLang();
  if (value === 'full' && !always) return null;
  return <p className={`fidelity fidelity-${value}`}>{t(value satisfies MessageKey)}</p>;
}
export const FidelityDot = ({ value }: { value: Fidelity }) =>
  value === 'full' ? null : <i className={`dot dot-${value}`} />;

/** Matches a query against both languages, so either one can be typed. */
export function matches(query: string, ...names: { en: string; zh: string }[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const plain = q.replace(/[\s'.&-]/g, '');
  return names.some(
    (n) =>
      n.zh.toLowerCase().includes(q) ||
      n.en.toLowerCase().includes(q) ||
      (plain.length > 0 &&
        n.en
          .toLowerCase()
          .replace(/[\s'.&-]/g, '')
          .includes(plain)),
  );
}
